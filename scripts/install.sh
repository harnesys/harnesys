#!/bin/sh
# harnesys installer: installs the harnesys CLI plus the host and web binaries
# from GitHub releases into ${HARNESYS_PREFIX:-$HOME/.local/bin}. No prompts.
#
#   curl -fsSL https://raw.githubusercontent.com/harnesys/harnesys/main/scripts/install.sh | sh
#
# Env:
#   HARNESYS_REPO       GitHub repository      (default: harnesys/harnesys)
#   HARNESYS_PREFIX     install directory      (default: $HOME/.local/bin)
#   HARNESYS_VERSION    release tag without "v" (default: latest release)
#   HARNESYS_LOCAL_DIR  pre-downloaded files; no network is used
#
# Flags:
#   --no-path-hint      do not print the PATH hint
#
# Asset naming (release matrix):
#   <bin>-<os>-<arch>   with os darwin|linux and arch x64|arm64
#   harnesys-assets-<os>-<arch>.tar.gz   bundled assets (presets, skills, add-ons, ripgrep) -> <execDir>/assets
#   client-dist.tar.gz                   built WebUI (dist/) -> <execDir>/web/dist
#   harnesys-SHA256SUMS                  checksums for every server asset
#
# HARNESYS_LOCAL_DIR holds plain-named files: harnesys, harnesys-host,
# harnesys-web, harnesys-assets-<os>-<arch>.tar.gz, client-dist.tar.gz and
# optionally harnesys-SHA256SUMS. Checksums are matched by release asset name.
#
# Prefer the desktop app from Releases for day-to-day use. These binaries are
# for headless/host installs.

set -u

REPO="${HARNESYS_REPO:-harnesys/harnesys}"
PREFIX="${HARNESYS_PREFIX:-$HOME/.local/bin}"
VERSION="${HARNESYS_VERSION:-}"
LOCAL_DIR="${HARNESYS_LOCAL_DIR:-}"
PATH_HINT=1

BINARIES="harnesys harnesys-host harnesys-web"
RELEASES_URL="https://github.com/${REPO}/releases"
SUMS_NAME="harnesys-SHA256SUMS"
SUMS_FILE=""

say() {
  printf 'harnesys: %s\n' "$1"
}

die() {
  printf 'harnesys: %s\n' "$1" >&2
  exit 1
}

usage() {
  cat <<USAGE
usage: install.sh [--no-path-hint]

Env:
  HARNESYS_REPO       GitHub repository      (default: harnesys/harnesys)
  HARNESYS_PREFIX     install directory      (default: \$HOME/.local/bin)
  HARNESYS_VERSION    release tag without "v" (default: latest release)
  HARNESYS_LOCAL_DIR  pre-downloaded files; no network is used
USAGE
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --no-path-hint) PATH_HINT=0 ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      die "unknown argument \"$1\" (supported: --no-path-hint, --help)"
      ;;
  esac
  shift
done

if [ -n "$VERSION" ]; then
  VERSION="${VERSION#v}"
  BASE_URL="https://github.com/${REPO}/releases/download/v${VERSION}"
else
  BASE_URL="https://github.com/${REPO}/releases/latest/download"
fi

case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux) os=linux ;;
  *) die "unsupported OS \"$(uname -s)\" — this installer covers macOS and Linux" ;;
esac

case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) die "unsupported architecture \"$(uname -m)\" — assets exist for x64 and arm64" ;;
esac

ASSET_PAYLOAD="harnesys-assets-${os}-${arch}.tar.gz"
CLIENT_DIST="client-dist.tar.gz"

# curl -f fails on HTTP >= 400 (exit 22); wget fails on server errors (exit 8).
fetch_to() {
  fetch_to_target="$1"
  fetch_to_url="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL -o "$fetch_to_target" "$fetch_to_url"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$fetch_to_target" "$fetch_to_url"
  else
    die "need curl or wget to download binaries"
  fi
}

fetch_optional() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL -o "$1" "$2" 2>/dev/null
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$1" "$2" 2>/dev/null
  else
    return 1
  fi
}

download_failed() {
  cat >&2 <<MESSAGE
harnesys: download failed for $1
  url: $2

If $REPO has no published releases for this version yet, this is the expected 404 —
build the binaries from a checkout instead:
  git clone "https://github.com/$REPO" && cd harnesys
  bun install && bun run build:client && bun run build:host && bun run build:web && bun run build:cli
Or download the desktop app from:
  $RELEASES_URL
MESSAGE
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{ print $1 }'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{ print $1 }'
  else
    die "need sha256sum or shasum to verify downloads"
  fi
}

