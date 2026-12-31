# End-to-end tests

These tests use AVIkeep the way people do, in a real browser, and look into the database and on the disk
after each step. They run on a **server of their own**, empty and separate, and refuse every other one, so
they can't touch a server you use.

There is nothing to install for them: they use Node's own `fetch` and `WebSocket`, and drive Edge or Chrome
over its debugging port.

## Run them

From the top folder:

```bash
node e2e/test-stack.mjs up             # builds this checkout and starts the tests' server

node e2e/standard-storage.mjs          # one suite at a time
node e2e/standard-storage.mjs links    # or one part of it

node e2e/test-stack.mjs down           # removes the server with everything in it
```

After a change to the code run `up` again: it builds anew and keeps what is on the server.

| Suite | Parts | What it does |
|---|---|---|
| `first-day` | `setup` `colleague` | A new server: the setup page, the owner's recovery key and authenticator app, the first colleague. Needs a server without accounts: `up --no-admin` |
| `standard-storage` | `files` `sharing` `links` `team` `visit` | Files and folders, sharing, public links, team folders, and what administrators can and can't do with other people's files |
| `confidential-vault` | `vault` `space` `tampering` | One person's Vault and confidential spaces: the server never holds or receives a name, a content or the PIN; an owner of the company doesn't get in; a changed database is noticed |
| `workspace` | `documents` `sharing` `invitation` | Private texts, sheets and slides, sharing them, taking the access away, and an invitation |
| `administration` | `accounts` `rules` `audit` `maintenance` | A password reset, suspending, deleting and handing files over, the company's rules, the audit log, maintenance |
| `account` | `password` `phone` `email` | A forgotten password, a lost phone, a new email address |
| `office` | `together` | Two people in the Office editor (the real ONLYOFFICE): what they write is saved while they go on, the editor can't reach the app, and the document becomes private again. Needs `up --office`: a download of about 5 GB once, and 2 GB more memory |
| `backup-restore` | | A backup, and the server lost. **It replaces the tests' server** with a new one that gets the backup |
| `one-command` | | An installation that is already there, made by `get.sh` or `get.ps1`: its first account, a file, a restart. `one-command.sh` also installs, updates and removes it, for `.github/workflows/install.yml`; never run that next to a server you need |
| `selfhost-setup` | | A real installation with `scripts/install.sh`, HTTPS and all, on a server made only for this and removed afterwards. It needs no `up` |

Each check prints a line with `PASS` or `FAIL`. A suite ends with 0 only if every check passed. The first line
names the folder with the screenshots; when something goes wrong, there is one of every open browser.

At the end a suite removes the accounts it made. It also fails when a page logged an error nobody expected, or
the server answered with one (5xx).

**An antivirus that puts its own script into web pages** (Kaspersky does) makes the check for page errors fail:
the app's security policy blocks that script. `browser-errors.txt` in the folder with the screenshots names it.

## What it needs

- Docker with Compose, and about 3 GB of free memory while it builds
- Node 22 or newer
- Microsoft Edge or Google Chrome
- For `selfhost-setup` on Windows: Git Bash

| Variable | Without it | |
|---|---|---|
| `E2E_PORT` | `8190` | The tests' server is `http://avikeep-test.localhost:8190` |
| `E2E_BACKEND_PORT`, `E2E_DB_PORT` | `8191`, `5533` | Its backend and its database on this computer |
| `E2E_BROWSER` | the first Edge or Chrome found | Path of the browser |
| `E2E_OUT` | a new folder in the system's temporary one | Where the screenshots go |
| `E2E_SELFHOST_HTTP_PORT`, `E2E_SELFHOST_HTTPS_PORT`, `E2E_PEBBLE_PORT` | `28080`, `28443`, `25000` | The ports of the installation test |
| `E2E_KEEP` | | `1` keeps the installation of `selfhost-setup` for a look |
| `E2E_BASH` | Git Bash in its usual place | Windows only |

## How it is built

| File | |
|---|---|
| `test-stack.mjs` | Starts the tests' server from `docker-compose.yml` as the project `avikeep-test`, with fresh secrets in `e2e/.stack/` (ignored by git), and sets it up as a person would |
| `suite.mjs` | What every suite is made of: a person in a browser, finding things by the words on the page, checks, screenshots |
| `accounts.mjs` | Accounts made and signed in through the API |
| `account-keys.mjs` | The account's keys, made and opened with Node's own cryptography: a second implementation to compare the browser's with |
| `stack.mjs` | The server for the tests: address, database, log |
| `cdp.mjs` | The browser: a fresh profile each time, and nothing that waits for ever |

A new check asks the page first (`see`, `shows`) and then the database (`sql`): a page can say more than is
true. Some steps change the database directly, to show what the app does when somebody else did. They say so,
and put it back.
