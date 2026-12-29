---
slug: markdown-images-in-terminal-editor
title: 编辑器里直接显示 Markdown 图片
description: Hulala 0.4.12 在编辑器列里画出 Markdown 本地图片，支持 Kitty 与 iTerm2 终端，本地和 SSH 远程 Host 都能用。
date: 2026-12-29
version: 0.4.12
---

在终端里写 Markdown 笔记时，`![](assets/screenshot.png)` 往往只是一行路径文字。Hulala 0.4.12 在编辑器列里把本地图片直接画出来；终端支持 Kitty 或 iTerm2 图形协议时能看到图片，不支持的终端仍然保留原来的 Markdown 源码。

## 粘贴一张图就能看到

在编辑器列（`Ctrl-G` 或 `/editor`）打开 Markdown 笔记，剪贴板里有图片时按 `Ctrl-V`。Hulala 会把图片存到笔记旁边的 `assets/20261229-204041.png`（文件名是时间戳，目录和模板可以用 `g:hulala_paste_image_dir`、`g:hulala_paste_image_name` 修改），并在光标处插入 Markdown 链接，链接下方立刻显示图片。

手写链接也一样。编辑器按笔记所在目录解析相对路径，读取 PNG、JPEG、GIF 或 WebP 文件头得到像素尺寸，再按编辑器列的宽度缩放：最多 60 列、20 行，单元格按 9×18 估算。10 MB 以内的图片都会预览；非 PNG 图片交给对话里已经在用的 PNG 转换器处理，供 Kitty 协议显示。

独立成行的图片链接在画图时会收起源码，图片正好占用那一行的位置。把光标移回该行或进入插入模式，源码会重新出现，图片仍留在下方。如果链接在文件最后一行，源码会保持显示、图片画在下面，因为图片占位行需要挂在一行之后。链接和正文写在同一行时，源码也同样保留。

## 哪些终端能画出图片

负责画图的是终端客户端，不是 Neovim，所以当前终端需要支持对应的图形协议。Kitty 图形协议可以用在 Ghostty、kitty、WezTerm 等终端里，iTerm2 协议则对应 iTerm2。在 tmux 里以及 Terminal.app 中，编辑器会把链接当作普通 Markdown：既不预留空行，也不发送图片字节，图片行始终是可读的文字，不会变成一行空白。

## 图片字节从哪里来

Neovim 跑在 Host 上，它可能是本机，也可能是 `hulala ssh` 对面的远程机器。只有它知道缓冲区里哪一行是图片链接、图片需要占多少行，所以它把占位行和一份路径清单交给终端客户端。客户端不会在本机直接读这个路径，而是通过 Session 的 workspace 文件路由向同一个 Host 要字节；Host 仍把读取限制在 Session 的 workspace 里，并执行大小限制。因此远程 Host 和本地 Host 的行为完全一样。

客户端把每个带标记的占位块换成 Kitty 图形（或 iTerm2 图片）。滚动到图片顶部离开视口时，Kitty 协议会用源矩形裁掉上半部分，而不是让整张图消失。文件不存在、读不到、在 workspace 之外或解码失败时，这一行退回原来的 Markdown 源码。预览不修改文档内容，只是编辑器列里的一种显示。

## 目前还做不到的事

指向 `http://`、`https://` 的链接不会预览，Session workspace 之外的路径也不会。只支持本地 PNG、JPEG、GIF、WebP，SVG 和 PDF 不画。除了 Markdown 链接本身，没有单独的尺寸或图注控制。既不支持 Kitty 也不支持 iTerm2 的终端只会看到源码，不会留下预留的空块。

## 0.4.12 的其他改动

底部状态栏这一版重新排了位置：当前目录的 Git 分支从 Session 侧栏移到左侧，中间的上下文、速度、token 和缓存命中读数与模型、思考等级放在一起，右侧仍是轮换的使用提示；同时增加了整个日志的缓存命中占比。

编辑器文件树里未跟踪文件、点文件、选择器路径和结果计数不再使用接近背景色的边框墨色，Git 状态和自身文字改成了清晰可读的颜色；键盘所在的当前行用文字墨色标示，不再铺一条填充背景。

Hulala 0.4.12 内置 DeepSeek Harness 0.4.0-rc.1（当前 stable 版本）和 Cordis 4.3.0。随 Host 分发的目录级 MCP 桥接插件（`@colinagent/dsh-mcp` 0.2.2）与聊天机器人（`@colinagent/hulala-bot` 0.3.28）都按同一个 DSH 版本重新发布；Session 内容搜索改为读取 DSH 的流式 `session/searchStream` 接口。

通过[下载页面](/download/) 安装 Hulala 即可拿到 0.4.12，已有安装也可以直接运行 `hulala update`。上一版关于[侧栏显示 Git 分支](/zh-CN/blog/git-branch-in-session-rail/) 的说明介绍了 0.4.11 的改动。
