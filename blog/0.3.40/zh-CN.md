---
slug: agent-knows-which-product-it-is
title: agent 知道自己是谁了
description: Hulala 0.3.40 不再让 agent 自称 DeepSeek Harness，并给它一份带版本、可随时查阅的 Hulala 说明 skill。
date: 2026-11-30
version: 0.3.40
---

问终端里的 agent「哪个键打开 Neovim 栏」，它不该靠猜。在此之前它会猜，而且是两种猜法：把自己当成 Hulala 底下的运行时，以及手里根本没有一份描述 Hulala 命令和快捷键的文档。0.3.40 把这两件事都补上，第二件是一个你自己也能读的文件。

## 它不知道的两件事

第一件是身份。Hulala 建在 DeepSeek Harness 之上，而它的提示词注册表在每一段系统提示词开头硬编码了一句：「You are an AI agent powered by DeepSeek Harness.」。模型只读到这一句时，会得出自己「就是 Harness」的结论，你问它是谁，它就照这个答。Hulala 是产品，Harness 是引擎。这句话现在写的是「You are Hulala, an AI agent built on DeepSeek Harness.」。

第二件是文档缺席。系统提示词是刻意短的，产品事实——三个项目、仓库地址、状态放在哪、每个斜杠命令、每个快捷键——不该塞进一段每轮都要付费的话里。于是 agent 只能从代码里推断，或者编。

## agent 现在读什么

每个 Host 启动时都会给自己写一份 skill：

```
~/.agents/skills/hulala/SKILL.md
```

它就是一份普通的 agent skill，用的是 DeepSeek Harness 本来就会从共享目录 `~/.agents/skills` 里发现的格式：Hulala 是什么、和 DeepSeek Harness 是什么关系、三个项目和它们的公开仓库、配置和会话放在哪、每个斜杠命令和别名、所有默认快捷键、安装与更新命令。它还写明：当答案在代码里时，可以把公开仓库 clone 到临时目录自己读。

文件 frontmatter 里带着发布版本，Host 每次启动比对整份文档：换版本就重写，同版本就不动，回滚会把旧版文本写回去。你不需要为它跑迁移，它也不会过期停在旧版本上。

因为它是 skill 而不是提示词正文，所以是按需加载的：一整段会话里不问 Hulala 的事，就不会为这份文档付费。目录里只有一行，正文在问题到来时才出现。

## 代价和边界

这份文件是生成的。文首写着这句话，手改会在下一次启动被覆盖——想留自己的笔记，就在旁边另建一个 skill，两个都会被发现。

它是英文，且不做本地化：一份文档、一个事实来源，它在正文里要求模型用提问者的语言回答。

读共享目录 `~/.agents/skills` 的任何 agent 都能用它，不只是 Hulala——它是普通的 skill，不是私有的机制。

还有一个边界值得写清楚：快捷键表是客户端的默认值。如果你改过 `~/.hulala/config/keybindings.json`，文档里仍然是默认键位，真正生效的那一份还是用 `/keys` 看。这一点也写进了文档里。

[安装或更新 Hulala](/download/)，或者读[上一个版本关于插件加载的说明](/blog/plugin-installed-but-not-loaded/)。
