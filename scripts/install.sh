#!/usr/bin/env bash
#
# install.sh — a private AVIkeep server on this machine, in one command.
#
#   ./scripts/install.sh
#
# It checks Docker, the ports and the disk, asks for the server's name and how
# it gets HTTPS, writes .env with fresh secrets (readable by you only), builds
# and starts the stack (docker-compose.selfhost.yml), and prints the link and
# the one-time code of the setup page, where you create the first account: the
# owner's. Nobody else can sign up; owners and administrators add people.
#
# Running it again never replaces the secrets and builds only missing images
# (updates: SELF-HOSTING.md). It starts the stack if it is not running, and
# shows the setup code again while no account exists.
#
# Options, for installs without questions (otherwise it asks):
#   --domain NAME       the name people will use, e.g. cloud.example.org
#   --https MODE        letsencrypt | local-ca | behind-proxy (SELF-HOSTING.md)
#   --email ADDRESS     your contact at Let's Encrypt (letsencrypt only)
#   --http-port N       published HTTP port (default 80; 8080 behind a proxy)
#   --https-port N      published HTTPS port (default 443)
#   --bind ADDRESS      address to publish the ports on (default 0.0.0.0)
#   --files-dir PATH    a folder for the files, e.g. on a big disk
#                       (default: a Docker volume)
#   --backup-dir PATH   a folder for the backups, best on another disk
#                       (default: a Docker volume on the same disk)
#   --env-file PATH     where the settings live (default: .env here)
#   --no-start          write the settings only; start nothing
#   --yes               ask nothing; stop if a required option is missing
#   -h, --help          this text
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MARKER='# avikeep-selfhost-env'

die()  { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }
ok()   { printf '\033[32m  ok\033[0m    %s\n' "$*"; }
note() { printf '\033[33m  note\033[0m  %s\n' "$*"; }
say()  { printf '%s\n' "$*"; }
usage() { sed -n '3,31p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }

DOMAIN='' MODE='' EMAIL='' HTTP_PORT='' HTTPS_PORT='' BIND='' FILES_DIR='' BACKUP_DIR='' ENV_FILE='' START=1 ASK=1
while [ $# -gt 0 ]; do
  case "$1" in
    --domain)     DOMAIN="${2:-}"; shift 2 ;;
    --https)      MODE="${2:-}"; shift 2 ;;
    --email)      EMAIL="${2:-}"; shift 2 ;;
    --http-port)  HTTP_PORT="${2:-}"; shift 2 ;;
    --https-port) HTTPS_PORT="${2:-}"; shift 2 ;;
    --bind)       BIND="${2:-}"; shift 2 ;;
    --files-dir)  FILES_DIR="${2:-}"; shift 2 ;;
    --backup-dir) BACKUP_DIR="${2:-}"; shift 2 ;;
    --env-file)   ENV_FILE="${2:-}"; shift 2 ;;
    --no-start)   START=0; shift ;;
    --yes|-y)     ASK=0; shift ;;
    -h|--help)    usage 0 ;;
    *)            printf 'unknown option: %s\n\n' "$1" >&2; usage 1 ;;
  esac
done
[ -t 0 ] || ASK=0

