#!/usr/bin/env bash
#
# get.sh — AVIkeep on this machine, in one command. For Linux and macOS:
#
#   curl -fsSL https://raw.githubusercontent.com/Weis71/avikeep/main/get.sh | bash
#
# (Windows: get.ps1.) It
#   1. looks for Docker, and offers to install it if it is missing;
#   2. downloads this version of AVIkeep and compares its checksum;
#   3. unpacks it into ~/avikeep and runs scripts/install.sh there, which asks
#      who will use it, makes the secrets, builds and starts it.
# It asks before it installs anything outside that folder. The same command
# later starts AVIkeep again, or updates it (after a backup) when there is a
# newer version.
#
# Options, after "bash -s --" when piped:
#   --dir PATH          where to put it (default: ~/avikeep)
#   --install-docker    install Docker without asking, if it is missing (Linux)
#   --no-backup         update without making a backup first
#   -h, --help          this text
# Every other option goes on to scripts/install.sh. Without any question:
#   ... | bash -s -- --yes --https local
#
# Everything is in main(), called on the last line: a download that breaks off
# half-way runs nothing.

set -euo pipefail

VERSION='1.0.0-beta.1' # the version this script installs; the same as in frontend/package.json
RELEASES='https://github.com/Weis71/avikeep/releases/download'

SAID=0
die()  { printf '\033[31merror:\033[0m %s\n' "$*" >&2; SAID=1; exit 1; }
ok()   { printf '\033[32m  ok\033[0m    %s\n' "$*"; }
note() { printf '\033[33m  note\033[0m  %s\n' "$*"; }
say()  { printf '%s\n' "$*"; }

# yes_to "question": asks on the terminal, also when this script comes through
# a pipe. Enter means yes. Without a terminal, or with --yes, nothing is asked,
# and what would need a yes is not done.
yes_to() {
  local answer
  [ "$TERMINAL" = 1 ] && [ "$ASK" = 1 ] || return 1
  printf '%s [Y/n]: ' "$1" > /dev/tty
  IFS= read -r answer < /dev/tty || answer=n
  case "$answer" in ''|[Yy]|[Yy][Ee][Ss]) return 0 ;; *) return 1 ;; esac
}

as_root() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo "$@"; fi; }

# ── Docker ───────────────────────────────────────────────────────────────────

install_docker_linux() {
  local script
  say 'Docker is missing. AVIkeep runs in Docker containers.'
  if [ "$INSTALL_DOCKER" = 0 ]; then
    yes_to "Install Docker now, with Docker's own script (https://get.docker.com)? It needs administrator rights" \
      || die "install Docker first (https://docs.docker.com/engine/install/), then run this again; or add --install-docker"
  fi
  [ "$(id -u)" = 0 ] || command -v sudo >/dev/null 2>&1 || die "installing Docker needs administrator rights, and there is no sudo here; run this as root"
  script="$TEMP/get-docker.sh"
  curl -fsSL --retry 3 https://get.docker.com -o "$script" || die "could not download Docker's script from https://get.docker.com"
  as_root sh "$script" || die "Docker's script stopped; its message is above. Other ways to install Docker: https://docs.docker.com/engine/install/"
  # Debian and Ubuntu start it at once, others may not.
  if command -v systemctl >/dev/null 2>&1; then as_root systemctl enable --now docker >/dev/null 2>&1 || true; fi
  ok 'Docker is installed'
}

install_docker_mac() {
  say 'Docker is missing. On a Mac AVIkeep runs in Docker Desktop. (Docker Desktop'
  say 'is free for personal use, education and small companies; Docker'"'"'s terms:'
  say 'https://www.docker.com/legal/docker-subscription-service-agreement)'
  if command -v brew >/dev/null 2>&1 && yes_to 'Install Docker Desktop with Homebrew now?'; then
    brew install --cask docker-desktop < /dev/tty || die 'Homebrew could not install Docker Desktop; its message is above'
  else
    die 'install Docker Desktop (https://docs.docker.com/desktop/setup/install/mac-install/), open it once, then run this again'
  fi
}

