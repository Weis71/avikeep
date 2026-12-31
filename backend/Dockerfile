# ── Build ─────────────────────────────────────────────────────────────────
FROM golang:1.27-alpine AS builder

WORKDIR /app

COPY go.mod go.sum ./
RUN go mod download

COPY . .

# Without paths of this machine and without debugging tables: the same source
# gives the same program. The compiler's cache is kept between builds, so an
# update compiles only what changed.
RUN --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o avikeep .

# ── Run ───────────────────────────────────────────────────────────────────
FROM alpine:3.25

# ca-certificates: for mail, object storage and AI, where they are turned on.
# postgresql17-client: pg_dump, pg_restore and psql, which backups are made and
# restored with. They must not be older than the database.
# The user's number is fixed, because the files on the host belong to it, and
# high, because the small ones belong to the host's own system users.
RUN apk --no-cache add ca-certificates postgresql17-client && \
    addgroup -S -g 10001 avikeep && adduser -S -u 10001 -G avikeep -H avikeep

# The program itself belongs to root: what runs it cannot change it. The
# database scripts are inside it (migrations/embed.go).
COPY --from=builder /app/avikeep /app/avikeep

# storage holds people's files, sealed (with an object store it stays empty);
# backups is where the disk for backups is mounted; keys holds the server's key
# on a developer's computer, where nobody sets SERVER_KEYS.
ENV LOCAL_STORAGE_PATH=/data/storage BACKUP_PATH=/data/backups KEYS_DIR=/data/keys
RUN mkdir -p /data/storage /data/backups /data/keys \
 && chown -R avikeep:avikeep /data && chmod 700 /data/*

WORKDIR /app
USER avikeep

EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -q -O /dev/null http://localhost:8080/api/health || exit 1

CMD ["./avikeep"]