# The settings file, as an absolute path (compose resolves paths from ROOT).
ENV_FILE="${ENV_FILE:-$ROOT/.env}"
case "$ENV_FILE" in /*|[A-Za-z]:/*) ;; *) ENV_FILE="$PWD/$ENV_FILE" ;; esac
mkdir -p "$(dirname "$ENV_FILE")"
ENV_FILE="$(cd "$(dirname "$ENV_FILE")" && pwd)/$(basename "$ENV_FILE")"

# Reads KEY from the settings file without running it as shell code.
env_get() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1; }

# The SHA-256 fingerprint of a PEM certificate, written as browsers and
# openssl show it (AB:CD:...). Without openssl: its DER bytes, hashed.
fingerprint() {
  if command -v openssl >/dev/null 2>&1; then
    openssl x509 -in "$1" -noout -fingerprint -sha256 | sed 's/.*=//'
  else
    grep -v -- '-----' "$1" | tr -d '\r\n' | base64 -d 2>/dev/null | sha256sum | cut -c1-64 | tr 'a-f' 'A-F' | sed 's/../&:/g; s/:$//'
  fi
}

# The settings file as docker compose should be told about it: relative to
# this folder when it is inside it (compose resolves from here), otherwise
# absolute, in the form the Docker CLI reads (C:/... under Git Bash).
compose_env_path() {
  case "$ENV_FILE" in
    "$ROOT"/*) printf '%s' "${ENV_FILE#"$ROOT"/}" ;;
    *) if command -v cygpath >/dev/null 2>&1; then cygpath -m "$ENV_FILE"; else printf '%s' "$ENV_FILE"; fi ;;
  esac
}

# docker compose for this stack. Compose prefers variables of the calling
# shell to the settings file, so every name the file sets is unset first: a
# stray `export DB_PASSWORD=...` in your shell cannot change the stack.
dc() {
  (
    while IFS= read -r line || [ -n "$line" ]; do
      case "$line" in [A-Za-z_]*=*) unset "${line%%=*}" ;; esac
    done < "$ENV_FILE"
    AVIKEEP_ENV_FILE="$(compose_env_path)"
    export AVIKEEP_ENV_FILE
    exec docker compose --project-directory "$ROOT" --env-file "$ENV_FILE" "$@"
  )
}

# A folder of this machine, as Docker reads it (C:/... under Git Bash on
# Windows) and plain enough to sit unquoted in the settings file and in a
# compose volume line.
plain_folder() { # plain_folder VAR "what it is for"
  local dir="${!1}"
  [ -n "$dir" ] || return 0
  if command -v cygpath >/dev/null 2>&1; then dir="$(cygpath -m "$dir")"; fi
  case "$dir" in /*|[A-Za-z]:/*) ;; *) die "'$dir': give the folder for the $2 as an absolute path, for example /srv/avikeep-$2" ;; esac
  dir="${dir%/}"
  case "${dir#[A-Za-z]:}" in
    '') die "the $2 need a folder of their own, not the whole disk" ;;
    *[!A-Za-z0-9._/-]*) die "'$dir': choose a folder whose path has only letters, digits and . _ - /" ;;
  esac
  printf -v "$1" '%s' "$dir"
}

ask() { # ask VAR "question" [default]
  local answer
  if [ "$ASK" = 1 ]; then
    if [ -n "${3:-}" ]; then printf '%s [%s]: ' "$2" "$3"; else printf '%s: ' "$2"; fi
    IFS= read -r answer || answer=''
    printf -v "$1" '%s' "${answer:-${3:-}}"
  else
    printf -v "$1" '%s' "${3:-}"
  fi
}

# ── Docker ───────────────────────────────────────────────────────────────────
say
say 'AVIkeep: private cloud installer'
say

command -v docker >/dev/null 2>&1 || die "Docker is not installed. Install Docker Engine (https://docs.docker.com/engine/install/), then run this again."
docker compose version >/dev/null 2>&1 || die "the Docker Compose plugin is missing ('docker compose'). Install docker-compose-plugin, then run this again."
docker info >/dev/null 2>&1 || die "Docker is installed but not reachable. Start it, or add your user to the docker group (then sign out and back in), or run this with sudo."
ok "Docker $(docker version --format '{{.Server.Version}}' 2>/dev/null || echo '?'), Compose $(docker compose version --short 2>/dev/null || echo '?')"

# ── Settings: reuse, or make new ─────────────────────────────────────────────
FRESH=0
if [ -f "$ENV_FILE" ]; then
  grep -qxF "$MARKER" "$ENV_FILE" || die "$ENV_FILE exists and was not written by this installer (it may be a development configuration).
  Move it away, or choose another place with --env-file."
  for flag in "$DOMAIN" "$MODE" "$EMAIL" "$HTTP_PORT" "$HTTPS_PORT" "$BIND" "$FILES_DIR" "$BACKUP_DIR"; do
    [ -z "$flag" ] || note "using the settings already in $(basename "$ENV_FILE"); the options given now are ignored (edit the file to change them)"
    [ -z "$flag" ] || break
  done
  DOMAIN="$(env_get AVIKEEP_DOMAIN)"
  MODE="$(env_get AVIKEEP_HTTPS_MODE)"
  HTTP_PORT="$(env_get AVIKEEP_HTTP_PORT)"
  HTTPS_PORT="$(env_get AVIKEEP_HTTPS_PORT)"
  FILES_DIR="$(env_get AVIKEEP_FILES_DIR)"
  BACKUP_DIR="$(env_get BACKUP_DIR)"
  ok "settings found in $ENV_FILE (secrets kept)"
else
  FRESH=1
  if [ -z "$MODE" ]; then
    if [ "$ASK" = 1 ]; then
      say 'How will people reach this server?'
      say '  1) A public domain name that points at this server.'
      say '     HTTPS from Let'"'"'s Encrypt; ports 80 and 443 must be open to the internet.'
      say '  2) A home or office network, no public domain.'
      say '     HTTPS from this server'"'"'s own certificate authority, installed once on each device.'
      say '  3) Behind a reverse proxy I already run, which does HTTPS.'
      ask choice 'Choose 1, 2 or 3' 1
      case "$choice" in 1) MODE=letsencrypt ;; 2) MODE=local-ca ;; 3) MODE=behind-proxy ;; *) die "please answer 1, 2 or 3" ;; esac
    else
      die "--https is required (letsencrypt, local-ca or behind-proxy)"
    fi
  fi
  case "$MODE" in letsencrypt|local-ca|behind-proxy) ;; *) die "--https must be letsencrypt, local-ca or behind-proxy, not '$MODE'" ;; esac

  if [ -z "$DOMAIN" ]; then
    [ "$ASK" = 1 ] || die "--domain is required"
    case "$MODE" in
      local-ca) ask DOMAIN 'Name of the server on your network (for example cloud.home.arpa)' ;;
      *)        ask DOMAIN 'Domain name of the server (for example cloud.example.org)' ;;
    esac
  fi
  if [ "$MODE" = letsencrypt ] && [ -z "$EMAIL" ]; then
    [ "$ASK" = 1 ] || die "--email is required with --https letsencrypt"
    ask EMAIL 'Your email, for Let'"'"'s Encrypt (problems with your certificate)'
  fi
  if [ -z "$HTTP_PORT" ]; then
    if [ "$MODE" = behind-proxy ]; then ask HTTP_PORT 'Port your proxy will forward to' 8080; else HTTP_PORT=80; fi
  fi
  HTTPS_PORT="${HTTPS_PORT:-443}"
  BIND="${BIND:-0.0.0.0}"
  if [ -z "$FILES_DIR" ] && [ "$ASK" = 1 ]; then
    ask FILES_DIR 'Folder for the files, for example on a big disk (Enter: a Docker volume)'
  fi
  if [ -z "$BACKUP_DIR" ] && [ "$ASK" = 1 ]; then
    ask BACKUP_DIR 'Folder for the backups, best on another disk (Enter: a Docker volume on this disk)'
  fi
  plain_folder FILES_DIR files
  plain_folder BACKUP_DIR backups
  # The server refuses it: a backup among the files it is a copy of would be
  # lost with them.
  if [ -n "$FILES_DIR" ] && [ -n "$BACKUP_DIR" ]; then
    case "$FILES_DIR/" in "$BACKUP_DIR"/*) die "the files and the backups need folders of their own: neither may be inside the other" ;; esac
    case "$BACKUP_DIR/" in "$FILES_DIR"/*) die "the files and the backups need folders of their own: neither may be inside the other" ;; esac
  fi
fi

# ── Check what was given ─────────────────────────────────────────────────────
DOMAIN="$(printf '%s' "$DOMAIN" | tr 'A-Z' 'a-z')"
case "$DOMAIN" in
  '') die "the server needs a name" ;;
  *://*|*/*|*:*) die "'$DOMAIN': give the name alone, without https:// or a port or a path" ;;
  localhost|*.localhost) die "'$DOMAIN': a server for other devices needs a real name, not localhost" ;;
  *[!a-z0-9.-]*) die "'$DOMAIN' is not a valid host name" ;;
  *.*) ;;
  *) die "'$DOMAIN' needs a dot (for example cloud.home.arpa): browsers refuse cookies and passkeys for single-word names" ;;
