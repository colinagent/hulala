---
slug: updating-the-agent-s-own-documentation
title: The update carries the agent's own docs
description: Hulala 0.4.0 publishes its managed agent skill from the release archive, so the document names the installed version before any Host starts.
date: 2026-11-30
version: 0.4.0
---

Hulala keeps a small document for the model that runs inside it: what Hulala is, where it keeps its state, every command, every shortcut. 0.4.0 moves that document into the update itself, so it stops describing the release you replaced.

## The window between installing and starting

Every Host writes a versioned reference into `~/.agents/skills/hulala/SKILL.md`, and DeepSeek Harness reads it from the same shared directory any other agent does. Until now the Host was the only writer, at start. That left two gaps.

The first is time. `hulala update` installs the new release and stops the old Host; the document stayed on the previous version until the next start. It is a shared file, so another agent could read the old text while the new release was already on disk.

The second is worse because it is silent. A Host started without the `hulala` command — `node runtime/host.mjs`, and packaging's own boot probe — had no release version passed to it and fell back to the private build number. The document then said `hulala-version: "0.1.4"` while the release was 0.3.40. Nothing failed; the file simply described the wrong thing.

## The updater owns it now

The release archive carries the rendered document, generated at packaging time from the same module the Host uses. `hulala install`, `hulala update` and `hulala rollback` copy it into the shared agent home when they activate a version, before a Host can start.

That ordering is the point. The updater is the only thing that changes what is installed, so it is the only thing that must decide what the installed release says about itself. The text comes from the archive, not from the command doing the copy, so an older client updating to a newer release still writes the newer document — the case a "render it in the updater" design gets wrong.

The Host keeps its own pass at start, unchanged, as the fallback: a source checkout, a hand-edited file, and an install whose agent home was not writable all end up with the same document. Both writers compare first, so the second pass is one read.

The version gap closed with it. A Host with no release version passed in now reads it from the package manifest beside its entrance, which is the release by construction; the private build number is the last resort instead of the default.

## What stays the same

The file is still generated: edit it and the next install or start replaces it, so personal notes belong in a skill of your own beside it. It is still one document in English, shared by any agent that reads `~/.agents/skills`, and it still lists the client's default shortcuts — `/keys` remains the answer for what your bindings actually are.

[Install or update Hulala](/download/), or read [the previous release post](/blog/agent-knows-which-product-it-is/) about the identity line and the skill itself.
