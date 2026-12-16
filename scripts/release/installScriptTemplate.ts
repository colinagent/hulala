/**
 * Render the `install.sh` that ships beside a Hulala release.
 *
 * The archive carries the client, the embedded Host, and the bundled editor
 * binaries (`bin/nvim`, plus `bin/ime` on macOS), but no JavaScript runtime. A
 * machine without Node.js 24.22.3+ gets a SHA-256 verified standalone archive inside
 * `<state root>/runtime/node` — never a package manager, so nothing outside the
 * state root changes — and the launcher reads that pointer, so nothing is added
 * to a shell profile. Before any download the installer compares the installed
 * version with this release and does nothing when it is already current. The
 * script then downloads and verifies the release archive for the detected
 * platform, unpacks it, copies those binaries into
 * `<state root>/bin` as real files, and hands the extracted package to its own
 * `bin/hulala install`. That installer owns the versioned layout
 * (`versions/<id>`, `active.json`, `installation.json`) and the `<bin>/hulala`
 * launcher (with its `hll` shorthand), so `hulala update` can replace exactly this installation later. The
 * install path never creates a symlink, and nothing the editor needs is read out
 * of the version directory once it has been published.
 *
 * Rendered by `scripts/release/installScript.ts`; kept as a pure function so the
 * generated shell can be checked without building four archives.
 *
 * @module hulala/release/install-script-template
 */

/**
 * The `nodejs.org/dist/<line>` release line the installer downloads when the
 * machine has no usable Node.js. It is the line Hulala builds and tests against,
 * not "whatever is newest": `latest` follows Node.js Current, which is an odd
 * major that is not an LTS. Bump it deliberately, together with the release CI
 * `node-version` and the `engines` floor taken from `@deepseek-ai/dsh`.
 */
export const DEFAULT_NODE_LINE = 'latest-v24.x'

/** Values baked into one release's installer. */
export interface InstallScriptOptions {
  /** Stable release version, e.g. `0.1.8`. */
  readonly version: string
  /**
   * `case` arms mapping `<os>-<arch>` to the archive name, its SHA-256 and the
   * per-target runtime pack (`archive`, `archive_sha`, `runtime_pack_url`,
   * `runtime_pack_sha`).
   */
  readonly cases: string
  /** URL and digest of the release's npm lock, shared by every target. */
  readonly lock: string
  readonly lockSha256: string
  /** Base URL of the primary download (the R2 gateway). */
  readonly downloadBase: string
  /** Base URL of the GitHub release used as the fallback. */
  readonly githubBase: string
  /** `nodejs.org/dist` release line, defaulting to {@link DEFAULT_NODE_LINE}. */
  readonly nodeLine?: string
}

/**
 * Render the installer for one release.
 * @param options - version, platform cases and download bases.
 * @returns the complete POSIX shell installer.
 */