esac
if printf '%s' "$DOMAIN" | grep -Eq '^[0-9.]+$'; then
  die "'$DOMAIN' is an IP address. Passkeys and secure cookies need a name; for a home network use a name such as cloud.home.arpa that your router or hosts file points at this machine"
fi
for p in "$HTTP_PORT" "$HTTPS_PORT"; do
  case "$p" in ''|*[!0-9]*) die "'$p' is not a port number" ;; esac
  [ "$p" -ge 1 ] && [ "$p" -le 65535 ] || die "'$p' is not a port number"
done
if [ "$MODE" = letsencrypt ]; then
  case "$DOMAIN" in
    *.test|*.local|*.lan|*.home|*.internal|*.home.arpa|*.example|*.invalid)
      note "Let's Encrypt does not issue certificates for '$DOMAIN' (a private name). For a home network, choose the local-ca mode." ;;
  esac
  case "$EMAIL" in *@*.*) ;; *) [ "$FRESH" = 0 ] || die "'$EMAIL' does not look like an email address" ;; esac
  if command -v getent >/dev/null 2>&1 && ! getent hosts "$DOMAIN" >/dev/null 2>&1; then
    note "'$DOMAIN' does not resolve yet. Point its DNS record (A, and AAAA if you have IPv6) at this server; Let's Encrypt checks it."
  fi
