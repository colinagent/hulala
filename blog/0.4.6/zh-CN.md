---
slug: plugins-and-computer-use-in-the-terminal
title: 在终端里管理插件和 computer use
description: Hulala 0.4.6 增加 /plugins 设置页，可开启 Computer use、调整 Subagent 与搜索设置，并内置 Telegram 和飞书机器人。
date: 2026-12-14
version: 0.4.6
---

你之前想开 Computer use，得先打开浏览器里的官方设置页；想用聊天机器人，先要单独执行一次安装命令。0.4.6 把这两件事都搬进了终端客户端：输入 `/plugins` 就能改内置插件设置，`@colinagent/hulala-bot` 也成了 Host 默认自带的一部分。

## 一个页面管理 Host 本来就有的设置

在输入框里输入 `/plugins`。弹窗列出五个内置 Host 插件：Subagent、Web search and fetch、Agent loop、Shell 和 Computer use。点开每一项，看到的是 Host profile 里同一份设置，也就是官方 Web 设置页读取的那一份。全新 profile 显示的是上游默认值，终端没有另存一套配置。

页面没有自己的配置文件。它调用 Host 的 settings describe 和 mutate 操作，读取解析后的值，再按路径提交编辑，并带上当前 section 的 revision。如果另一个客户端刚改过同一节，这次写入会被拒绝，而不是把新值悄悄覆盖掉。

操作方式和终端里的其他界面一致。`Enter` 打开一项或切换开关；数字输入框留空会恢复默认值；`r` 重新从 Host 读取。Subagent 的模型选择会先把开关、允许的模型路由和默认路由一起暂存，再一次性保存，因此 Host 不会收到“已启用但允许列表为空”的组合。页面覆盖 Subagent 深度与并行上限，Web 搜索与抓取的提供方、DeepSeek API 结果数和计费方式，Agent loop 的并行工具调用数，Shell 超时和输出上限，以及 Computer use 的开关。

## Computer use 默认关闭，需要你手动打开

默认值和上游保持一致：Computer use 是关的。打开 Plugins，进入 Computer use，把 Enable computer use 切到开。macOS 上 Host 随后会加载内置的原生 provider，页面显示它报告的权限状态：

```
Accessibility       Not allowed
Screen Recording    Not allowed
Helper application  DSH Computer Use.app
```

在 macOS 上这两项权限都授予之前，provider 还不能操作应用。在权限行上按 `Enter`，页面会请 Host 调起原生权限引导；按 `o` 则为这一项打开系统设置。授权之后，Computer use 的工具才会进入 Session；standard preset 里看到的工具是 `cua_run_code`。控制应用仍然走 Session 已有的审批卡片；如果只想让 agent 看屏幕、不接管鼠标键盘，`blockSystemInput` 开关也还在。

机器上不会多一个服务或端口。原生 provider 跑在本来就承载 Session 的 Host 进程里，终端只是通过已有的连接读写这份设置。

## 聊天机器人不再是单独安装

`@colinagent/hulala-bot` `0.3.26` 现在随 Hulala 一起打包，并自动链接进默认的 `tui` Host profile。不再需要 `hulala install bot`，也不用自己 `plugin add`。更新 Hulala 时，内置的那一份会一起更新。

全新 Host 还没有 Telegram 或 Lark 凭据，所以 bot 那一行在配置文件存在之前保持关闭。这样新安装的 `/health` 不会报一个坏掉的插件。配置只需要写一次：

```sh
hulala plugin --profile tui exec hulala-bot --init
```

然后用 `hulala host stop` 和 `hulala host start` 重启 Host。Telegram 走长轮询，飞书或 Lark 走自己的长连接，本机不会新增监听端口。token 和应用密钥保存在操作系统钥匙串里，配置文件只放引用和允许名单。每个聊天挂一个 Session，审批以按钮出现在聊天里，`/cwd`、`/switch` 和 `/tasks` 在聊天侧也能用。

## 底下的 DeepSeek Harness 0.3

这个版本把内置的 DeepSeek Harness 从 `0.2.2-rc.5` 升到了 `0.3.0-rc.2`，并且直接使用上游提供的 skill 和工具，而不是复制一份。skill 目录现在包含 `dsh-doc`、`dsh-upgrade-plugin` 和 `office`；standard preset 提供只读的 `cordis_inspect`、`plugin_manager`，以及文档工具、goal、定时任务、subagent 和 Cordis preset。`GET /api/startup` 同时报告官方 MCP manager 配置的 server，以及 Hulala 自带的目录级桥接 `@colinagent/dsh-mcp`，后者读取 `~/.agents/mcp.json` 和 `<cwd>/.agents/mcp.json`。

升级还把 Node.js 下限提高到 `24.22.3`，跟随了新的 Connection 与 WebServer 鉴权接口，并重新生成了子进程 runner 的本地 patch。旧版本里的 Creator mode 开关被移除了。DeepSeek Harness 0.3.0 的 standard preset 启动依赖 inspect registry，之前默认关掉它的 Host 行会让所有 standard Session 无法启动。

## 还需要你做的事

macOS 上不授予 Accessibility 和 Screen Recording，Computer use 仍然用不了；设置页会如实显示 `Not allowed`，不会假装已经可用。终端的 `/plugins` 覆盖的是上面列出的五个内置插件设置，它不是另一个 Web workbench，只存在于浏览器设置界面的页面不会在终端里重画。

自定义 Host 插件仍然通过 `hulala plugin --profile tui add <包名>` 安装；bot 也仍然需要自己的凭据配置和允许名单。`hulala update` 不会替你给系统权限或填 token。

运行 `hulala update` 或[安装 Hulala](/download/) 即可拿到这个版本。上一个版本 [0.4.5 按目录整理了 Session 列表](/zh-CN/blog/a-session-list-that-knows-its-folder/)，解释了按目录分组的会话栏。