export function renderInstallScript(options: InstallScriptOptions): string {
  const { version, cases, downloadBase, githubBase, lock, lockSha256, nodeLine = DEFAULT_NODE_LINE } = options
  return `#!/bin/sh
# Install the Hulala terminal client and its embedded Host.
#
#   curl -fsSL https://hulala.ai/install.sh | sh
#
# The download is verified against a pinned SHA-256 before anything is
# unpacked. The client runs on Node; the archive already contains the Host.
set -eu
version='${version}'
runtime_lock_url='${lock}'
runtime_lock_sha='${lockSha256}'
sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d ' ' -f 1
  else shasum -a 256 "$1" | cut -d ' ' -f 1; fi
}
transfer() {
  if command -v curl >/dev/null 2>&1; then
    protocol='=https'
    case "$url" in http://127.0.0.1:*|http://\\[::1\\]:*) protocol='=https,http' ;; esac
    # A progress bar only when a person is watching; a redirected stderr stays
    # quiet and keeps the log readable.
    curl_quiet='--silent'
    if [ -t 2 ]; then curl_quiet='--progress-bar'; fi
    curl $curl_quiet --show-error --fail --location --connect-timeout 15 --max-time 900 --speed-limit 32768 --speed-time 20 --proto "$protocol" --proto-redir "$protocol" --continue-at - --output "$destination" "$url"
  elif command -v wget >/dev/null 2>&1; then
    wget --quiet --continue --timeout=20 --tries=1 -O "$destination" "$url"
  else
    echo 'curl or wget is required to install Hulala.' >&2
    exit 1
  fi
}
download() {
  destination=$1 expected=$2 primary=$3 fallback=$4
  round=1
  while [ "$round" -le 3 ]; do
    for url in "$primary" "$fallback"; do
      [ -n "$url" ] || continue
      source_name='official source'
      [ "$url" != "$fallback" ] || source_name='GitHub mirror'
      echo "Downloading from $source_name (attempt $round)..." >&2
      result=0
      transfer || result=$?
      if [ "$result" -eq 33 ] || [ "$result" -eq 36 ]; then
        # This source cannot resume; retry it once from zero.
        rm -f "$destination"
        result=0
        transfer || result=$?
      fi
      if [ "$result" -eq 0 ]; then
        if [ "$(sha256 "$destination")" = "$expected" ]; then return 0; fi
        echo 'SHA-256 mismatch; discarding download.' >&2
        rm -f "$destination"
      fi
      echo 'Download interrupted or unavailable; trying the next source.' >&2
    done
    round=$((round + 1))
  done
  echo 'Download failed. Hulala has not been installed. Please retry the installation command.' >&2
  return 1
}
check_writable() {
  if ! mkdir -p "$1" 2>/dev/null; then
    echo "Cannot create directory: $1" >&2
    echo 'The current account cannot write here. Check directory ownership with your administrator; do not run this installer with sudo.' >&2
    exit 1
  fi
  probe=$(mktemp -d "$1/.hulala-write-check.XXXXXX") || { echo "Directory is not writable: $1. Installation stopped before downloading." >&2; exit 1; }
  rmdir "$probe"
}
# Node is the only thing Hulala needs from the machine. The archive carries the
# Host but no JavaScript runtime, so a machine without a usable Node gets one
# here: a verified standalone archive inside the state root, never a package
# manager and never a system-wide install. Nothing is added to a shell profile
# either way.
node_requirement='Hulala needs Node.js 24.22.3+.'
# A machine behind a desktop proxy (Clash, Surge, V2Ray) usually has no proxy
# environment variables: curl and npm read the environment, not the operating
# system's proxy settings. Detect the system proxy once and export it for every
# download this installer makes. An environment proxy always wins, and a PAC file
# is reported instead of guessed at.
detect_system_proxy() {
  if [ -n "\${HTTPS_PROXY:-}\${https_proxy:-}\${ALL_PROXY:-}\${all_proxy:-}" ]; then return 0; fi
  node_proxy_host=''
  node_proxy_port=''
  case "$(uname -s)" in
    Darwin)
      node_scutil=$(scutil --proxy 2>/dev/null) || return 0
      if printf '%s\\n' "$node_scutil" | grep -q 'ProxyAutoConfigEnable : 1'; then
        echo 'A proxy auto-configuration (PAC) file is set; this installer reads the shell environment only. Export HTTPS_PROXY if the download fails.' >&2
        return 0
      fi
      if [ "$(printf '%s\\n' "$node_scutil" | awk '/HTTPSEnable :/ { print $3; exit }')" = '1' ]; then
        node_proxy_host=$(printf '%s\\n' "$node_scutil" | awk '/HTTPSProxy :/ { print $3; exit }')
        node_proxy_port=$(printf '%s\\n' "$node_scutil" | awk '/HTTPSPort :/ { print $3; exit }')
      elif [ "$(printf '%s\\n' "$node_scutil" | awk '/HTTPEnable :/ { print $3; exit }')" = '1' ]; then
        node_proxy_host=$(printf '%s\\n' "$node_scutil" | awk '/HTTPProxy :/ { print $3; exit }')
        node_proxy_port=$(printf '%s\\n' "$node_scutil" | awk '/HTTPPort :/ { print $3; exit }')
      fi
      ;;
    Linux)
      if command -v gsettings >/dev/null 2>&1 && [ "$(gsettings get org.gnome.system.proxy mode 2>/dev/null)" = "'manual'" ]; then
        node_proxy_host=$(gsettings get org.gnome.system.proxy.https host 2>/dev/null | tr -d "'")
        node_proxy_port=$(gsettings get org.gnome.system.proxy.https port 2>/dev/null)
        if [ -z "$node_proxy_host" ]; then
          node_proxy_host=$(gsettings get org.gnome.system.proxy.http host 2>/dev/null | tr -d "'")
          node_proxy_port=$(gsettings get org.gnome.system.proxy.http port 2>/dev/null)
        fi
      fi
      ;;
  esac
  case "$node_proxy_host" in ''|*[!0-9A-Za-z._-]*) return 0 ;; esac
  case "$node_proxy_port" in ''|*[!0-9]*) return 0 ;; esac
  node_proxy="http://$node_proxy_host:$node_proxy_port"
  http_proxy=$node_proxy https_proxy=$node_proxy HTTP_PROXY=$node_proxy HTTPS_PROXY=$node_proxy
  npm_config_proxy=$node_proxy npm_config_https_proxy=$node_proxy
  export http_proxy https_proxy HTTP_PROXY HTTPS_PROXY npm_config_proxy npm_config_https_proxy
  echo "Using the system proxy $node_proxy" >&2
}
# Where the standalone Node archive may come from. nodejs.org first; the Chinese
# mirrors are the same bytes behind the same checksums, which is what makes them
# safe to accept as a transport fallback. HULALA_NODE_BASE overrides the list.
node_bases() {
  if [ -n "\${HULALA_NODE_BASE:-}" ]; then printf '%s\\n' "$HULALA_NODE_BASE"; fi
  printf '%s\\n' 'https://nodejs.org/dist' 'https://npmmirror.com/mirrors/node' 'https://mirrors.tuna.tsinghua.edu.cn/nodejs-release' 'https://mirrors.cloud.tencent.com/nodejs-release'
}
# The floor is DeepSeek Harness's own engines field (@deepseek-ai/dsh), because
# the Host boots it in process; do not lower it below what DSH declares.
node_version_is_new_enough() {
  node_seen=\${1#v}
  node_major=\${node_seen%%.*}
  node_rest=\${node_seen#*.}
  node_minor=\${node_rest%%.*}
  node_rest=\${node_rest#*.}
  node_patch=\${node_rest%%.*}
  node_minor=\${node_minor%%[!0-9]*}
  [ -n "$node_minor" ] || node_minor=0
  node_patch=\${node_patch%%[!0-9]*}
  [ -n "$node_patch" ] || node_patch=0
  case "$node_major$node_minor$node_patch" in ''|*[!0-9]*) return 1 ;; esac
  # DeepSeek Harness engines.node: ^24.22.3 || >=26.13.1.
  if [ "$node_major" -eq 24 ]; then
    if [ "$node_minor" -gt 22 ]; then return 0; fi
    if [ "$node_minor" -eq 22 ] && [ "$node_patch" -ge 3 ]; then return 0; fi
    return 1
  fi
  if [ "$node_major" -eq 25 ]; then return 1; fi
  if [ "$node_major" -eq 26 ]; then
    if [ "$node_minor" -gt 13 ]; then return 0; fi
    if [ "$node_minor" -eq 13 ] && [ "$node_patch" -ge 1 ]; then return 0; fi
    return 1
  fi
  if [ "$node_major" -ge 27 ]; then return 0; fi
  return 1
}
node_is_usable() {
  node_seen=$("$1" --version 2>/dev/null) || return 1
  case "$node_seen" in v[0-9]*) ;; *) return 1 ;; esac
  node_version_is_new_enough "$node_seen"
}
# The Node this installer put in the state root, if any. Its bin/node is a real
# script (never a symlink) that follows the version the CURRENT pointer names.
node_bin_root() {
  [ -f "$node_root/CURRENT" ] || return 0
  node_name=$(cat "$node_root/CURRENT" 2>/dev/null) || return 0
  case "$node_name" in ''|.*|*[!0-9A-Za-z._-]*) return 0 ;; esac
  [ -x "$node_root/bin/node" ] || return 0
  printf '%s/bin' "$node_root"
}
use_node_bin() {
  PATH=$1:$PATH
  export PATH
}
# The installer runs inside a piped shell (curl ... | sh), so prompts go to the
# terminal itself and never to stdin, which holds this script.
#
# One method only: a verified archive unpacked inside Hulala's state root. A
# package manager would install a machine-wide Node this product would then have
# to keep working, and would make hulala uninstall either lie or delete the
# user's own runtime. A machine that already has a usable Node never reaches
# here.
install_node_interactive() {
  if [ "$assume_yes" = '1' ]; then
    echo 'Installing the Hulala Node.js runtime (consent given with --yes)...' >&2
    install_node_standalone || return 1
    hash -r 2>/dev/null || true
    if node_is_usable node; then return 0; fi
    node_installed=$(node_bin_root)
    [ -n "$node_installed" ] || return 1
    use_node_bin "$node_installed"
    return 0
  fi
  if ! ( : <>/dev/tty ) 2>/dev/null; then
    # Piped or container installs: never guess, and never touch a machine
    # silently. The caller prints the requirement and how to satisfy it.
    return 1
  fi
  exec 3<>/dev/tty
  printf '%s Download it for Hulala (~50 MB)? [Y/n] ' "$node_requirement" >&3
  node_answer=''
  # Enter accepts the default; a closed terminal is not consent to install.
  if ! IFS= read -r node_answer <&3; then node_answer='n'; fi
  exec 3>&-
  case "$node_answer" in n|N|no|NO) return 1 ;; esac
  echo 'Installing the Hulala Node.js runtime...' >&2
  install_node_standalone || return 1
  hash -r 2>/dev/null || true
  if node_is_usable node; then return 0; fi
  node_installed=$(node_bin_root)
  [ -n "$node_installed" ] || return 1
  use_node_bin "$node_installed"
}
# One download and no administrator: nodejs.org publishes the archive and its
# SHA-256 in the same directory, so the digest is checked before anything is
# unpacked.
fetch() {
  node_url=$1 node_target=$2
  if command -v curl >/dev/null 2>&1; then
    node_protocol='=https'
    case "$node_url" in http://127.0.0.1:*|http://\[::1\]:*) node_protocol='=https,http' ;; esac
    node_quiet='--silent'
    if [ -t 2 ]; then node_quiet='--progress-bar'; fi
    curl $node_quiet --show-error --fail --location --connect-timeout 15 --max-time 600 --proto "$node_protocol" --proto-redir "$node_protocol" --output "$node_target" "$node_url"
  elif command -v wget >/dev/null 2>&1; then
    wget --quiet --timeout=30 --tries=2 -O "$node_target" "$node_url"
  else
    echo 'curl or wget is required to download Node.js.' >&2
    return 1
  fi
}
install_node_standalone() {
  case "$(uname -s)" in
    Darwin) node_platform='darwin' ;;
    Linux) node_platform='linux' ;;
    *) echo 'Node.js cannot be installed automatically on this operating system; install Node, then run this command again.' >&2; return 1 ;;
  esac
  case "$(uname -m)" in
    arm64|aarch64) node_arch='arm64' ;;
    x86_64|amd64) node_arch='x64' ;;
    *) echo 'Node.js cannot be installed automatically on this CPU architecture; install Node, then run this command again.' >&2; return 1 ;;
  esac
  node_line=\${HULALA_NODE_LINE:-${nodeLine}}
  node_work=$(mktemp -d "\${TMPDIR:-/tmp}/hulala-node.XXXXXX") || return 1
  # The checksum file decides what a valid archive is, so it is taken from
  # nodejs.org when reachable; a mirror's own copy is a corruption check only and
  # says so.
  node_sums=''
  for node_mirror in $(node_bases); do
    if fetch "$node_mirror/$node_line/SHASUMS256.txt" "$node_work/SHASUMS256.txt"; then node_sums=$node_mirror; break; fi
  done
  if [ -z "$node_sums" ]; then
    echo "Could not read Node.js $node_line checksums from nodejs.org or a mirror." >&2
    rm -rf "$node_work"
    return 1
  fi
  if [ "$node_sums" != 'https://nodejs.org/dist' ]; then
    if [ -n "\${HULALA_NODE_BASE:-}" ] && [ "$node_sums" = "$HULALA_NODE_BASE" ]; then
      echo "Using the configured Node.js source $node_sums and its checksum file." >&2
    else
      echo "nodejs.org was unreachable; using the $node_sums mirror and its checksum file." >&2
    fi
  fi
  node_suffix="-$node_platform-$node_arch.tar.gz"
  node_file=$(awk -v suffix="$node_suffix" 'index($2, "node-v") == 1 && length($2) >= length(suffix) && substr($2, length($2) - length(suffix) + 1) == suffix { print $2; exit }' "$node_work/SHASUMS256.txt")
  if [ -z "$node_file" ]; then
    echo "No Node.js build is published for $node_platform-$node_arch." >&2
    rm -rf "$node_work"
    return 1
  fi
  node_name=\${node_file%.tar.gz}
  node_expected=$(awk -v file="$node_file" '$2 == file { print $1; exit }' "$node_work/SHASUMS256.txt")
  if [ -z "$node_expected" ]; then
    echo "The Node.js checksum file lists no digest for $node_file." >&2
    rm -rf "$node_work"
    return 1
  fi
  node_downloaded=''
  node_version=\${node_name#node-v}
  node_version=\${node_version%%-*}
  for node_mirror in $(node_bases); do
    echo "Downloading Node.js $node_version for Hulala..." >&2
    if fetch "$node_mirror/$node_line/$node_file" "$node_work/$node_file" && [ "$(sha256 "$node_work/$node_file")" = "$node_expected" ]; then
      node_downloaded=$node_mirror
      break
    fi
    rm -f "$node_work/$node_file"
    echo 'Download interrupted or the archive did not match its SHA-256; trying the next source.' >&2
  done
  if [ -z "$node_downloaded" ]; then
    echo 'The Node.js download did not match its published SHA-256; discarding it.' >&2
    rm -rf "$node_work"
    return 1
  fi
  mkdir -p "$node_root" || { rm -rf "$node_work"; return 1; }
  rm -rf "$node_root/$node_name"
  if ! tar -xzf "$node_work/$node_file" -C "$node_root"; then rm -rf "$node_work"; return 1; fi
  # The archive also carries corepack, headers and man pages. Keep the npm that
  # hulala install needs for npm ci (the release publishes a lock, not a
  # dependency tree), drop the rest, and replace the npm symlink with our own
  # script so nothing under the state root is a symlink.
  rm -rf "$node_root/$node_name/include" "$node_root/$node_name/share" "$node_root/$node_name/lib/node_modules/corepack" "$node_root/$node_name/CHANGELOG.md" "$node_root/$node_name/README.md"
  rm -f "$node_root/$node_name/bin/npm" "$node_root/$node_name/bin/npx" "$node_root/$node_name/bin/corepack"
  printf '%s\\n' "$node_name" > "$node_root/CURRENT.tmp" && mv -f "$node_root/CURRENT.tmp" "$node_root/CURRENT"
  # One runtime is enough: an older build this installer unpacked is dead weight.
  for node_entry in "$node_root"/*; do
    [ -d "$node_entry" ] || continue
    [ "$node_entry" = "$node_root/$node_name" ] || rm -rf "$node_entry"
  done
  # One stable entry point for everything that needs this runtime: the rest of
  # this installer, the installed hulala command, and any host child process.
  # It follows CURRENT instead of naming a version directory, so the pointer can
  # move without rewriting it, and it is a real script, never a symlink.
  mkdir -p "$node_root/bin" || { rm -rf "$node_work"; return 1; }
  cat > "$node_root/bin/node.tmp" <<'HULALA_NODE'
#!/bin/sh
# hulala-node: run the Node.js build CURRENT names.
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd) || exit 1
name=$(cat "$root/CURRENT" 2>/dev/null) || exit 1
case "$name" in ''|.*|*[!0-9A-Za-z._-]*) exit 1 ;; esac
exec "$root/$name/bin/node" "$@"
HULALA_NODE
  chmod 755 "$node_root/bin/node.tmp" && mv -f "$node_root/bin/node.tmp" "$node_root/bin/node" || { rm -rf "$node_work"; return 1; }
  cat > "$node_root/bin/npm.tmp" <<'HULALA_NPM'
#!/bin/sh
# hulala-npm: run npm with the Node.js build CURRENT names.
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd) || exit 1
name=$(cat "$root/CURRENT" 2>/dev/null) || exit 1
case "$name" in ''|.*|*[!0-9A-Za-z._-]*) exit 1 ;; esac
exec "$root/$name/bin/node" "$root/$name/lib/node_modules/npm/bin/npm-cli.js" "$@"
HULALA_NPM
  chmod 755 "$node_root/bin/npm.tmp" && mv -f "$node_root/bin/npm.tmp" "$node_root/bin/npm" || { rm -rf "$node_work"; return 1; }
  rm -rf "$node_work"
  # This runtime belongs to Hulala. Saying so here is what keeps "Hulala
  # installed Node" from reading as "this machine now has Node to share", which
  # it does not: nothing outside Hulala is pointed at it.
  echo "Node.js $node_version installed for Hulala (its own runtime; other tools need their own)." >&2
}
check_node() {
  if node_is_usable node; then return 0; fi
  installed=$(node_bin_root)
  if [ -n "$installed" ]; then use_node_bin "$installed"; return 0; fi
  if install_node_interactive; then return 0; fi
  echo 'Hulala runs on Node.js 24.22.3 or newer (or 26.13.1+). Install Node (for example with Homebrew: brew install node, or from https://nodejs.org), then run this command again.' >&2
  exit 1
}
preflight() {
  echo 'Checking platform and installation directory permissions...' >&2
  state_root=\${HULALA_HOME:-"$HOME/.hulala"}
  # Node.js lives inside Hulala's own state root: it is the runtime Hulala uses,
  # not a system Node this installer is entitled to add to a shell profile, and
  # hulala uninstall removes exactly what it installed here.
  node_root=\${HULALA_NODE_HOME:-"$state_root/runtime/node"}
  install_root=\${HULALA_INSTALL_ROOT:-"$state_root/runtime/client"}
  command_bin=\${HULALA_BIN:-}
  # Explicit non-interactive consent, for a client that drives this installer
  # over SSH: it answers the Node question once, in its own UI, before running
  # this script. Nothing else becomes automatic — a closed terminal is still not
  # consent, and more questions would still be asked.
  assume_yes=\${HULALA_ASSUME_YES:-0}
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --root|--bin)
        key=$1; shift
        [ "$#" -gt 0 ] || { echo "Missing value for $key" >&2; exit 1; }
        if [ "$key" = --root ]; then install_root=$1; else command_bin=$1; fi ;;
      --yes) assume_yes=1 ;;
      --no) assume_yes=0 ;;
    esac
    shift
  done
  # Fail on an unsupported machine before the 50 MB Node download, not after it.
  os=$(uname -s)
  arch=$(uname -m)
  case "$os" in Darwin) os=darwin ;; Linux) os=linux ;; *) echo 'Unsupported operating system. Hulala installs on macOS and Linux.' >&2; exit 1 ;; esac
  case "$arch" in arm64|aarch64) arch=arm64 ;; x86_64|amd64) arch=x64 ;; *) echo 'Unsupported CPU architecture.' >&2; exit 1 ;; esac
  if [ "$os" = linux ] && { [ -f /etc/alpine-release ] || ldd --version 2>&1 | grep -qi musl; }; then
    echo 'This release targets glibc Linux; musl has not been validated.' >&2
    exit 1
  fi
  check_writable "$state_root"
  check_writable "$install_root"
  if [ -n "$command_bin" ]; then check_writable "$command_bin"; fi
  detect_system_proxy
}
# version is the release this script was rendered for, and latest/ always
# serves the newest one, so an equal installed version means there is nothing to
# download. The comparison is numeric and ignores a prerelease suffix.
version_is_older() {
  version_left=$(printf '%s' "$1" | sed 's/-.*//')
  version_right=$(printf '%s' "$2" | sed 's/-.*//')
  version_left_rest=\${version_left#*.}
  version_right_rest=\${version_right#*.}
  version_left_major=\${version_left%%.*}
  version_left_minor=\${version_left_rest%%.*}
  version_left_patch=\${version_left_rest#*.}
  version_right_major=\${version_right%%.*}
  version_right_minor=\${version_right_rest%%.*}
  version_right_patch=\${version_right_rest#*.}
  if [ "$version_left_rest" = "$version_left" ]; then version_left_minor=0; version_left_patch=0; fi
  if [ "$version_right_rest" = "$version_right" ]; then version_right_minor=0; version_right_patch=0; fi
  for version_part in "$version_left_major" "$version_left_minor" "$version_left_patch" "$version_right_major" "$version_right_minor" "$version_right_patch"; do
    case "$version_part" in ''|*[!0-9]*) return 1 ;; esac
  done
  if [ "$version_left_major" -ne "$version_right_major" ]; then
    if [ "$version_left_major" -lt "$version_right_major" ]; then return 0; fi
    return 1
  fi
  if [ "$version_left_minor" -ne "$version_right_minor" ]; then
    if [ "$version_left_minor" -lt "$version_right_minor" ]; then return 0; fi
    return 1
  fi
  if [ "$version_left_patch" -lt "$version_right_patch" ]; then return 0; fi
  return 1
}
# Neither file needs a JSON parser: hulala install writes one field per line,
# and the first "version" in active.json is always the active record.
installed_version() {
  [ -f "$install_root/active.json" ] || return 1
  awk -F'"' '/"version"/ { for (i = 1; i < NF; i++) if ($i == "version") { print $(i + 2); exit } }' "$install_root/active.json"
}
installed_command() {
  [ -f "$install_root/installation.json" ] || return 0
  awk -F'"' '/"command"/ { for (i = 1; i < NF; i++) if ($i == "command") { print $(i + 2); exit } }' "$install_root/installation.json"
}
# The installer is a child process, so it cannot change the shell that ran it.
# Starting the installed command by its absolute path is what makes the first
# run work without a PATH refresh; pi's installer offers exactly this.
start_now() {
  start_command=$1
  [ -n "$start_command" ] || return 0
  [ -x "$start_command" ] || return 0
  [ "\${HULALA_NO_START:-0}" = '1' ] && return 0
  ( : <>/dev/tty ) 2>/dev/null || return 0
  exec 3<>/dev/tty
  printf 'Start Hulala now? [Y/n] ' >&3
  start_answer=''
  # Enter accepts the default; a closed terminal is not consent to start.
  if ! IFS= read -r start_answer <&3; then start_answer='n'; fi
  exec 3>&-
  case "$start_answer" in n|N|no|NO) return 0 ;; esac
  exec "$start_command" </dev/tty
}
# Re-running the installer is the normal way people upgrade, so it must not
# download, unpack and re-verify a release that is already on disk.
check_installed() {
  installed_version_seen=$(installed_version) || installed_version_seen=''
  [ -n "$installed_version_seen" ] || return 0
  if [ "$installed_version_seen" = "$version" ]; then
    installed_command_seen=$(installed_command) || installed_command_seen=''
    if [ -z "$installed_command_seen" ] || [ ! -x "$installed_command_seen" ]; then
      # The version record survived but its command did not; reinstall instead of
      # claiming a working installation.
      echo "Hulala $version is installed but its command is missing; repairing it." >&2
      return 0
    fi
    installed_display=$installed_command_seen
    case "$installed_command_seen" in "$HOME"/*) installed_display="~\${installed_command_seen#$HOME}" ;; esac
    echo "Hulala $version is already installed: $installed_display"
    echo 'Run hulala update to check for a newer release.' >&2
    start_now "$installed_command_seen"
    # Reached only when the user declined or there is no terminal.
    echo "Start it with:  $installed_display"
    exit 0
  fi
  if version_is_older "$installed_version_seen" "$version"; then
    echo "Updating Hulala $installed_version_seen to $version..." >&2
    return 0
  fi
  if version_is_older "$version" "$installed_version_seen"; then
    echo "Hulala $installed_version_seen is already installed, and it is newer than this installer ($version)." >&2
    echo 'Nothing was changed. Use the installed command for newer releases.' >&2
    exit 0
  fi
  # The record exists but cannot be compared; installing over it is safer than
  # treating a broken record as current.
  echo 'The installed release record is unreadable; reinstalling Hulala.' >&2
  return 0
}
# Publish the archive's bundled binaries as real files in the state root, so
# every part of Hulala finds the same nvim and helpers and nothing there is a
# symlink.
install_binaries() {
  package=$1
  bin_root="$state_root/bin"
  mkdir -p "$bin_root"
  for binary in "$package"/bin/*; do
    [ -f "$binary" ] || continue
    name=$(basename "$binary")
    if [ "$name" = hulala ]; then continue; fi
    cp -f "$binary" "$bin_root/$name"
    chmod 755 "$bin_root/$name"
  done
}
# EPUB reading in the editor shells out to unzip; the client itself does not
# need it. Installing packages from a piped script is the risky part, so every
# step here is best effort, the caller ignores the result, and a machine without
# sudo or without network just gets the command to run by hand.
ensure_unzip() {
  if command -v unzip >/dev/null 2>&1; then return 0; fi
  echo 'unzip is missing; EPUB reading in the editor needs it. Trying to install it...' >&2
  runner=''
  if [ "$(id -u)" -ne 0 ]; then
    if command -v sudo >/dev/null 2>&1; then runner='sudo'; else
      echo 'Install unzip yourself to read EPUB files (for example: sudo apt-get install unzip).' >&2
      return 1
    fi
  fi
  if command -v apt-get >/dev/null 2>&1; then
    $runner apt-get update >/dev/null 2>&1 || true
    $runner apt-get install -y unzip && return 0
  elif command -v dnf >/dev/null 2>&1; then $runner dnf install -y unzip && return 0
  elif command -v yum >/dev/null 2>&1; then $runner yum install -y unzip && return 0
  elif command -v pacman >/dev/null 2>&1; then $runner pacman -S --noconfirm unzip && return 0
  elif command -v zypper >/dev/null 2>&1; then $runner zypper --non-interactive install unzip && return 0
  elif command -v apk >/dev/null 2>&1; then $runner apk add --no-cache unzip && return 0
  elif command -v brew >/dev/null 2>&1; then brew install unzip && return 0
  fi
  echo 'Could not install unzip automatically. Install it to read EPUB files.' >&2
  return 1
}
# Hand the extracted package to the install command it ships. That command
# writes the immutable version directory, the receipt and the real launcher
# script, so the update command replaces exactly this installation instead of a
# private directory layout the updater does not know.
# The archive carries the code, not its dependency tree: the install command
# fetches the tree from the release's npm lock, or from the runtime pack when npm
# or the registry is unreachable.
release_command() {
  package=$1
  runtime_auth="--runtime-lock-url $runtime_lock_url --runtime-lock-sha256 $runtime_lock_sha"
  if [ -n "\${runtime_pack_url:-}" ]; then runtime_auth="$runtime_auth --runtime-pack-url $runtime_pack_url --runtime-pack-sha256 $runtime_pack_sha"; fi
  if [ -n "$command_bin" ]; then
    "$package/bin/hulala" install --from "$package" --root "$install_root" --bin "$command_bin" --version "$version" $runtime_auth
  else
    "$package/bin/hulala" install --from "$package" --root "$install_root" --version "$version" $runtime_auth
  fi
}
main() {
  preflight "$@"
  # An installation that is already current only needs to be started, not
  # downloaded again; Node is only needed when something will be installed.
  check_installed
  check_node
  case "$os-$arch" in
${cases}
  *) echo "Unsupported platform: $os-$arch" >&2; exit 1 ;;
  esac
  work=$(mktemp -d "\${TMPDIR:-/tmp}/hulala-install.XXXXXX")
  trap 'rm -rf "$work"' EXIT INT TERM
  download "$work/$archive" "$archive_sha" '${downloadBase}/'"$archive" '${githubBase}/'"$archive"
  echo 'Unpacking...' >&2
  package="$work/package"
  mkdir -p "$package"
  tar -xzf "$work/$archive" -C "$package" --strip-components=1
  release_command "$package"
  install_binaries "$package"
  ensure_unzip || true
}
main "$@"
`
}