# Leaves in $SUDO what docker commands need in front of them: nothing, or sudo.
# Nobody is added to the "docker" group: whoever is in it is as good as root.
find_docker() {
  local i mac=/Applications/Docker.app
  # Docker Desktop that was never opened has not put its command in place yet.
  if [ "$SYSTEM" = Darwin ] && [ -d "$mac" ] && ! command -v docker >/dev/null 2>&1; then PATH="$PATH:$mac/Contents/Resources/bin"; fi
  if ! command -v docker >/dev/null 2>&1; then
    if [ "$SYSTEM" = Darwin ]; then install_docker_mac; else install_docker_linux; fi
    hash -r
  fi
  if ! docker info >/dev/null 2>&1; then
    if [ "$SYSTEM" = Darwin ]; then
      if [ -d "$mac" ]; then
        say 'Starting Docker Desktop. The first time, it asks you to accept its terms and'
        say 'for your password: look for its window.'
        open -a Docker || true
        for i in $(seq 1 150); do
          docker info >/dev/null 2>&1 && break
          [ "$i" -lt 150 ] || die 'Docker Desktop is not running after 5 minutes. Open it, wait until it says that it is running, then run this again'
          sleep 2
        done
      else
        die 'Docker is installed but not running. Start it, then run this again'
      fi
    elif [ "$(id -u)" != 0 ] && command -v sudo >/dev/null 2>&1; then
      say 'Docker needs administrator rights here; sudo may ask for your password.'
      SUDO=sudo
      sudo docker info >/dev/null 2>&1 || sudo systemctl start docker >/dev/null 2>&1 || true
      sudo docker info >/dev/null 2>&1 || die 'Docker is installed but does not run: sudo systemctl status docker'
    else
      as_root systemctl start docker >/dev/null 2>&1 || true
      docker info >/dev/null 2>&1 || die 'Docker is installed but does not run: systemctl status docker'
    fi
  fi
  $SUDO docker compose version >/dev/null 2>&1 \
    || die "Docker is there, but not its Compose plugin. Install the package docker-compose-plugin (from Docker) or docker-compose-v2 (from Ubuntu), then run this again"
}

# ── AVIkeep itself ───────────────────────────────────────────────────────────

checksum() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1; }

download() { # leaves the unpacked version in $TEMP/avikeep
  local archive="$TEMP/avikeep.tar.gz" name="avikeep-$VERSION.tar.gz" want
  if [ -n "${AVIKEEP_ARCHIVE:-}" ]; then # for tests: a file made from a checkout
    archive="$AVIKEEP_ARCHIVE"
    note "using $archive instead of the release"
  else
    curl -fsSL --retry 3 "$RELEASES/v$VERSION/$name" -o "$archive" || die "could not download $RELEASES/v$VERSION/$name"
    want="$(curl -fsSL --retry 3 "$RELEASES/v$VERSION/SHA256SUMS" | awk -v n="$name" '$2 == n {print $1}')"
    [ -n "$want" ] && [ "$(checksum "$archive")" = "$want" ] || die 'the download is damaged or was changed on the way (wrong checksum). Nothing was installed'
  fi
  tar -xzf "$archive" -C "$TEMP"
  [ -f "$TEMP/avikeep/scripts/install.sh" ] || die 'the download does not contain AVIkeep. Nothing was installed'
}

# The version in a folder; nothing if AVIkeep is not there.
version_in() { [ ! -f "$1/frontend/package.json" ] || sed -n 's/^  "version": "\(.*\)",$/\1/p' "$1/frontend/package.json"; }

