# Hulala Public Repository Rules

## Read First

- This repository is the single source checkout for Hulala. It owns the Hulala
  Host/Server, the CLI and terminal client, the website, the Runtime composition,
  shared contracts, and the terminal client's plugin contract.
- The private `/Users/colin/note/projects/hulala-dev` repository owns release
  tooling, deployment configuration, signing/updater credentials, internal
  notes/PRDs, and release skills. It must not keep a second copy of this source.
- This repository is licensed GPL-3.0-only. Every source package keeps
  `"private": true` and the GPL license unless the product owner explicitly
  changes it. Do not publish source to a package registry.
- Never copy private notes, credentials, deployment details, or release logic
  into this repository. Never push, publish, deploy, or create a release unless
  the product owner explicitly asks for that external action.
- Preserve unrelated and uncommitted user work. Never use destructive Git
  commands to clean the tree.

## Product Architecture

- The terminal client is the only shipped UI. Desktop and the browser workbench
  were retired; do not reintroduce an Electron app, a web workbench, or a second
  UI surface without an explicit product decision.
- The terminal client is a Cordis plugin host. `apps/cli/src/tui/kernel.ts` owns
  the `Context` and its disposal; every feature is a plugin under
  `apps/cli/src/tui/plugins/`, and user plugins load from
  `<state root>/config/plugins/`. The plugin contract is
  `packages/tui-plugin` and it only ever grows.
- The Host is one Cordis/DeepSeek Harness process per state root. The public
  Runtime composes published DSH packages and the native DSH Agent Loop; the
  Host adds one assembly plugin (`hulalaHost`), the two gap plugins
  (`hulalaFiles`, `hulalaGit`), and the authenticated HTTP/WebSocket carrier.
- DeepSeek Harness is the only Agent Runtime. Do not add Pi/Codex/Claude Agent
  Loops, OpAgent Runtime/Protocol, Go services, or compatibility adapters.
- Transport is DSH-native: `/connect?token=` exchanges the launch token for a
  signed Cookie; `/api` carries Remote calls; `/api/remote.mux` carries streams
  and forwarded events. Do not add a second REST layer or token scheme.
- One Host daemon owns one state root. Terminal windows and any other client
  discover it through `endpoint.json` and attach; closing a client
  detaches instead of stopping the Host. Only an explicit user action starts or
  stops a Host, and there is no login autostart. `bun run start` in a source
  checkout is that explicit dev action: it stops the Host, rebuilds the Host and
  the client bundle from the working tree, and runs that bundle; `bun run
  start:attach` only attaches.
- The terminal client is bundled into the CLI; it must not spawn a private
  second Runtime or a DSH profile.
- A window may attach to a Host on another machine (`/remote`, `hulala remote
  <ssh>`, and its `hulala ssh <ssh>` synonym). The transport is the user's own
  system `ssh`: the remote Host still binds loopback only, the client reaches it
  through one loopback forward, and
  the launch token is read over that ssh session into memory rather than stored
  in `config/`. The remote path must never call `ensureHostDaemon`: one state
  root, one Host, and which machine owns it is the user's explicit choice. Editor,
  terminal and file panes all run on the Host, so a remote window is the same
  code path with a different origin.
- The editor column is a Neovim UI client: the Host starts `nvim --embed` and the
  client draws the grid it is sent. Do not reintroduce a pty editor, marker files
  for mode/tree/conflict, or a second editor configuration path — the generated
  settings, runtime and vendored plugins live in `@hulala/editor-home` and are
  read by the Host that runs Neovim.

## Data And Security Boundary

- `~/.hulala` is the root for Hulala-owned configuration, state, logs, caches,
  runtime bundles, and transfers. `~/.hulala/bin` is the one directory of
  executables Hulala owns, and every entry is a real file, never a symlink: the
  `hulala` command, the published `nvim`, the published `rg` (taken from the
  `@vscode/ripgrep` package the Harness already installs), and macOS-only
  helpers, with their data under `~/.hulala/runtime/`. That directory is never
  added to a user shell's `PATH`; client child processes — the editor column and
  the Host — get it *appended* after the inherited entries, so bundled binaries
  are a fallback and can never shadow the user's own commands. The installer's only
  files outside `~/.hulala` are the `hulala` symlink to `~/.hulala/bin/hulala`
  and its `hll` shorthand symlink in a directory the user already has on `PATH`
  (Python console-script convention), used so installing never edits a shell
  profile; `--add-to-path` is the explicit opt-in for a marked profile block
  when no such directory exists.
  Deleting `~/.hulala` removes everything Hulala installed. Native helper source
  belongs in this repository
  (`apps/cli/native/`), never in the state root; `~/hulala-workspace` is the
  user Workspace
  root; the default Workspace is `~/hulala-workspace/workspace`.