sums_lookup() {
  awk -v name="$1" '$2 == name || $2 == "*" name { print $1; exit }' "$SUMS_FILE"
}

verify() {
  verify_file="$1"
  verify_name="$2"
  [ -n "$SUMS_FILE" ] || return 0
  verify_expected=$(sums_lookup "$verify_name")
  if [ -z "$verify_expected" ]; then
    die "$SUMS_NAME has no entry for ${verify_name} — refusing a partial release"
  fi
  verify_expected=$(printf '%s' "$verify_expected" | tr 'A-Z' 'a-z')
  case "$verify_expected" in
    *[!0-9a-f]*) die "malformed checksum for ${verify_name} in $SUMS_NAME" ;;
  esac
  if [ "${#verify_expected}" -ne 64 ]; then
    die "malformed checksum for ${verify_name} in $SUMS_NAME"
  fi
  verify_actual=$(sha256_of "$verify_file") || exit 1
  verify_actual=$(printf '%s' "$verify_actual" | tr 'A-Z' 'a-z')
  if [ "$verify_actual" != "$verify_expected" ]; then
    die "checksum mismatch for ${verify_name}: expected ${verify_expected}, got ${verify_actual}"
  fi
  say "verified ${verify_name}"
}

# Staging lives inside the target directory (not /tmp) so the final mv is
# same-filesystem and atomic.
mkdir -p "$PREFIX" || die "cannot create install directory $PREFIX"
tmp_dir=$(mktemp -d "${PREFIX}/.tmp.XXXXXXXX") || die "cannot create a staging directory in $PREFIX"
trap 'rm -rf "$tmp_dir"' EXIT

if [ -n "$LOCAL_DIR" ]; then
  [ -d "$LOCAL_DIR" ] || die "HARNESYS_LOCAL_DIR is not a directory: $LOCAL_DIR"
  if [ -f "${LOCAL_DIR}/${SUMS_NAME}" ]; then
    cp "${LOCAL_DIR}/${SUMS_NAME}" "${tmp_dir}/${SUMS_NAME}" || die "cannot read ${LOCAL_DIR}/${SUMS_NAME}"
    SUMS_FILE="${tmp_dir}/${SUMS_NAME}"
  else
    say "no ${SUMS_NAME} in ${LOCAL_DIR}; skipping checksum verification"
  fi
  for bin in $BINARIES; do
    if [ ! -f "${LOCAL_DIR}/${bin}" ]; then
      die "missing ${bin} in HARNESYS_LOCAL_DIR (${LOCAL_DIR}); expected the release asset ${bin}-${os}-${arch}"
    fi
    cp "${LOCAL_DIR}/${bin}" "${tmp_dir}/${bin}" || die "cannot copy ${LOCAL_DIR}/${bin}"
    say "using local ${bin} from ${LOCAL_DIR}"
  done
  if [ ! -f "${LOCAL_DIR}/${ASSET_PAYLOAD}" ]; then
    die "missing ${ASSET_PAYLOAD} in HARNESYS_LOCAL_DIR (${LOCAL_DIR})"
  fi
  cp "${LOCAL_DIR}/${ASSET_PAYLOAD}" "${tmp_dir}/assets.tar.gz" || die "cannot copy ${LOCAL_DIR}/${ASSET_PAYLOAD}"
  if [ ! -f "${LOCAL_DIR}/${CLIENT_DIST}" ]; then
    die "missing ${CLIENT_DIST} in HARNESYS_LOCAL_DIR (${LOCAL_DIR})"
  fi
  cp "${LOCAL_DIR}/${CLIENT_DIST}" "${tmp_dir}/client-dist.tar.gz" || die "cannot copy ${LOCAL_DIR}/${CLIENT_DIST}"
else
  if fetch_optional "${tmp_dir}/${SUMS_NAME}" "${BASE_URL}/${SUMS_NAME}"; then
    SUMS_FILE="${tmp_dir}/${SUMS_NAME}"
  else
    rm -f "${tmp_dir}/${SUMS_NAME}"
    say "no ${SUMS_NAME} published for this release; skipping checksum verification"
  fi
  for bin in $BINARIES; do
    asset="${bin}-${os}-${arch}"
    say "downloading ${asset} ..."
    if ! fetch_to "${tmp_dir}/${bin}" "${BASE_URL}/${asset}"; then
      download_failed "$asset" "${BASE_URL}/${asset}"
      exit 1
    fi
  done
  say "downloading ${ASSET_PAYLOAD} ..."
  if ! fetch_to "${tmp_dir}/assets.tar.gz" "${BASE_URL}/${ASSET_PAYLOAD}"; then
    download_failed "$ASSET_PAYLOAD" "${BASE_URL}/${ASSET_PAYLOAD}"
    exit 1
  fi
  say "downloading ${CLIENT_DIST} ..."
  if ! fetch_to "${tmp_dir}/client-dist.tar.gz" "${BASE_URL}/${CLIENT_DIST}"; then
    download_failed "$CLIENT_DIST" "${BASE_URL}/${CLIENT_DIST}"
    exit 1
  fi
