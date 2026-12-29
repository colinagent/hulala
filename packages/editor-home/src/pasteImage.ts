/**
 * The Lua Neovim runs for one clipboard image pasted into the editor column.
 *
 * The clipboard belongs to the client, while the note and its Neovim live on
 * the Host — the same machine for a local Host and another machine behind
 * `hulala ssh`. The client therefore reads the image and sends its base64 bytes
 * over the editor channel; this script writes the file beside the current
 * buffer on the Host and inserts the link at the cursor. Nothing here asks the
 * client which path to use, so one request is the same on both kinds of Host.
 *
 * Defaults match img-clip.nvim: images land in `assets/` beside the note and
 * are named with a strftime template. Two user globals override them from
 * `init.lua`:
 *
 * - `g:hulala_paste_image_dir` — directory relative to the note (or absolute);
 * - `g:hulala_paste_image_name` — strftime filename template, no extension;
 * - `g:hulala_paste_image_alt` — optional alt text (empty by default).
 *
 * `nvim_exec_lua` passes the base64 payload and media type as `...`.
 */
export const PASTE_IMAGE_LUA = `local data, media_type = ...
local ok, err = pcall(function()
  local extensions = { ["image/png"] = "png", ["image/jpeg"] = "jpg", ["image/webp"] = "webp", ["image/gif"] = "gif" }
  local extension = extensions[media_type]
  if extension == nil then error("unsupported image type: " .. tostring(media_type)) end
  if type(data) ~= "string" or data == "" then error("empty image") end
  local buf = vim.api.nvim_get_current_buf()
  if not vim.bo[buf].modifiable then error("the current buffer is not modifiable") end
  if vim.bo[buf].readonly then error("the current buffer is read-only") end

  local name = vim.api.nvim_buf_get_name(buf)
  local base = name ~= "" and vim.fn.fnamemodify(name, ":p:h") or vim.fn.getcwd()
  local configured_dir = vim.g.hulala_paste_image_dir
  if type(configured_dir) ~= "string" or configured_dir == "" then configured_dir = "assets" end
  local directory = vim.fn.expand(configured_dir)
  if not vim.startswith(directory, "/") then directory = vim.fs.joinpath(base, directory) end
  directory = vim.fs.normalize(directory)
  vim.fn.mkdir(directory, "p")

  local configured_name = vim.g.hulala_paste_image_name
  if type(configured_name) ~= "string" or configured_name == "" then configured_name = "%Y%m%d-%H%M%S" end
  local formatted_ok, formatted = pcall(vim.fn.strftime, configured_name)
  local leaf = formatted_ok and type(formatted) == "string" and formatted or "image"
  leaf = leaf:gsub("[%c/]", "-"):gsub("^%s+", ""):gsub("%s+$", "")
  if leaf == "" then leaf = "image" end

  local bytes = vim.base64.decode(data)
  if type(bytes) ~= "string" or #bytes == 0 then error("the image is empty") end

  local path, fd
  for index = 0, 999 do
    local suffix = index == 0 and "" or ("-" .. index)
    local candidate = vim.fs.joinpath(directory, leaf .. suffix .. "." .. extension)
    local opened, open_err = vim.uv.fs_open(candidate, "wx", 384)
    if opened ~= nil then
      fd, path = opened, candidate
      break
    end
    if open_err ~= nil and not tostring(open_err):match("EEXIST") then
      error("cannot create " .. candidate .. ": " .. tostring(open_err))
    end
  end
  if fd == nil or path == nil then error("cannot find a free image file name") end

  local offset = 0
  while offset < #bytes do
    local chunk = offset == 0 and bytes or bytes:sub(offset + 1)
    local written, write_err = vim.uv.fs_write(fd, chunk, offset)
    if written == nil or written == 0 then
      vim.uv.fs_close(fd)
      pcall(vim.uv.fs_unlink, path)
      error("cannot write " .. path .. ": " .. tostring(write_err))
    end
    offset = offset + written
  end
  vim.uv.fs_close(fd)

  local relative = vim.fs.relpath(base, path)
  if type(relative) ~= "string" or relative == "" then relative = path end
  local filetype = vim.bo[buf].filetype
  local lower = name:lower()
  local markdown = filetype == "markdown" or filetype == "mdx"
    or lower:match("%.md$") ~= nil or lower:match("%.markdown$") ~= nil
  local insertion = relative
  if markdown then
    local destination = relative
    if destination:find("[%s%(%)<>]") then destination = "<" .. destination .. ">" end
    local configured_alt = vim.g.hulala_paste_image_alt
    local alt = type(configured_alt) == "string" and configured_alt or ""
    insertion = "![" .. alt .. "](" .. destination .. ")"
  end

  local win = vim.api.nvim_get_current_win()
  local row, col = unpack(vim.api.nvim_win_get_cursor(win))
  vim.api.nvim_buf_set_text(buf, row - 1, col, row - 1, col, { insertion })
  vim.api.nvim_win_set_cursor(win, { row, col + #insertion })
  -- An RPC buffer edit does not fire TextChangedI: ask the preview watcher to
  -- look now instead of waiting for the next keystroke.
  local refresh = rawget(_G, "HulalaImagePreviewChanged")
  if type(refresh) == "function" then pcall(refresh, buf) end
  return path
end)
if not ok then
  vim.notify("hulala: could not paste image: " .. tostring(err), vim.log.levels.ERROR)
end`
