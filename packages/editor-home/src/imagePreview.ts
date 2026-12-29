/**
 * The Lua Neovim runs for local Markdown image previews.
 *
 * Neovim cannot draw a bitmap into its cell grid, and the terminal graphics
 * protocol belongs to the client. This script owns what only the buffer knows:
 * which local image links exist, how many rows and columns each picture needs,
 * and where its placeholder rows belong. Every placeholder row carries a marker;
 * the client swaps the marked rows for the picture and asks the Host for the
 * bytes. A standalone image line is concealed while Neovim is rendering
 * Markdown, so the preview takes its place; Neovim reveals the cursor line on
 * its own and insert mode restores the source line while the picture stays
 * below it.
 *
 * The plugin only runs when the client says it can draw images
 * (`HULALA_NVIM_IMAGES=1`): a terminal without a graphics protocol keeps the
 * plain Markdown source instead of reserving blank rows for a picture it cannot
 * paint.
 *
 * Paths must resolve inside the editor's working directory — the Host's
 * workspace-files route confines reads there — and are parsed from the PNG,
 * JPEG, GIF or WebP header without loading the whole image.
 */
export const IMAGE_PREVIEW_LUA = `-- Local Markdown images are drawn by the client.
local image_enabled = vim.env.HULALA_NVIM_IMAGES == "1"
local image_ns = vim.api.nvim_create_namespace("hulala-images")
local image_timers = {}
local image_ids = {}
local image_dimensions = {}
local image_payload = {}
local image_next_id = 1
local IMAGE_DELAY = 200
local IMAGE_MAX_BYTES = 10 * 1024 * 1024
local IMAGE_MAX_ROWS = 20
local IMAGE_MAX_COLS = 60
local IMAGE_CELL_W = 9
local IMAGE_CELL_H = 18
local IMAGE_MAX_PREVIEWS = 32
local IMAGE_MARKER = "HULALA_IMAGE"

local function image_clear(buf)
  if vim.api.nvim_buf_is_valid(buf) then
    vim.api.nvim_buf_clear_namespace(buf, image_ns, 0, -1)
  end
end

local function image_notify(buf, images)
  local ok, encoded = pcall(vim.json.encode, images)
  if not ok then return end
  if image_payload[buf] == encoded then return end
  image_payload[buf] = encoded
  pcall(vim.rpcnotify, 1, "hulala_images", { buf = buf, images = images })
end

local function image_read_head(path, size)
  local fd = vim.uv.fs_open(path, "r", 438)
  if fd == nil then return nil end
  local data = vim.uv.fs_read(fd, math.min(size, 1024 * 1024), 0)
  vim.uv.fs_close(fd)
  return data
end

local function be32(data, at)
  return ((data:byte(at) * 256 + data:byte(at + 1)) * 256 + data:byte(at + 2)) * 256 + data:byte(at + 3)
end

local function le16(data, at)
  return data:byte(at) + data:byte(at + 1) * 256
end

local function le32(data, at)
  return data:byte(at) + data:byte(at + 1) * 256 + data:byte(at + 2) * 65536 + data:byte(at + 3) * 16777216
end

local function image_parse_dimensions(data)
  if type(data) ~= "string" then return nil end
  local len = #data
  if len >= 24 and data:sub(1, 8) == string.char(137, 80, 78, 71, 13, 10, 26, 10) then
    local w = be32(data, 17)
    local h = be32(data, 21)
    if w > 0 and h > 0 then return w, h end
    return nil
  end
  if len >= 10 and (data:sub(1, 6) == "GIF87a" or data:sub(1, 6) == "GIF89a") then
    local w = le16(data, 7)
    local h = le16(data, 9)
    if w > 0 and h > 0 then return w, h end
    return nil
  end
  if len >= 2 and data:byte(1) == 0xff and data:byte(2) == 0xd8 then
    local at = 3
    while at + 3 <= len do
      if data:byte(at) ~= 0xff then
        at = at + 1
      else
        local marker = data:byte(at + 1)
        if marker == 0xff then
          at = at + 1
        elseif marker == 0xd8 then
          at = at + 2
        elseif marker == 0xd9 or marker == 0xda then
          break
        else
          local length = data:byte(at + 2) * 256 + data:byte(at + 3)
          if length < 2 then break end
          local sof = (marker >= 0xc0 and marker <= 0xc3)
            or (marker >= 0xc5 and marker <= 0xc7)
            or (marker >= 0xc9 and marker <= 0xcb)
            or (marker >= 0xcd and marker <= 0xcf)
          if sof then
            if at + 8 > len then break end
            local h = data:byte(at + 5) * 256 + data:byte(at + 6)
            local w = data:byte(at + 7) * 256 + data:byte(at + 8)
            if w > 0 and h > 0 then return w, h end
            return nil
          end
          at = at + 2 + length
        end
      end
    end
    return nil
  end
  if len >= 30 and data:sub(1, 4) == "RIFF" and data:sub(9, 12) == "WEBP" then
    local chunk = data:sub(13, 16)
    if chunk == "VP8 " then
      local w = le16(data, 27) % 0x4000
      local h = le16(data, 29) % 0x4000
      if w > 0 and h > 0 then return w, h end
    elseif chunk == "VP8L" then
      local bits = le32(data, 22)
      local w = (bits % 0x4000) + 1
      local h = (math.floor(bits / 0x4000) % 0x4000) + 1
      if w > 0 and h > 0 then return w, h end
    elseif chunk == "VP8X" then
      local b1, b2, b3 = data:byte(25), data:byte(26), data:byte(27)
      local b4, b5, b6 = data:byte(28), data:byte(29), data:byte(30)
      local w = b1 + b2 * 256 + b3 * 65536 + 1
      local h = b4 + b5 * 256 + b6 * 65536 + 1
      if w > 0 and h > 0 then return w, h end
    end
  end
  return nil
end

local function image_measure(path, stat)
  local stamp = stat.mtime.sec * 1000000000 + stat.mtime.nsec
  local cached = image_dimensions[path]
  if cached ~= nil and cached.stamp == stamp and cached.size == stat.size then
    return cached.w, cached.h
  end
  local head = image_read_head(path, stat.size)
  local w, h = nil, nil
  if head ~= nil then w, h = image_parse_dimensions(head) end
  image_dimensions[path] = { stamp = stamp, size = stat.size, w = w, h = h }
  return w, h
end

local function uri_decode(value)
  if value:find("%%") == nil then return value end
  return (value:gsub("%%(%x%x)", function(hex)
    return string.char(tonumber(hex, 16))
  end))
end

local function image_resolve(buf, destination)
  local dest = vim.trim(destination)
  if dest == "" or dest:sub(1, 1) == "#" then return nil end
  if dest:match("^%a[%w+.-]*:") ~= nil then return nil end
  dest = uri_decode(dest)
  if dest:sub(1, 1) == "~" then dest = vim.fn.expand(dest) end
  local path = dest
  if not vim.startswith(path, "/") then
    local name = vim.api.nvim_buf_get_name(buf)
    local base = name ~= "" and vim.fn.fnamemodify(name, ":p:h") or vim.fn.getcwd()
    path = vim.fs.joinpath(base, path)
  end
  local real = vim.uv.fs_realpath(path)
  if real == nil then return nil end
  local cwd = vim.uv.fs_realpath(vim.fn.getcwd()) or vim.fn.getcwd()
  local prefix = cwd == "/" and "/" or (cwd .. "/")
  if real ~= cwd and not vim.startswith(real, prefix) then return nil end
  return vim.fs.normalize(real)
end

local function line_images(line)
  local found = {}
  local at = 1
  while true do
    local start = line:find("![", at, true)
    if start == nil then break end
    local close = line:find("](", start + 2, true)
    if close == nil then break end
    local p = close + 2
    local dest, finish
    if line:sub(p, p) == "<" then
      local gt = line:find(">", p + 1, true)
      if gt == nil then break end
      if line:sub(gt + 1, gt + 1) ~= ")" then
        at = gt + 1
      else
        dest = line:sub(p + 1, gt - 1)
        finish = gt + 1
      end
    else
      local rp = line:find(")", p, true)
      if rp == nil then break end
      dest = line:sub(p, rp - 1)
      finish = rp
    end
    if finish ~= nil then
      found[#found + 1] = { start_byte = start - 1, end_byte = finish, dest = dest }
      at = finish + 1
    end
  end
  return found
end

local function image_render(buf)
  if not image_enabled then return end
  if not vim.api.nvim_buf_is_valid(buf) or vim.bo[buf].filetype ~= "markdown" then
    image_clear(buf)
    image_notify(buf, {})
    return
  end
  local win = vim.fn.bufwinid(buf)
  if win == -1 then
    image_clear(buf)
    image_notify(buf, {})
    return
  end
  local info = vim.fn.getwininfo(win)[1]
  local text_width = math.max(0, (info and info.width or vim.o.columns) - (info and info.textoff or 0))
  if text_width < 8 then
    image_clear(buf)
    image_notify(buf, {})
    return
  end
  local line_count = vim.api.nvim_buf_line_count(buf)
  local lines = vim.api.nvim_buf_get_lines(buf, 0, -1, false)
  local max_cols = math.max(1, math.min(IMAGE_MAX_COLS, text_width - 1))
  local previews = {}
  local ids = image_ids[buf]
  if ids == nil then
    ids = {}
    image_ids[buf] = ids
  end
  local occurrences = {}
  for row = 0, #lines - 1 do
    local line = lines[row + 1]
    if line:find("![", 1, true) ~= nil then
      local found = line_images(line)
      local standalone = #found == 1
        and line:sub(1, found[1].start_byte):match("^%s*$") ~= nil
        and line:sub(found[1].end_byte + 1):match("^%s*$") ~= nil
      local leading = line:match("^%s*") or ""
      local indent = vim.fn.strdisplaywidth(leading)
      if indent >= text_width - 4 then indent = 0 end
      for _, item in ipairs(found) do
        local path = image_resolve(buf, item.dest)
        if path ~= nil then
          local stat = vim.uv.fs_stat(path)
          if stat ~= nil and stat.type == "file" and stat.size > 0 and stat.size <= IMAGE_MAX_BYTES then
            local w, h = image_measure(path, stat)
            if w ~= nil and h ~= nil and w > 0 and h > 0 then
              local natural_cols = math.max(1, w / IMAGE_CELL_W)
              local natural_rows = math.max(1, h / IMAGE_CELL_H)
              local scale = math.min(1, max_cols / natural_cols, IMAGE_MAX_ROWS / natural_rows)
              local cols = math.max(1, math.min(max_cols, math.floor(natural_cols * scale + 0.5)))
              local rows = math.max(1, math.min(IMAGE_MAX_ROWS, math.floor(natural_rows * scale + 0.5)))
              local count = occurrences[path] or 0
              occurrences[path] = count + 1
              local key = path .. "|" .. tostring(count)
              local id = ids[key]
              if id == nil then
                id = image_next_id
                image_next_id = image_next_id + 1
                ids[key] = id
              end
              if #previews < IMAGE_MAX_PREVIEWS then
                previews[#previews + 1] = {
                  id = id,
                  path = path,
                  rows = rows,
                  cols = cols,
                  indent = indent,
                  row = row,
                  standalone = standalone,
                  label = line:sub(item.start_byte + 1, item.end_byte),
                }
              end
            end
          end
        end
      end
    end
  end

  local standalone_rows = {}
  for _, preview in ipairs(previews) do
    if preview.standalone then standalone_rows[preview.row] = true end
  end
  local hidden = {}
  for row in pairs(standalone_rows) do
    if row + 1 < line_count and not standalone_rows[row + 1] then hidden[row] = true end
  end

  image_clear(buf)
  local above = {}
  local below = {}
  for _, preview in ipairs(previews) do
    local anchor_row = preview.row + 1
    local anchor_above = true
    if preview.row + 1 >= line_count then
      anchor_row = preview.row
      anchor_above = false
    end
    local indent = string.rep(" ", preview.indent)
    local virt = {}
    for index = 0, preview.rows - 1 do
      local marker = IMAGE_MARKER .. ":" .. tostring(preview.id) .. ":" .. tostring(index)
      virt[#virt + 1] = { { indent .. marker, "HulalaImageMarker" } }
    end
    local group = anchor_above and above or below
    local lines_for_row = group[anchor_row]
    if lines_for_row == nil then
      lines_for_row = {}
      group[anchor_row] = lines_for_row
    end
    for _, line in ipairs(virt) do lines_for_row[#lines_for_row + 1] = line end
    if hidden[preview.row] then
      pcall(vim.api.nvim_buf_set_extmark, buf, image_ns, preview.row, 0, {
        end_row = preview.row,
        end_col = 0,
        conceal_lines = "",
      })
    end
  end
  for anchor_row, virt in pairs(above) do
    pcall(vim.api.nvim_buf_set_extmark, buf, image_ns, anchor_row, 0, {
      virt_lines = virt,
      virt_lines_above = true,
    })
  end
  for anchor_row, virt in pairs(below) do
    pcall(vim.api.nvim_buf_set_extmark, buf, image_ns, anchor_row, 0, {
      virt_lines = virt,
      virt_lines_above = false,
    })
  end

  local payload = {}
  for _, preview in ipairs(previews) do
    payload[#payload + 1] = {
      id = preview.id,
      path = preview.path,
      rows = preview.rows,
      cols = preview.cols,
      label = preview.label,
    }
  end
  image_notify(buf, payload)
end

local function image_schedule(buf)
  if not image_enabled or buf == nil or not vim.api.nvim_buf_is_valid(buf) then return end
  local timer = image_timers[buf]
  if timer == nil then
    timer = vim.uv.new_timer()
    image_timers[buf] = timer
  end
  timer:stop()
  timer:start(IMAGE_DELAY, 0, vim.schedule_wrap(function()
    if vim.api.nvim_buf_is_valid(buf) then pcall(image_render, buf) end
  end))
end

local function image_forget(buf)
  local timer = image_timers[buf]
  if timer ~= nil then
    timer:stop()
    if not timer:is_closing() then timer:close() end
    image_timers[buf] = nil
  end
  image_clear(buf)
  image_notify(buf, {})
  image_ids[buf] = nil
  image_payload[buf] = nil
end

if image_enabled then
  _G.HulalaImagePreviewChanged = image_schedule
  -- A reconnecting client lost the last metadata notification; clear the
  -- dedupe stamp so the next scan sends it again even though the buffer did not
  -- change.
  _G.HulalaImagePreviewRefresh = function(buf)
    image_payload[buf] = nil
    image_schedule(buf)
  end
  vim.api.nvim_create_autocmd({ "FileType", "BufReadPost", "BufEnter", "BufWinEnter" }, {
    callback = function(args)
      if vim.bo[args.buf].filetype == "markdown" then
        image_schedule(args.buf)
      elseif image_payload[args.buf] ~= nil then
        image_clear(args.buf)
        image_notify(args.buf, {})
      end
    end,
  })
  vim.api.nvim_create_autocmd({ "TextChanged", "TextChangedI", "BufWritePost" }, {
    callback = function(args)
      if vim.bo[args.buf].filetype == "markdown" then image_schedule(args.buf) end
    end,
  })
  local function image_schedule_visible()
    for _, win in ipairs(vim.api.nvim_list_wins()) do
      local buf = vim.api.nvim_win_get_buf(win)
      if vim.bo[buf].filetype == "markdown" then image_schedule(buf) end
    end
  end
  vim.api.nvim_create_autocmd({ "VimResized", "WinResized" }, { callback = image_schedule_visible })
  vim.api.nvim_create_autocmd({ "BufDelete", "BufWipeout" }, {
    callback = function(args) image_forget(args.buf) end,
  })
  image_schedule(vim.api.nvim_get_current_buf())
end`