fi

# The public address of the app. Behind your own proxy it is the proxy's
# (standard port); otherwise Caddy's HTTPS port.
ORIGIN="https://$DOMAIN"
if [ "$MODE" != behind-proxy ] && [ "$HTTPS_PORT" != 443 ]; then ORIGIN="https://$DOMAIN:$HTTPS_PORT"; fi

# ── Write the settings ───────────────────────────────────────────────────────
if [ "$FRESH" = 1 ]; then
  rand() { # url-safe base64 of $1 random bytes, no padding
    if [ -r /dev/urandom ]; then head -c "$1" /dev/urandom | base64 | tr -d '\n=' | tr '+/' '-_'
    elif command -v openssl >/dev/null 2>&1; then openssl rand -base64 "$1" | tr -d '\n=' | tr '+/' '-_'
    else die "no source of random numbers (/dev/urandom or openssl)"; fi
  }
  DB_PASSWORD="$(rand 32)"
  # Named after the day, and something that keeps the names of two servers
  # apart, for the day one is restored onto the other.
  SERVER_KEY="k$(date -u +%Y%m%d)-$(rand 6 | tr -d '_-' | cut -c1-6):$(rand 32)"
  [ "${#DB_PASSWORD}" -ge 42 ] && [ "${#SERVER_KEY}" -ge 55 ] || die "could not generate the secrets"

  COMPOSE_FILES='docker-compose.selfhost.yml'
  [ "$MODE" = behind-proxy ] || COMPOSE_FILES="$COMPOSE_FILES:selfhost/compose.https.yml"
  EXTRA=''
  [ "$ENV_FILE" = "$ROOT/.env" ] || EXTRA="AVIKEEP_ENV_FILE=$(compose_env_path)"

  umask 077
  cat > "$ENV_FILE" <<EOF
$MARKER
# Written by scripts/install.sh on $(date -u +%Y-%m-%dT%H:%M:%SZ).
# The settings and secrets of this AVIkeep server. Readable by you only; keep
# it that way. Keep a copy somewhere safe, off this server: see "The secrets"
# in SELF-HOSTING.md. Running install.sh again never replaces this file.