fi

for bin in $BINARIES; do
  verify "${tmp_dir}/${bin}" "${bin}-${os}-${arch}"
done
verify "${tmp_dir}/assets.tar.gz" "$ASSET_PAYLOAD"
verify "${tmp_dir}/client-dist.tar.gz" "$CLIENT_DIST"

mkdir -p "${tmp_dir}/payload" || die "cannot prepare payload staging in $tmp_dir"
if ! tar -xzf "${tmp_dir}/assets.tar.gz" -C "${tmp_dir}/payload"; then
  die "cannot extract ${ASSET_PAYLOAD} — download corrupted or tar unavailable"
fi
if [ ! -d "${tmp_dir}/payload/assets/add-ons" ]; then
  die "${ASSET_PAYLOAD} is malformed: no assets/add-ons/ inside — bundled add-ons would be missing"
fi

mkdir -p "${tmp_dir}/web" || die "cannot prepare web staging in $tmp_dir"
if ! tar -xzf "${tmp_dir}/client-dist.tar.gz" -C "${tmp_dir}/web"; then
  die "cannot extract ${CLIENT_DIST} — download corrupted or tar unavailable"
fi
if [ ! -f "${tmp_dir}/web/dist/index.html" ]; then
  die "${CLIENT_DIST} is malformed: no dist/index.html inside — the WebUI would be missing"
fi

for bin in $BINARIES; do
  chmod 0755 "${tmp_dir}/${bin}" || die "cannot chmod ${tmp_dir}/${bin}"
  mv -f "${tmp_dir}/${bin}" "${PREFIX}/${bin}" || die "cannot move ${bin} into $PREFIX"
  say "installed ${PREFIX}/${bin}"
done

if [ -d "${PREFIX}/assets" ]; then
  rm -rf "${PREFIX}/assets"
fi
mv "${tmp_dir}/payload/assets" "${PREFIX}/assets" || die "cannot move assets into $PREFIX"
say "installed ${PREFIX}/assets"

if [ -d "${PREFIX}/web" ]; then
  rm -rf "${PREFIX}/web"
fi
mv "${tmp_dir}/web" "${PREFIX}/web" || die "cannot move web UI into $PREFIX"
say "installed ${PREFIX}/web/dist"

if [ -n "$VERSION" ]; then
  data_home="${HARNESYS_HOME:-$HOME/.harnesys}"
  mkdir -p "$data_home" || die "cannot create $data_home"
  version_tmp="${data_home}/.version.$$"
  printf '%s\n' "$VERSION" > "$version_tmp" || die "cannot write $version_tmp"
  mv -f "$version_tmp" "${data_home}/version" || die "cannot write ${data_home}/version"
fi

if ! command -v ssh >/dev/null 2>&1 || ! command -v ssh-keyscan >/dev/null 2>&1; then
  say ""
  say "warning: the OpenSSH client (ssh, ssh-keyscan) is missing."
  say "  SSH hosts stay disabled until it is installed, e.g.:"
  say "  sudo apt-get install -y openssh-client"
fi

if [ "$PATH_HINT" -eq 1 ]; then
  case ":${PATH}:" in
    *":${PREFIX}:"*) ;;
    *)
      say ""
      say "add ${PREFIX} to your PATH, e.g.:"
      say "  export PATH=\"${PREFIX}:\$PATH\"    # put this line in ~/.profile or ~/.zshrc"
      ;;
  esac
fi

say ""
if [ -n "$VERSION" ] && [ -z "$LOCAL_DIR" ]; then
  say "done. harnesys ${VERSION} is installed in ${PREFIX}."
else
  say "done. binaries and bundled assets are in ${PREFIX}."
fi
say "  harnesys --version     # print the CLI version"
say "  harnesys-host          # API host (default :47474)"
say "  harnesys-web           # WebUI + proxy (default :8080, static ${PREFIX}/web/dist)"
say "Desktop builds: ${RELEASES_URL}"
