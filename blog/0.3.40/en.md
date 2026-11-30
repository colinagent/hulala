---
slug: agent-knows-which-product-it-is
title: The agent knows which product it is
description: The agent no longer introduces itself as DeepSeek Harness, and Hulala 0.3.40 ships a versioned Hulala skill it can read on demand.
date: 2026-11-30
version: 0.3.40
---

Ask the agent in your terminal which key opens the Neovim column, and it should not guess. Until now it did, in two different ways: it answered as if it were the runtime underneath Hulala, and it had no document describing Hulala's own commands and shortcuts. 0.3.40 fixes both, and the second one is a file you can read yourself.

## The two ways it did not know

The first is an identity line. The agent runtime Hulala is built on, DeepSeek Harness, opens every system prompt with a hardcoded sentence: "You are an AI agent powered by DeepSeek Harness." A model that reads that first and nothing else concludes it *is* the Harness, and says so when you ask who it is. Hulala is the product; the Harness is the engine. That sentence now reads "You are Hulala, an AI agent built on DeepSeek Harness."

The second is the absence of a document. The system prompt is deliberately short, and product facts — the projects, the repositories, where the state lives, every slash command, every shortcut — do not belong in a sentence you pay for on every turn. So the agent had to infer them from the code, or invent them.

## What the agent reads now

Every Host writes a skill for itself on start:

```
~/.agents/skills/hulala/SKILL.md
```

It is an ordinary agent skill, in the format DeepSeek Harness already discovers from the shared `~/.agents/skills` directory: what Hulala is, how it relates to DeepSeek Harness, the three projects and their public repositories, where configuration and Sessions live, every slash command with its aliases, every default shortcut, and the install and update commands. It also tells the agent that cloning the public source into a temporary directory is allowed when the answer is in the code.

The file carries the release version in its frontmatter, and the Host compares the whole document on every boot. A new release rewrites it; the same release leaves it alone. Rolling back writes the older text back. You never run a migration for it, and it cannot go stale behind an update.

Because it is a skill and not prompt text, it is loaded on demand: a session that never asks about Hulala never pays for the document. The catalog shows one line; the body arrives when the question does.

## What this costs, and what stays

The file is generated. It says so at the top, and a hand edit is replaced on the next start — if you want your own notes, put them in a skill of your own beside it, and both will be discovered.

It is English, and it is not localized: one document, one truth, and it tells the model to answer in the language of whoever is asking.

Any agent that reads the shared `~/.agents/skills` directory can use it too, not only Hulala, because it is a plain skill rather than a private mechanism.

And there is a limit worth stating: the shortcut table is the client's defaults. If you have rebound `~/.hulala/config/keybindings.json`, the document still lists the defaults, and `/keys` remains the command that shows what is actually in force. The agent is told that too.

[Install or update Hulala](/download/), or read [the previous release post](/blog/plugin-installed-but-not-loaded/) about plugin loading.