# How a plain \`docker compose\` in this folder finds the stack.
COMPOSE_FILE=$COMPOSE_FILES
COMPOSE_PATH_SEPARATOR=:
$EXTRA

# ── The server ───────────────────────────────────────────────────────────────
# letsencrypt | local-ca | behind-proxy (SELF-HOSTING.md, "HTTPS").
AVIKEEP_HTTPS_MODE=$MODE
AVIKEEP_DOMAIN=$DOMAIN
ACME_EMAIL=$EMAIL
AVIKEEP_HTTP_PORT=$HTTP_PORT
AVIKEEP_HTTPS_PORT=$HTTPS_PORT
AVIKEEP_BIND=$BIND
# Behind your own proxy: the addresses it connects from, if not on a private
# network (space-separated). Its X-Forwarded-For is believed from these only.
# AVIKEEP_PROXY_RANGES=203.0.113.7/32
# The stack's internal network. Change only if Docker reports an overlap.
AVIKEEP_SUBNET=172.31.240.0/24

# Where the app lives. Changing the domain later means changing these too, and
# passkeys registered under the old name stop working.
APP_URL=$ORIGIN
FRONTEND_ORIGIN=$ORIGIN
WEBAUTHN_RP_ID=$DOMAIN
WEBAUTHN_RP_DISPLAY_NAME=AVIkeep
WEBAUTHN_RP_ORIGINS=$ORIGIN
COOKIE_SECURE=true

# ── Database (no published port) ─────────────────────────────────────────────
DB_USER=avikeep
DB_NAME=avikeep
DB_PASSWORD=$DB_PASSWORD
DB_SSLMODE=disable

# ── The server's key ─────────────────────────────────────────────────────────
# Encrypts the files on the disk, the two-factor secrets and the backups' key,
# and seals the audit log. WITHOUT IT NOBODY CAN READ THE FILES AGAIN: keep a
# copy off this server. To change it: "Changing the server's key" in
# SELF-HOSTING.md.
SERVER_KEYS=$SERVER_KEY

# ── Files ────────────────────────────────────────────────────────────────────
# On this machine's disk (SELF-HOSTING.md, "Your data"): in this folder, or,
# left empty, in the Docker volume "storage". Moving them later means moving
# the folder's contents too.
STORAGE_PROVIDER=local
AVIKEEP_FILES_DIR=$FILES_DIR

# ── Backups ──────────────────────────────────────────────────────────────────
# When and how many: in the app, Administration, Backups. Here only the place:
# this folder, or, left empty, the Docker volume "backups", which does not
# survive this disk.
BACKUP_PROVIDER=local
BACKUP_DIR=$BACKUP_DIR

# ── Optional, off until you set them (.env.example lists every setting) ──────
# Mail: without a mail server nothing is sent, and an administrator hands out
# first passwords and resets by hand.
MAIL_FROM_ADDRESS=
SMTP_HOST=
SMTP_PORT=587
SMTP_USERNAME=
SMTP_PASSWORD=
# starttls (587) or tls (465).
SMTP_SECURITY=starttls
# Editing Office files together (ONLYOFFICE): set 32 random bytes here
# (openssl rand -base64 32) and add "onlyoffice" to COMPOSE_PROFILES.
ONLYOFFICE_JWT_SECRET=
# An AI model on this server: add "ai" to COMPOSE_PROFILES, uncomment both
# lines and fetch the model (docker-compose.selfhost.yml).
# OLLAMA_BASE_URL=http://avikeep-ollama:11434
# AI_LOCAL_MODELS=qwen2.5:3b-instruct-q4_K_M
# Optional services to run: onlyoffice, ai (comma-separated).
COMPOSE_PROFILES=
EOF
  chmod 600 "$ENV_FILE"
  ok "settings written to $ENV_FILE with fresh secrets (readable by you only)"
fi

if [ "$START" = 0 ]; then
  say
  say "Settings ready. Start the server with:  ./scripts/install.sh$( [ "$ENV_FILE" = "$ROOT/.env" ] || printf ' --env-file %q' "$ENV_FILE")"
  exit 0