- Code must accept injected HULALA state and Workspace roots for tests. Tests
  must never write to the real home directory.
- Secrets belong in an operating-system credential store or the owning
  Provider's native credential store. DeepSeek Harness may persist credentials
  in `$DSH_HOME/.credentials.yaml` under the injected Hulala config root.
  Credential files must be written atomically with user-only permissions; other
  config files contain only non-secret settings or opaque references.
- Servers bind to loopback, require a process-scoped random token or DSH signed
  Cookie, validate local origins/request sizes, and constrain file operations to
  an explicitly selected Workspace. Renderer code never reads files, spawns
  commands, opens SSH connections, or handles secrets directly.

## Source And Build Rules

- First-party application code is TypeScript/TSX. Do not introduce new
  first-party JavaScript, MJS, shell, Python, Rust, or Go implementation files.
- Use Bun 1.4.2 for installs, scripts, tests, and bundles. Keep `bun.lock`
  committed and deterministic. The Host and CLI execute on Node 24+ because DSH
  0.2.2 boots through Node's internal module loader.
- The Host keeps only the daemon shell and the two gap plugins. Add a DSH row
  only when the client feature that consumes it lands; do not mount unused
  controllers "for later".
- Large and binary resource content uses HTTP streaming. WebSockets carry only
  typed events and state changes.
- The website lives in `apps/website`; keep its Sites/Vinext surface and
  Cloudflare Workers Static Assets deployment working. R2 keeps only the latest
  complete release; use `scripts/release/publishR2.ts` and
  `deploy/cloudflare/README.md`.

## Changelog

- One `CHANGELOG.md` at the root is the only release log. The GitHub Release
  body, the client's startup block and `/changelog` all read it, so the release
  page cannot be hand-written and cannot disagree with the repository.
- New entries go under `## [Unreleased]` in `### Added`, `### Changed`,
  `### Fixed` or `### Removed`, written in English. Read the whole section
  before appending; never create a duplicate group.
- A released section is immutable. Correct a mistake in a new release, not in
  the section a shipped release already published.
- Bump the version and run `bun run changelog:cut` in the same change: it turns
  `[Unreleased]` into `## [<version>] - <date>` and leaves an empty
  `[Unreleased]` behind. `bun run check:changelog` (part of `bun run check`)
  fails when the version in `package.json` has no section.
- The release bundle inlines the file at build time; never copy changelog text
  into the client, the workflow or the website by hand.

## Release Blog

- `blog/<version>/` holds the release post in both languages, `en.md` and
  `zh-CN.md`; the website renders them at `/blog/<slug>/` and
  `/zh-CN/blog/<slug>/` and lists them in both index pages. The frontmatter and
  the allowed Markdown subset are documented in `blog/README.md`.
- A post explains what the release is worth to the person using it, why it is
  built this way and what it is for. It states that in the reader's situation and
  is specific: the command, the version, the exact behaviour. It is not the
  changelog in longer sentences, it makes no claim the release cannot
  demonstrate, and its Chinese is written in Chinese, not translated from the
  English.
- `bun run check:blog` (part of `bun run check`) validates every post's structure
  and bilingual parity; `bun run check:blog --version <version>` is the release
  gate and the tag's CI step. Never hand-edit generated HTML, and never add a
  second home for post content.

## Out Of Current Scope

Do not add Loop Cloud, accounts, organizations, multi-tenancy, hosted Agent
provisioning, billing, Marketplace, Cloud Sync, hosted relay, shared messaging
gateways, managed model keys, or proprietary Packs. Do not restore the retired
browser workbench, local-host/workbench apps, an Electron Desktop, an older
profile layout, or Pi/Codex/Claude Agent Loops.

## Validation

Run the relevant narrow checks during development and the full check before
handoff. `check:patches` runs first on purpose: a `patchedDependencies` entry
whose version key stops matching is ignored in silence, so every dependency bump
must prove the patch is still applied.

```sh
bun run typecheck
bun run test
bun run build
```

Do not publish or deploy as part of validation.

## Backups

Before large structural changes, create a timestamped backup outside this
repository under `/Users/colin/note/projects/refs/`. Existing backups:
`hulala-backup-20261101-121356/` contains the pre-unified-Host workbench and
private tree; newer cleanup backups live in sibling timestamped directories.
Never back up into the repository or the home directory.
