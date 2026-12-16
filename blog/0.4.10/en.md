---
slug: hll-shorter-hulala-command
title: Run Hulala with the shorter hll command
description: Hulala 0.4.10 installs an hll shorthand beside hulala, lowercases the terminal tab name, and updates DeepSeek Harness to 0.3.0-rc.3.
date: 2026-12-16
version: 0.4.10
---

If typing `hulala` at the start of every command feels like too much, Hulala 0.4.10 adds `hll`. It is the same program under a shorter name: `hll`, `hll update`, `hll host status`, `hll ssh dev` and `hll uninstall` pass their arguments to the same launcher as `hulala`.

## What the hll shortcut is

When the standalone installer publishes the `hulala` command into a directory on your `PATH`, it now publishes `hll` beside it. Both names are symlinks to the same real command at `$HULALA_HOME/bin/hulala`. That script chooses the bundled or system Node.js runtime, reads `active.json` from the installation and starts the active release through `launcher.mjs`. The name you typed is not part of that decision, so every subcommand and flag works the same under either spelling.

The npm package exposes both names in `bin` as well. A global install such as `npm install -g hulala` creates both `hulala` and `hll` in the global command directory, and npm or bun remove both when the package is uninstalled. Running `npx hulala@latest` still uses the package name; once installed, the short command is there for the terminal.

You can mix the two freely in one shell. `hulala host start` and `hll` attach to the same Host, and `hll doctor` reads the same installation and state root as `hulala doctor`.

## Why a second command name instead of a shell alias

A line like `alias hll=hulala` in `.zshrc` only exists in interactive shells that read that file. It is absent in scripts, non-interactive `ssh host hll ...` commands and any shell that has not reloaded its profile yet. The installer already publishes `hulala` as a symlink in a directory you already have on `PATH`, following the Python console-script convention, so adding a second symlink uses the same path and does not edit a dotfile.

That also settles what happens when the name is taken. If another program already owns `hll`, the installer leaves that file alone and prints a warning that the shortcut was not installed. It does not replace or shadow a command it does not own. On uninstall, Hulala checks the link target first and removes `hll` only while it still points at this installation's launcher; a file you replaced yourself stays where it is.

`--add-to-path` still writes the same marked profile block as before for machines with no writable directory on `PATH`, and `--no-add-to-path` still opts out. Neither option is needed for the shortcut when a normal PATH directory is used.

## What happens when you install or update

A fresh install with `curl -fsSL https://hulala.ai/install.sh | sh` creates both links, and so does `hulala install` from this release. Starting with 0.4.10, an update rewrites the shared launcher in place, so both links keep pointing at the new active version and `hll update` or `hulala update` work interchangeably afterward.

There is one transition detail for existing installations. If you are on 0.4.9 or earlier and run `hulala update`, the updater that executes is the older program, and it does not know about the new alias. It installs 0.4.10 correctly, but the `hll` link is only created when the new installer code runs. Re-run the install command once after the update, or run `hulala install` from 0.4.10, to publish `hll`. Your configuration, credentials, Sessions and Workspaces are untouched; this only adds the second symlink beside the existing `hulala` command.

## A lowercase name in the tab

The terminal window title also changes its spelling in this release. A local tab that used to read `pi - Hulala:Fix the composer` now reads `pi - hulala:Fix the composer`, and a remote window reads `root@dev:pi - hulala:Fix the composer`. The title now writes the product name in lowercase, the same way the command is spelled. The machine prefix, the Session directory and the Host-provided Session title keep their places, and a name that cannot be written safely is still stripped before the terminal sequence is sent.

## The bundled DeepSeek Harness moves to 0.3.0-rc.3

Hulala 0.4.10 also carries DeepSeek Harness 0.3.0-rc.3, the current stable release, along with Cordis 4.2.1. The bundled directory-scoped MCP bridge (`@colinagent/dsh-mcp` 0.2.1) and the chat bot (`@colinagent/hulala-bot` 0.3.27) were rebuilt against the same DSH release and declare matching peer dependencies, so the profile does not resolve a second older copy of DSH packages beside the Host. Existing Sessions, approvals, plugins and configuration keep working without a migration step.

## What to do

[Install Hulala from the download page](/download/) to get a fresh setup, or update an existing one and then run the installer once more if you want `hll` created right away from an older release. The [previous release note about the installer lock fix](/blog/installer-restores-its-packaged-lockfile/) explains the 0.4.9 repair; 0.4.10 keeps that fix and changes only the command name options, the tab spelling and the bundled runtime version.