fi

# ── Room to run ──────────────────────────────────────────────────────────────
running="$(dc ps --status running --services 2>/dev/null || true)"
port_busy() { # something already listens on TCP port $1 of this machine
  if command -v ss >/dev/null 2>&1; then ss -Hltn "( sport = :$1 )" 2>/dev/null | grep -q .
  elif command -v lsof >/dev/null 2>&1; then lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
  else (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; fi
}
if ! printf '%s\n' "$running" | grep -qx caddy; then
  ports="$HTTP_PORT"; [ "$MODE" = behind-proxy ] || ports="$ports $HTTPS_PORT"
  for p in $ports; do
    port_busy "$p" && die "port $p is already in use on this machine (another web server?). Stop it, or choose other ports in $ENV_FILE"
  done
  ok "ports free: $ports"
fi
root_dir="$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || echo /)"
free_kb="$(df -Pk "$root_dir" 2>/dev/null | awk 'NR==2 {print $4}' || true)"
if [ -n "$free_kb" ]; then
  if [ "$free_kb" -lt 3145728 ]; then die "only $((free_kb / 1048576)) GB free for Docker ($root_dir); building and running needs at least 3 GB"; fi
  if [ "$free_kb" -lt 10485760 ]; then note "$((free_kb / 1048576)) GB free for Docker; your files need room too"; else ok "$((free_kb / 1048576)) GB free for Docker"; fi
fi
# The images this run must build: only the missing ones. Never a rebuild:
# on some Docker setups even a build that is all cache makes a new image, and
# `up` then restarts the server (which also changes the setup code).
# Updating to a new version rebuilds them on purpose ("Updates" in
# SELF-HOSTING.md).
project="$(dc config 2>/dev/null | sed -n '1s/^name: //p')"
missing=''
for service in backend frontend caddy; do
  [ -n "$project" ] && docker image inspect "$project-$service" >/dev/null 2>&1 || missing="$missing $service"
done
if [ -n "$missing" ]; then
  # Building needs about 3 GB, memory and swap together: the Go compiler
  # alone peaks at about 2.5 GB (measured on 2 and 4 cores). Without it, the
  # build is killed half-way with a message that does not say why.
  mem_b="$(docker info --format '{{.MemTotal}}' 2>/dev/null || echo 0)"
  case "$mem_b" in ''|*[!0-9]*) mem_b=0 ;; esac
  swap_kb=0
  if [ "$(uname -s)" = Linux ] && [ -r /proc/meminfo ]; then
    swap_kb="$(awk '/^SwapTotal:/ {print $2}' /proc/meminfo)"
    case "$swap_kb" in ''|*[!0-9]*) swap_kb=0 ;; esac
  fi
  mem_mb=$(( mem_b / 1048576 + swap_kb / 1024 ))
  if [ "$mem_b" -gt 0 ]; then
    [ "$mem_mb" -ge 2800 ] || die "Docker has $((mem_b / 1048576)) MB of memory and $((swap_kb / 1024)) MB of swap; building the images needs about 3 GB of both together. Add swap (SELF-HOSTING.md, \"What you need\"), then run this again"
    ok "$mem_mb MB of memory and swap for the build"
  fi
fi

# ── Start ────────────────────────────────────────────────────────────────────
say
if [ -n "$missing" ]; then
  # One at a time: built together, their memory peaks add up.
  say 'Building the images (the first time takes several minutes)...'
  for service in $missing; do dc build "$service"; done
fi
if [ -n "$FILES_DIR$BACKUP_DIR" ]; then
  # Docker makes a folder that is missing. The backend runs as the user
  # "avikeep", not as root, so that user must own them.
  dc run --rm --no-deps -T --user root --entrypoint sh backend \
    -c 'for d in /data/storage /data/backups; do chown avikeep:avikeep "$d" && chmod 700 "$d" || exit 1; done' \
    || die "could not prepare the folders for the files and the backups (SELF-HOSTING.md, \"Troubleshooting\")"
  [ -z "$FILES_DIR" ] || ok "files folder: $FILES_DIR (readable by the server only)"
  [ -z "$BACKUP_DIR" ] || ok "backups folder: $BACKUP_DIR (readable by the server only)"
