---
slug: installer-restores-its-packaged-lockfile
title: Fix an installer that rewrote its own lockfile
description: Hulala 0.4.9 fixes the installer integrity check by restoring the packaged package-lock.json after npm ci, so macOS and Linux arm64 installs complete.
date: 2026-12-16
version: 0.4.9
---

A fresh install of Hulala 0.4.8 could stop right after npm finished with `Integrity mismatch: runtime/package-lock.json`. The files it had just unpacked were fine. The installer had changed one of them, then asked the package validator whether the package still matched the manifest that was written before the change.

## What the installer changed

Every platform archive ships with its own `runtime/package-lock.json`, generated during packaging on that runner. The release index publishes one shared lock for all four platforms, so `hulala install` can fetch a single immutable dependency description. The installer wrote that shared lock into the unpacked `runtime/package-lock.json`, ran `npm ci`, and only later staged and validated the package.

When the runner's npm produced the same lock bytes as the shared one, nothing went wrong. On this release npm hoisted a few nested packages differently on some runners, so the macOS archives and the Linux arm64 archive carried a different lock from the shared Linux x64 copy. The hash check in `verifyPackage` caught the changed file. Linux x64 installed; the other three targets stopped.

## What 0.4.9 does instead

`ensureRuntimeDependencies` now reads the packaged lock before it touches anything. It still uses the release's shared lock for `npm ci`, because that is the verified dependency set the release index points to, but when the install finishes or fails it puts the archive's original lock back. The dependency tree lives in `runtime/node_modules`, which the package manifest deliberately ignores, so the validated archive is exactly the archive that arrived over the network.

The change also adds a regression test with a fake npm that only exits cleanly when it is given the shared release lock. After the install it checks that the packaged lock is byte-for-byte unchanged and that the runtime tree carries its install marker. The runtime manifest also pins `@deepseek-ai/cordis-plugin-timer` 1.3.0 so npm resolves the dependency closure against the bundled Cordis 4.2.0 instead of pulling a timer patch that asks for a newer Cordis.

## What to do

If 0.4.8 installed and runs for you, `hulala update` moves to 0.4.9. If the installer stopped at the integrity message, run the same command again now and it takes the fixed archive; no manual cache cleanup is needed. The 0.4.8 GitHub Release stays in the history, while the downloads gateway and the website now point stable and latest at 0.4.9.

The release still installs dependencies from the npm registry if the machine has no pre-installed node_modules, and it still needs Node.js 24.22.3 or newer, or the installer's own verified Node download. What it no longer does is mistake its own temporary lock swap for a corrupted download.

Install Hulala through [the download page](/download/), or read the previous release post about [pasting screenshots and visible bold text in the editor](/blog/paste-screenshots-and-visible-bold-in-editor/).
