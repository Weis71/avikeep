# How AVIkeep is built

For people who want to change it, or check it. What it protects against is in
[threat-model.md](threat-model.md).

- [The pieces](#the-pieces)
- [The server](#the-server)
- [The web app](#the-web-app)
- [Three examples](#three-examples)
- [Encryption, in one place](#encryption-in-one-place)
- [Rules we keep](#rules-we-keep)
- [Tests](#tests)

## The pieces

```
browser ──HTTPS──▶ caddy ──▶ frontend (nginx) ──/api──▶ backend (Go) ──▶ postgres
                             the web app                     │
                                                             ├──▶ files: a folder, or S3
                                                             └──▶ backups: a folder, or S3
                             optional: onlyoffice (Office files), ollama (an AI model)
```

One company per server, one backend per database. The backend keeps a few things in
memory (open live connections, which Office documents are being closed), so a second
one beside it would not know about them.

## The server

`backend/`, in Go, with Gin for HTTP and pgx for PostgreSQL. No ORM.

- `main.go`, `server.go`, `jobs.go`, `commands.go`: starting, what runs on a schedule,
  and the commands for whoever runs the server.
- `internal/api`: every route is in `routes.go`, with the permission it needs, its
  request limit and how large a request may be. The other files are the handlers.
- `internal/db`: every query. A change, its rights check and its audit entry happen in
  one transaction; a handler can't forget one of them.
- `internal/middleware`: sessions and the order in which a request is refused
  (`access.go`), the visitor's address, limits, headers.
- `internal/company`: roles, permissions and the company's rules, without a database.
- `internal/audit`, `keyring`, `blob`, `storage`, `backup`: see
  [below](#encryption-in-one-place).
- `internal/vaultlock`, `confidential`: the rules of the Vault's lock, and the signed
  texts of confidential spaces.
- `migrations/`: the database's tables. The rules that must never be broken (used
  storage, who may reach what, the audit log only grows) are functions and triggers
  there.

**Storage** is a set of spaces: everybody has a personal one, and there are team
folders. Folders and files are rows in `items`; a file's contents are in `blobs` and can
be used by several files and versions. Access is given to a person, a group or
everybody, on a whole team folder or on one folder or file, and the highest role along
the way counts (`own_role`).

**Sessions** are random tokens in a cookie that scripts can't read; the database holds
their hash. Every change also needs a token against forged requests, and is refused when
another site sent it.

## The web app

`frontend/`, in TypeScript, React and Tailwind, built with Vite.

- `api/`: one function per route, nothing else talks to the server.
- `components/ui/`: buttons, windows, lists. New pages are put together from these.
- `components/<area>/` and `pages/`: what people see.
- `services/`: work that goes on while people do something else: uploads, imports,
  folder backups, confidential spaces, the assistant.
- `utils/`: rules and encryption, without React, each with tests.
- `i18n/<language>/`: all texts, in 8 languages. The compiler finds missing ones. See
  [frontend/src/i18n/README.md](../frontend/src/i18n/README.md).

Colours, spacing and shadows come from the tokens in `index.css`; there are no raw
colour values in components.

## Three examples

**Somebody uploads a file.** The browser asks for room; the server reserves it in the
space's quota. Pieces of 8 MiB go up, and each is encrypted before it touches the disk.
When all are there, one transaction creates the item (or a new version), counts the
storage, and writes the audit entry. What was never finished is removed after a while.

**A manager adds a colleague to a confidential space.** The browser asks for the
colleague's public keys and compares them with what it remembers. It seals the space's
key for them, writes the new list of members, and signs it with a hash of the list
before. The server checks the signature and that the sender is a manager, and stores it.
The colleague's browser checks the whole chain itself before it believes anything.
Taking somebody out makes a new key for everything that follows.

**The nightly backup.** `pg_dump` is written straight into encrypted pieces, together
with a list of the contents that belong to it; contents that an earlier backup already
has are not copied again. The result is read back and compared before it counts.
Restoring goes into an empty server only.

## Encryption, in one place

| What | How |
|---|---|
| Contents of files on the server | AES-256-GCM in pieces, a random key for each content, sealed with a key made from `SERVER_KEYS` |
| Two-factor secrets, half of a Vault PIN, link addresses, the backup key | sealed with keys made from `SERVER_KEYS`, one for each purpose, bound to the row they stand in |
| Audit log | SHA-256 chain, signed with Ed25519 |
| Server backups | AES-256-GCM under a key made from the backup key |
| Password | PBKDF2-SHA256, 600,000 rounds in the browser, then HKDF into a sign-in key and a sealing key; the server hashes the sign-in key with argon2id |
| A person's account key | random, sealed under password, recovery key and passkey |
| Vault | a random key of its own, AES-256-GCM; each entry is bound to its owner, id and type; the list of entries is signed (ECDSA P-256) |
| Confidential spaces | a new random key whenever somebody leaves, sealed for each member (ECDH P-256, HKDF, AES-256-GCM); members and state signed; file sizes padded |
| Private documents | a random key for each document, new when access is taken away; shared the same way |
| Folder backups, AI conversations | AES-256-GCM under keys made from the account key |

Everything in the browser uses Web Crypto; there is no encryption code of our own
beneath these compositions. Formats and labels are written down next to the code that
makes them, and values that both sides must agree on are tested against one shared file
(`backend/internal/auth/testdata/sign-in-keys.json`).

## Rules we keep

- What a person may see is decided in the database query, not in a list that is
  filtered afterwards. "Not yours" and "doesn't exist" look the same: 404.
- The server never gets a key that the page says it doesn't have.
- Nothing leaves the server for an outside service that the owner didn't switch on.
- Refuse clearly, with a code the page can explain; never look successful when
  something was not done.
- A new text comes in all 8 languages.

## Tests

- `scripts/test-backend.sh`: the server's tests, against a real PostgreSQL in Docker.
- `npm test` in `frontend/`: rules and encryption of the web app.
- `e2e/`: a real browser against a real server of its own; see
  [e2e/README.md](../e2e/README.md). They look into the database and on the disk, not
  only at the screen.