fi
[ -n "$BACKUP_DIR" ] || note "the backups are kept on the same disk as everything else; to survive a broken disk they need another place (SELF-HOSTING.md, \"Backups\")"
say 'Starting...'
dc up -d
say

backend_id="$(dc ps -q backend)"
[ -n "$backend_id" ] || die "the backend did not start; see: docker compose logs backend"
printf 'Waiting for the server'
for i in $(seq 1 120); do
  state="$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$backend_id" 2>/dev/null || echo 'gone')"
  case "$state" in
    'running healthy') break ;;
    exited*|dead*|gone|restarting*)
      say; dc logs --tail 40 backend || true
      die "the backend stopped; its log is above" ;;
  esac
  [ "$i" -lt 120 ] || { say; dc logs --tail 40 backend || true; die "the backend is not healthy after 4 minutes; its log is above"; }
  printf '.'; sleep 2
done
say
ok "the server is up"

if [ "$MODE" = local-ca ]; then
  ca="$ROOT/selfhost/avikeep-root-ca.crt"
  copied=0
  for i in $(seq 1 30); do
    # The path inside the command string: Git Bash on Windows rewrites an
    # argument that starts with "/" into a Windows path.
    if dc exec -T caddy sh -c 'cat /data/caddy/pki/authorities/local/root.crt' > "$ca.tmp" 2>/dev/null && [ -s "$ca.tmp" ]; then
      mv "$ca.tmp" "$ca"; copied=1; break
    fi
    rm -f "$ca.tmp"; sleep 2
  done
  # Only a copy made now: one left by an earlier run may be another
  # authority's (a new caddy_data volume makes a new one).
  if [ "$copied" = 1 ]; then
    ok "this server's certificate authority: $ca"
    note "install it on each device (SELF-HOSTING.md, local-ca); compare this SHA-256 fingerprint there: $(fingerprint "$ca")"
  else
    note "the certificate authority is not ready yet; run this again in a minute to copy it"
  fi
fi

# ── The setup page ───────────────────────────────────────────────────────────
log="$(dc logs --no-log-prefix backend 2>&1 || true)"
# The newest of: a setup code (printed at each start while there is no
# account) or a line saying setup is closed (printed when the first account is
# created, and at each start afterwards).
last="$(printf '%s\n' "$log" | grep -E 'Setup code: |setup (page )?is closed' | tail -n 1 || true)"

say
case "$last" in
  *'Setup code: '*)
    code="$(printf '%s\n' "$last" | sed -n 's/.*Setup code: \([0-9A-Z-]*\).*/\1/p')"
    say '  ┌──────────────────────────────────────────────────────────────────┐'
    say '    Create your account, the owner of this server:'
    say
    say "      $ORIGIN/setup"
    say
    say "      Setup code:  $code"
    say
    say '    The code works until that account exists. It changes every time'
    say '    the server restarts; run this script again to see it.'
    say '  └──────────────────────────────────────────────────────────────────┘'
    ;;
  *'is closed'*)
    say "  The first account exists. Sign in at $ORIGIN"
    ;;
  *)
    note "no setup code in the log yet; run this script again in a moment"
    ;;
esac

say
say 'Keep a copy of '"$(basename "$ENV_FILE")"' somewhere safe, off this server (a password'
say 'manager is fine): without SERVER_KEYS nobody can read the files again.'
say 'Backups have a key of their own; the app shows it once there is an owner'
say '(Administration, Backups). Updates and restoring: SELF-HOSTING.md.'
case "$MODE" in
  letsencrypt)  say "Ports $HTTP_PORT and $HTTPS_PORT must be open to the internet for the certificate." ;;
  behind-proxy) say "Point your proxy at port $HTTP_PORT of this machine (https://$DOMAIN in front)." ;;
esac
say
