---
slug: hll-shorter-hulala-command
title: Hulala 0.4.10：用 hll 简写命令
description: Hulala 0.4.10 新增 hll 简写命令，终端标签改为小写 hulala，并升级到 DeepSeek Harness 0.3.0-rc.3。
date: 2026-12-16
version: 0.4.10
---

如果你觉得每次都要敲全 `hulala` 太长，Hulala 0.4.10 新增了 `hll` 简写。它和全拼是同一个程序：`hll`、`hll update`、`hll host status`、`hll ssh dev`、`hll uninstall` 都会把参数原样交给同一个启动器，行为与 `hulala` 完全一致。

## hll 是什么

独立安装脚本把 `hulala` 命令放进 `PATH` 里的某个目录时，现在会在同一个目录里再放一个 `hll`。两个名字都是软链，指向 `$HULALA_HOME/bin/hulala` 这个真实命令。这个脚本负责选择安装器自带的或系统的 Node.js 运行时，读取安装目录里的 `active.json`，再通过 `launcher.mjs` 启动当前激活的版本。你敲的是哪个名字不参与这些判断，所以子命令和参数在两种写法下完全相同。

npm 包里的 `bin` 也同时声明了两个名字。执行 `npm install -g hulala` 之后，全局命令目录里会同时出现 `hulala` 和 `hll`，卸载这个包时 npm 或 bun 也会把两个入口一起移除。`npx hulala@latest` 仍然按包名解析；安装到本机之后，简写命令就一直在终端里可用。

两种写法可以在同一个 shell 里随意混用。`hulala host start` 和 `hll` 连接的是同一个 Host，`hll doctor` 检查的也是同一份安装和状态目录。

## 为什么不做成 shell alias

在 `.zshrc` 里写一行 `alias hll=hulala` 只对读取了这份配置的交互式 shell 生效。脚本里、`ssh host hll ...` 这种非交互命令里，以及还没重新加载配置的新 shell 里，它都不存在。Hulala 的安装脚本本来就已经按 Python 控制台脚本的习惯，在用户已有的 `PATH` 目录里放了一个指向真实命令的软链，再加一个同名规则下的软链不需要改任何 dotfile。

如果这个名字已经被别的程序占用，安装器不会覆盖它。它会保留原来的 `hll`，只在 stderr 打印一条没有安装简写的警告。卸载时也会先核对链接目标，只有仍然指向本次安装启动器的 `hll` 才会被删除；被用户换成别的文件的链接会留在原处。

`--add-to-path` 在机器没有可写 PATH 目录时仍会写入以前那个带标记的 profile 块，`--no-add-to-path` 也仍然可以跳过这一步。正常使用已有的 PATH 目录时，这两个选项都和简写命令无关。

## 安装和升级时会发生什么

用 `curl -fsSL https://hulala.ai/install.sh | sh` 全新安装时会同时创建两个链接，从 0.4.10 开始执行 `hulala install` 也会。安装后的更新会原地改写共享的启动器文件，两个链接继续指向新的激活版本，所以之后 `hll update` 和 `hulala update` 可以互换使用。

已有安装升级时有一个过渡细节。如果你现在停留在 0.4.9 或更早版本，执行 `hulala update` 时真正运行的是旧版本的更新程序，它还不认识这个新别名。它能把 0.4.10 安装好，但 `hll` 链接要等新版本的安装代码运行一次才会出现。升级完成后再执行一次安装脚本，或者在 0.4.10 上运行一次 `hulala install`，就会补上 `hll`。配置、凭据、Session 和 Workspace 都不会动，这一步只是在已有的 `hulala` 命令旁边增加第二个软链。

## 标签页里也改成了小写 hulala

这个版本同时改了终端窗口标题里的拼写。本地标签页原来显示 `pi - Hulala:Fix the composer`，现在显示 `pi - hulala:Fix the composer`；远程窗口显示 `root@dev:pi - hulala:Fix the composer`。标题里的产品名改成小写，和终端里敲的命令一致。机器前缀、Session 目录和 Host 给出的 Session 标题位置都不变，不能安全写入标题的控制字符仍然会在发送终端序列前被清掉。

## 同步升级内置的 DeepSeek Harness

Hulala 0.4.10 内置的 DeepSeek Harness 升到了当前的 stable 版本 0.3.0-rc.3，Cordis 也到了 4.2.1。随 Host 一起分发的目录级 MCP 桥接插件（`@colinagent/dsh-mcp` 0.2.1）和聊天机器人（`@colinagent/hulala-bot` 0.3.27）都按同一个 DSH 版本重新发布，peer 依赖范围也保持一致，因此 profile 不会在 Host 旁边再解析出一份旧的 DSH 包。已有的 Session、审批、插件和配置不需要迁移。

## 怎么拿到这一版

通过[下载页面](/download/) 安装 Hulala 可以获得全新的安装，已经有旧版本的话先更新，再执行一次安装脚本就能立刻补上 `hll`。上一版关于[安装器恢复包内锁文件](/zh-CN/blog/installer-restores-its-packaged-lockfile/) 的说明讲了 0.4.9 的修复；0.4.10 保留了这个修复，改动只有命令名选项、标签页拼写和内置运行时版本。
