#!/usr/bin/env bash
#
# The one command of the README, step by step, for .github/workflows/install.yml:
#
#   ./e2e/one-command.sh install [options for get.sh]
#   ./e2e/one-command.sh use [--safari | --firefox]     e2e/one-command.mjs
#   ./e2e/one-command.sh update              needs what "use" left behind
#   ./e2e/one-command.sh uninstall           deletes that installation's data
#
# BOX=name        inside this container (another system), not on this machine
# PUBLISHED=true  the release on GitHub, not this checkout
#
# It installs into avikeep-one-command in your home folder. The Docker project
# is called "avikeep", as everybody's: never run this next to a server you need.

set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

COMMAND='https://raw.githubusercontent.com/Weis71/avikeep/main/get.sh'
BOX="${BOX:-}"
if [ -n "$BOX" ]; then DIR=/srv/avikeep/avikeep; else DIR="$HOME/avikeep-one-command"; fi

fail() { echo "FAIL $*" >&2; exit 1; }
pass() { echo "PASS $*"; }

# The computer AVIkeep is installed on: this one, or the container.
there() { if [ -n "$BOX" ]; then docker exec -i "$BOX" "$@"; else "$@"; fi; }
# Docker on it: with sudo where it needs that, as get.sh decides.
if there docker info >/dev/null 2>&1 || [ -n "$BOX" ]; then ROOT=''; else ROOT=sudo; fi
inside() { if [ -n "$BOX" ]; then docker exec -i -w "$DIR" "$BOX" "$@"; else (cd "$DIR" && $ROOT "$@"); fi; }
query() { inside docker compose exec -T postgres psql -U avikeep -d avikeep -tAc "$1"; }

get() {
  local archive
  if [ "${PUBLISHED:-false}" = true ]; then
    there bash -c "set -o pipefail; curl -fsSL $COMMAND | bash -s -- --yes --https local --dir $DIR $*"
  else
    archive="$(mktemp -d)/avikeep.tar.gz"
    git archive --prefix=avikeep/ -o "$archive" HEAD
    if [ -n "$BOX" ]; then docker cp -q "$archive" "$BOX:/root/avikeep.tar.gz"; archive=/root/avikeep.tar.gz; fi
    there env AVIKEEP_ARCHIVE="$archive" bash -s -- --yes --https local --dir "$DIR" "$@" < get.sh
  fi
}

step="${1:-}"; shift || true
case "$step" in
  install)
    ! there test -e "$DIR" || fail "$DIR is already there"
    get "$@"
    [ -z "$BOX" ] || sudo chown "$(id -u)" "$DIR/.env" # still readable by one person only
    inside docker compose ps
    ;;

  use)
    browser=''
    if [ "$(uname -s)" = Linux ] && ! command -v google-chrome >/dev/null && [ $# = 0 ]; then
      npx -y playwright@latest install --with-deps chromium
      browser="$(find ~/.cache/ms-playwright -type f \( -name chrome -o -name chrome-linux \) | head -n 1)"
      # Ubuntu lets only known programs make the sandbox browsers use.
      sudo sysctl -q -w kernel.apparmor_restrict_unprivileged_userns=0 || true
    fi
    [ -n "$BOX" ] || [ -r "$DIR/.env" ] || sudo chown "$(id -u)" "$DIR/.env"
    if [ -n "$BOX" ]; then
      # A browser of this machine on the container's network: "localhost" is the container.
      sudo nsenter -t "$(docker inspect -f '{{.State.Pid}}' "$BOX")" -n -- \
        sudo -u "$(id -un)" env PATH="$PATH" HOME="$HOME" E2E_OUT="${E2E_OUT:-}" DOCKER="docker exec -w $DIR $BOX docker" node e2e/one-command.mjs "$DIR" "$@"
    else
      env ${browser:+E2E_BROWSER="$browser"} DOCKER="${ROOT:+sudo }docker" node e2e/one-command.mjs "$DIR" "$@"
    fi
    ;;

  update)
    held='SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM items), (SELECT count(*) FROM server_backups)'
    settings="$(there ${ROOT:+sudo} cat "$DIR/.env" | cksum)"
    if [ "${PUBLISHED:-false}" = true ]; then
      # The same version again: nothing to do but to start it.
      # Not grep -q: it stops reading at once, and the Mac's tee calls that an error.
      get | tee /dev/stderr | grep "is already in $DIR" >/dev/null || fail 'it did not see that this version is there'
      # As if the last update had broken off: now it is an update, whatever the version says.
      there ${ROOT:+sudo} touch "$DIR/.update-unfinished"
    fi
    before="$(query "$held")"
    [ "${before%%|*}" = 1 ] || fail "there should be one person, not: $before"
    there ${ROOT:+sudo} touch "$DIR/my-notes.txt" "$DIR/scripts/left-over.sh"
    get
    [ "$(there ${ROOT:+sudo} cat "$DIR/.env" | cksum)" = "$settings" ] || fail 'the settings were changed'
    after="$(query "$held")"
    [ "${after%|*}" = "${before%|*}" ] && [ "${after##*|}" -gt "${before##*|}" ] || fail "expected the same people and files and one more backup; before: $before, after: $after"
    ! there test -e "$DIR/scripts/left-over.sh" || fail "an old program file is still there"
    ! there test -e "$DIR/.update-unfinished" || fail 'the update thinks that it is not finished'
    pass 'a backup was made first, and old program files are gone'
    there test -e "$DIR/my-notes.txt" || fail 'a file of the owner is gone'
    pass 'settings, people, files and own files are as before'
    ;;

  uninstall)
    inside docker compose down -v --rmi local # SELF-HOSTING.md, "Uninstalling"
    there ${ROOT:+sudo} rm -rf "$DIR"
    left="$(there $ROOT docker ps -aq; there $ROOT docker volume ls -q | grep '^avikeep_' || true; there $ROOT docker image ls -q 'avikeep-*'; there $ROOT docker network ls -q -f name=avikeep)"
    [ -z "$left" ] || fail "still there: $left"
    pass 'nothing of it is left'
    ;;

  *) sed -n '3,16p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