# Puts the new program files where the old ones are. What belongs to this
# installation stays: .env, the certificate authority's copy, your own files.
replace_files() {
  local part folder
  for folder in "$(as_owner sed -n 's/^AVIKEEP_FILES_DIR=//p' "$DIR/.env")" "$(as_owner sed -n 's/^BACKUP_DIR=//p' "$DIR/.env")"; do
    for part in backend frontend docs e2e scripts selfhost .github; do
      case "$folder/" in "$DIR/$part"/*) die "your files or backups are in $folder, among the program's own files. Move them first (SELF-HOSTING.md, \"Settings\")" ;; esac
    done
  done
  for part in backend frontend docs e2e scripts .github; do as_owner rm -rf "${DIR:?}/$part"; done
  as_owner find "$DIR/selfhost" -mindepth 1 -maxdepth 1 ! -name 'avikeep-root-ca.crt' -exec rm -rf {} +
  as_owner cp -R "$TEMP/avikeep/." "$DIR/"
}

# The folder may belong to root, when AVIkeep was installed with sudo.
as_owner() { if [ -w "$DIR" ] && { [ ! -e "$DIR/.env" ] || [ -r "$DIR/.env" ]; }; then "$@"; else as_root "$@"; fi; }

# docker compose in $DIR. Compose prefers this shell's variables to .env, so
# none of the settings may be set here.
compose() {
  (
    cd "$DIR"
    while IFS= read -r line || [ -n "$line" ]; do
      case "$line" in [A-Za-z_]*=*) unset "${line%%=*}" 2>/dev/null || true ;; esac
    done < <(as_owner cat .env)
    exec $SUDO docker compose "$@"
  )
}

update() { # update <the version that is there>
  local part
  say
  say "AVIkeep $1 is in $DIR."
  if [ "$ASK" = 1 ]; then
    yes_to "Update it to $VERSION? (What changes: https://github.com/Weis71/avikeep/blob/main/CHANGELOG.md)" || { say 'Nothing was changed.'; exit 0; }
  fi
  download
  if [ "$BACKUP" = 1 ]; then
    [ -n "$(compose ps --status running -q backend 2>/dev/null)" ] \
      || die "the server is not running, so no backup can be made first. Start it (cd $DIR && ${SUDO:+sudo }docker compose up -d), or add --no-backup"
    say 'Making a backup first...'
    compose exec -T backend ./avikeep backup </dev/null || die 'the backup failed, so nothing was updated. Its message is above; --no-backup updates without one'
  fi
  # Until everything is built: if this breaks off, the next run goes on here.
  as_owner touch "$DIR/.update-unfinished"
  replace_files
  say 'Building the new version (several minutes; the server goes on running)...'
  for part in backend frontend caddy; do
    compose build --pull "$part" || die "building \"$part\" failed; its message is above. The old version is still running. Run this again to go on"
  done
  as_owner rm -f "$DIR/.update-unfinished"
}

# ── ──────────────────────────────────────────────────────────────────────────

main() {
  local there
  SYSTEM="$(uname -s)" SUDO='' DIR='' INSTALL_DOCKER=0 BACKUP=1 ASK=1 TERMINAL=0
  local rest=()
  while [ $# -gt 0 ]; do
    case "$1" in
      --dir) DIR="${2:-}"; [ -n "$DIR" ] || die '--dir needs a folder'; shift 2 ;;
      --install-docker) INSTALL_DOCKER=1; shift ;;
      --no-backup) BACKUP=0; shift ;;
      --yes|-y) ASK=0; rest+=("$1"); shift ;;
      -h|--help)
        say 'AVIkeep on this machine, in one command (Linux and macOS):'
        say '  curl -fsSL https://raw.githubusercontent.com/Weis71/avikeep/main/get.sh | bash'
        say 'Options, after "bash -s --":'
        say '  --dir PATH          where to put it (default: ~/avikeep)'
        say '  --install-docker    install Docker without asking, if it is missing (Linux)'
        say '  --no-backup         update without making a backup first'
        say '  --yes --https MODE  ask nothing; MODE is local, letsencrypt, local-ca or behind-proxy'
        say 'Every other option goes on to scripts/install.sh; SELF-HOSTING.md explains them.'
        exit 0 ;;
      *) rest+=("$1"); shift ;;
    esac
  done
  if (: < /dev/tty) 2>/dev/null; then TERMINAL=1; fi

  case "$SYSTEM" in
    Linux|Darwin) ;;
    MINGW*|MSYS*|CYGWIN*) die 'on Windows, use PowerShell:  irm https://raw.githubusercontent.com/Weis71/avikeep/main/get.ps1 | iex' ;;
    *) die "AVIkeep runs on Linux, macOS and Windows, not on $SYSTEM" ;;
  esac
  case "$(uname -m)" in x86_64|amd64|aarch64|arm64) ;; *) die "AVIkeep needs a 64-bit processor (x86-64 or ARM64), not $(uname -m)" ;; esac
  for there in curl tar awk; do command -v "$there" >/dev/null 2>&1 || die "'$there' is missing; install it, then run this again"; done

  DIR="${DIR:-$HOME/avikeep}"
  case "$DIR" in /*) ;; *) DIR="$PWD/$DIR" ;; esac
  DIR="${DIR%/}"
  TEMP="$(mktemp -d)"
  # Never stop without a word.
  trap 'code=$?; rm -rf "$TEMP"; [ "$code" = 0 ] || [ "$SAID" = 1 ] || printf "error: this stopped unexpectedly. Please report it, with the lines above: https://github.com/Weis71/avikeep/issues\n" >&2' EXIT

  say
  say "AVIkeep $VERSION"
  say
  [ ! -d "$DIR/.git" ] || die "$DIR is a git checkout. Update it with git (SELF-HOSTING.md, \"Updates\"), or choose another folder with --dir"
  find_docker
  # Installed with sudo: then .env belongs to root, and so does everything else.
  if [ -e "$DIR/.env" ] && [ ! -r "$DIR/.env" ]; then SUDO=sudo; fi

  there="$(version_in "$DIR")"
  if [ -n "$there" ] && [ -e "$DIR/.env" ]; then
    if [ "$there" = "$VERSION" ] && [ ! -e "$DIR/.update-unfinished" ] && [ -z "${AVIKEEP_ARCHIVE:-}" ]; then ok "AVIkeep $VERSION is already in $DIR"; else update "$there"; fi
  else
    if [ -d "$DIR" ] && [ -n "$(ls -A "$DIR")" ] && [ -z "$there" ]; then
      die "$DIR exists and has other things in it. Choose another folder with --dir"
    fi
    download
    mkdir -p "$DIR"
    cp -R "$TEMP/avikeep/." "$DIR/"
    ok "AVIkeep $VERSION is in $DIR"
  fi

  cd "$DIR"
  SAID=1 # from here on install.sh does the talking
  if [ "$TERMINAL" = 1 ]; then
    $SUDO ./scripts/install.sh ${rest[@]+"${rest[@]}"} < /dev/tty
  else
    $SUDO ./scripts/install.sh ${rest[@]+"${rest[@]}"} < /dev/null
  fi

  say 'Later, in a terminal:'
  say "  cd $DIR"
  say "  ${SUDO:+sudo }docker compose stop      stop it (nothing is lost)"
  say "  ${SUDO:+sudo }docker compose start     start it again"
  say 'The command you used just now also updates AVIkeep. Backups, restoring and'
  say 'uninstalling: SELF-HOSTING.md in that folder.'
  say
}

main "$@"
