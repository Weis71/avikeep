# Contributing

Thank you for helping. For anything larger than a small fix, open an issue first, so that nobody works for
nothing. Please read the [code of conduct](CODE_OF_CONDUCT.md); it is short.

## Run it

With Docker and `git clone`, a server for development. Its database password is the example from the template, so
don't put real data in it:

```bash
cp .env.example .env
docker compose build backend
docker compose build frontend
docker compose up -d
```

Open <http://avikeep.localhost:8090> in Chrome, Edge or Firefox. The page asks for a one-time code: it is in the line
"Setup code" of `docker compose logs backend`, and changes at every restart until the owner exists.
`docker compose stop` stops the server and keeps the data; `docker compose down -v` deletes it.

To see changes to the web app at once:

```bash
cd frontend
npm ci
npm run dev        # http://avikeep.localhost:5174, using the server you started
```

After a change to the server: `docker compose build backend`, then `docker compose up -d`.

| Folder | What is in it |
|---|---|
| `backend/` | The server: Go, with the database's tables in `backend/migrations/` |
| `frontend/` | The web app: React and TypeScript |
| `e2e/` | Tests that use the app like a person does ([how they work](e2e/README.md)) |
| `get.sh`, `get.ps1` | The one command of the README, for Linux and macOS, and for Windows |
| `scripts/`, `selfhost/` | The installer, the audit log's checker, and the HTTPS settings for real servers |
| `docs/` | [How it is built](docs/architecture.md), [what it protects against](docs/threat-model.md), and the guides |

## Test it

```bash
cd frontend && npx tsc --noEmit -p . && npm run lint && npm test   # the web app
./scripts/test-backend.sh           # the server (needs only Docker; Git Bash on Windows)
node e2e/test-stack.mjs up          # a test server of its own, empty
node e2e/standard-storage.mjs       # one of the browser tests: all are in e2e/README.md
node e2e/test-stack.mjs down
```

Say in the pull request which of them you ran, and what they said. On GitHub all but the browser tests run by
themselves; those can be started by hand under Actions → Checks.

## Rules

- **Keep the two promises apart.** What is in the Vault, in confidential spaces, private documents and folder
  backups never reaches the server readable, and neither do its keys. Files in standard storage can be read by
  the server, but by an administrator only through a visit that leaves traces.
- **Decide on the server.** A button that isn't shown is no protection. Rights are checked in the database
  query, and a change writes its audit entry in the same transaction.
- **Fix the cause, not the test.** Don't loosen a check, add a pause or raise a limit to make a test pass.
- **Nothing that only looks like it works.** A button does what it says, or it isn't there.
- **All text exists in all 8 languages** (`frontend/src/i18n/`; the type check finds missing ones, and
  [its README](frontend/src/i18n/README.md) explains how). If you can't write one of them well, say so in the
  pull request.
- **The database changes only through a new numbered file** in `backend/migrations/`. A released one is never
  edited: servers refuse to start with a changed one.
- **Delete what belongs to something before the thing itself**, in statements of their own. Left to the database,
  it follows the links between tables in the order in which they were made, and a restored server has another
  order than a new one. The server's tests run in a restored server's order.
- **Ask before adding a package.** Then run `node scripts/third-party-licenses.mjs`, which updates the list of
  licences in the app.
- Go code is formatted with `gofmt`. Files use Unix line endings.

## Licence of your work

What you contribute is published under the same licence as AVIkeep, the
[GNU AGPL, version 3 or later](LICENSE). Send only work that is yours to give.
