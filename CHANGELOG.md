# Changelog

What changes for people and for whoever runs a server. The newest version is on top. "Before you update" says
when something has to be done by hand.

## 1.0.0-beta.1 (31 December 2026)

The first version meant for others.

### Two kinds of storage

- **Files**: personal files, sharing with people and groups, team folders with managers, public links with
  password, end date and approval, versions, Trash, search, previews, import from other clouds.
- **Vault and confidential spaces**: end-to-end encrypted. Nobody but the members can read names or contents,
  administrators and the server included.
- **Private documents** (text, sheets, slides), shared end-to-end encrypted, and **folder backups** of computers.
  With ONLYOFFICE, an optional part, people can edit a document at the same time; the server can read it then.

### For administrators

- Four roles, groups, rules for the whole company, opening somebody's files only with a reason and a notice to
  them, a signed audit log with an independent checker, alerts, maintenance, announcements.
- Backups that run by themselves, are encrypted, checked, and can be restored with one command.
- One command installs it on Linux, Windows 11 and macOS (tested on macOS 15 with an Intel processor, not yet on
  Apple Silicon), and updates it after a backup. HTTPS from Let's Encrypt, from its own authority, or behind a proxy; or for one computer only.

### Security

- The password never leaves the browser. A recovery key that only its owner has.
- Two-factor authentication, needed for everybody who administers; passkeys.
- Contents, two-factor secrets and backups are encrypted at rest.

### Before you update

Databases from test versions before 1.0 can't be upgraded. The server says so and doesn't touch them.

Servers installed from a copy from before 31 December 2026: the user inside the container has another number
now, and the files have to be given to it. Once, after building the new version and before `docker compose up -d`:

```bash
docker compose stop backend
docker compose run --rm --no-deps --user root --entrypoint sh backend -c 'chown -R avikeep:avikeep /data/storage /data/backups'
```
