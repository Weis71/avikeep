#!/usr/bin/env bash
#
# Runs the server's Go tests in containers, so only Docker is needed: a
# throwaway PostgreSQL for the tests that use a database, and the Go toolchain
# with PostgreSQL's own programs, which backups are made with. Both are removed
# at the end. The volumes avikeep-gomod and avikeep-gobuild keep downloaded
# modules and compiled packages for the next run.
#
#   ./scripts/test-backend.sh                        vet and all tests
#   ./scripts/test-backend.sh ./internal/db -run Vault   only these
#
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash: leave the container's paths alone

cd "$(dirname "${BASH_SOURCE[0]}")/.."
ROOT="$(pwd -W 2>/dev/null || pwd)"
RUN="avikeep-gotest-$$"
trap 'docker rm -f "$RUN" "$RUN-pg" >/dev/null 2>&1 || true; docker network rm "$RUN" >/dev/null 2>&1 || true' EXIT

docker network create "$RUN" >/dev/null
docker run -d --name "$RUN-pg" --network "$RUN" --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=test \
  postgres:17-alpine -c fsync=off -c max_connections=300 >/dev/null
until docker exec "$RUN-pg" pg_isready -q -U test -h 127.0.0.1; do sleep 1; done

# CI=1: a test that finds no database or no pg_dump fails instead of being skipped.
docker run -d --name "$RUN" --network "$RUN" --memory 3g --tmpfs /tmp:exec,size=1500m \
  -v "$ROOT:/repo:ro" -v avikeep-gomod:/go/pkg/mod -v avikeep-gobuild:/root/.cache/go-build -w /repo/backend \
  -e CI=1 -e AVIKEEP_TEST_PG_DSN="postgres://test:test@$RUN-pg:5432/test?sslmode=disable" \
  golang:1.27-alpine sleep infinity >/dev/null
docker exec "$RUN" apk add --no-cache -q postgresql17-client

go_run() { docker exec "$RUN" go "$@"; }

if [ $# -eq 0 ]; then
  go_run vet ./...
  go_run test -p 2 ./...
else
  go_run test -p 2 "$@"
fi
