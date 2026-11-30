---
slug: updating-the-agent-s-own-documentation
title: agent 自己的说明书，现在跟着更新走
description: Hulala 0.4.0 让 updater 从发布归档里发布受管的 skill，文件在 Host 启动之前就已经写着新装的版本。
date: 2026-11-30
version: 0.4.0
---

Hulala 里给模型准备了一份小文档：Hulala 是什么、状态放在哪、每个命令、每个快捷键。0.4.0 把这份文档并进了更新本身，它不会再描述你刚替换掉的那个版本。

## 装完到启动之间的那段空白

每个 Host 都会把一份带版本的说明写进 `~/.agents/skills/hulala/SKILL.md`，DeepSeek Harness 从同一个共享目录读取它，和其他 agent 一样。在此之前，Host 是唯一的写入者，而且只在启动时写。这留下了两个缺口。

第一个是时间。`hulala update` 装好新版本、停掉旧 Host，文档却停在上一个版本，直到下一次启动。这是个共享文件，别的 agent 可能已经读到旧文本，而新版本早就落在磁盘上了。

第二个更糟，因为它悄无声息。没有通过 `hulala` 命令启动的 Host——`node runtime/host.mjs`，以及打包时的启动探针——拿不到发布版本，会退回私有构建号。于是文档写着 `hulala-version: "0.1.4"`，而实际发布是 0.3.40。没有任何东西报错，文件只是描述了错的东西。

## 现在由 updater 负责

发布归档里带着渲染好的文档，打包时用 Host 启动所读的同一个模块生成。`hulala install`、`hulala update`、`hulala rollback` 在激活某个版本时把它拷进共享的 agent 目录——在任何 Host 启动之前。

顺序就是要点。updater 是唯一改变「装了什么」的东西，所以也该由它决定「装上的版本如何描述自己」。文本来自归档，而不是来自执行拷贝的那个命令，所以旧客户端更新到新版本时写下的仍然是新文档——这正是「在 updater 里现场渲染」会做错的那一格。

Host 启动时的那次写入原样保留，作为兜底：源码检出、手改过的文件、安装时 agent home 不可写，最终都会得到同一份文档。两个写入方都会先比对，所以第二遍只多一次读。

版本来源的缺口也一起补上了。没有传入发布版本的 Host 现在读自己入口旁的 `package.json`——打包树里那本来就是发布版本；私有构建号退到最后一位，而不再是默认答案。

## 不变的

文件仍然是生成的：改了它，下一次安装或启动就会覆盖，个人的东西应该放在旁边另一个 skill 里，两个都会被发现。它仍然是一份英文文档，任何读 `~/.agents/skills` 的 agent 都能用；里面列的仍然是客户端的默认快捷键——你自己的键位还是用 `/keys` 看。

[安装或更新 Hulala](/download/)，或者读[上一个版本关于身份行和 skill 的说明](/blog/agent-knows-which-product-it-is/)。
