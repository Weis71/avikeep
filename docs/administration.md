# Running an AVIkeep server: the details

[SELF-HOSTING.md](../SELF-HOSTING.md) covers installing, backups, restoring and
updates. This page is for the days after: people, team folders, rules, and what
to do when somebody can't get in.

Commands are for the folder you installed in. `docker compose` finds the right
stack there because the installer wrote `COMPOSE_FILE` into `.env`.

- [Who may do what](#who-may-do-what)
- [People](#people)
- [Team folders and groups](#team-folders-and-groups)
- [Opening somebody's files](#opening-somebodys-files)
- [The Vault and confidential spaces](#the-vault-and-confidential-spaces)
- [Rules](#rules)
- [Helping somebody who can't get in](#helping-somebody-who-cant-get-in)
- [Alerts and the audit log](#alerts-and-the-audit-log)
- [Rate limits and the sign-in lock](#rate-limits-and-the-sign-in-lock)
- [Visitors' addresses and proxies](#visitors-addresses-and-proxies)
- [The database's tables](#the-databases-tables)

## Who may do what

Everybody has one role:

| | Member | Auditor | Administrator | Owner |
|---|---|---|---|---|
| Own files, Vault, documents; what is shared with them | yes | yes | yes | yes |
| See people, team folders, links, rules, alerts, the audit log | | yes | yes | yes |
| Add, suspend and help members; groups; team folders; links; alerts; announcements | | | yes | yes |
| Change the rules | | | yes, but not whether administrators may open personal files | yes |
| Open somebody's files, with a reason | | | yes | yes |
| Manage administrators, auditors and owners | | | | yes |
| Backups, maintenance, the company's name | | | | yes |
| Commands on the server | whoever has a terminal there | | | |

Owners, administrators and auditors need two-factor authentication, and are
signed out after 20 minutes without use. Before something serious (deleting an
account, opening files, showing the backup key) they enter their password again.

Have two owners. The last one can't be removed.

## People

**Administration → People → Add person.** Name, email address, role, and how much
they may store. The first password is made in your browser and shown once. Give it
to them privately; it works for 7 days and only until they have chosen their own.
At their first sign-in they choose a password and save a recovery key, so nobody
else ever knew the password that opens their things.

**Suspending** signs a person out everywhere and keeps everything. For somebody on
leave, or while something is looked into.

**Deleting** asks what happens to their files: they go to a new team folder with
the manager you name, or are deleted. The Vault, private documents and folder
backups of that person are deleted either way, because only they could open them.
The page says when a confidential space would lose its last member or its last
manager: settle that with its members first.

Before somebody leaves, ask them to move what the company needs out of their Vault
and their private documents. Afterwards nobody can.

## Team folders and groups

What belongs to the company belongs in a **team folder**, not in somebody's own
files: it stays when people leave, has a storage limit of its own, and is looked
after by its managers. Administrators make team folders and name the managers; the
managers decide who may view, edit or manage.

An administrator is not a member of a team folder just because they made it, and
can't let themselves in: only through [a visit](#opening-somebodys-files), which is
recorded.

**Groups** save work: give a group access once, and people come and go in the group.

## Opening somebody's files

Sometimes somebody has to: a colleague is ill and an offer is due. On the person's
page, or at the team folder, choose **Open files**, and say why and for how long (5
minutes to 8 hours).

- The person is told at once, with your name and the reason. (With a team folder,
  nobody is told; it is only recorded.)
- You can open and download, not change or delete.
- Everything you open is in the audit log, under this visit.
- It ends by itself, when you close it, and when you sign out.

An owner can switch this off for personal files altogether (**Rules → Privacy**).
Then open visits end at once, and people can rely on it.

This never opens the Vault, confidential spaces, private documents or folder
backups. No setting and no command does.

## The Vault and confidential spaces

For salaries, HR papers, contracts, board minutes. Whoever creates a **confidential
space** (in the Vault) decides who gets in. What administrators see: how many
spaces there are and how much room they take, on the overview; and, on a person's
page, how many spaces would lose their last member or manager with them. Not the
names, not who is in which.

Tell your people two things:

1. **Name two managers** in every space. If the only one loses their account,
   nobody can let people in any more; if all members lose theirs, what is in it is
   gone. There is no way back, on purpose.
2. **Compare the security number** the first time, by phone or in person. It proves
   that nobody stands in between, not even whoever runs this server.

To put a file from Files into a confidential space: download it, upload it into
the space, then delete the original for good. Readable copies stay in the server's
backups until those are too old and removed.

Who may create confidential spaces, and how much room each may take:
**Administration → Rules**.

## Rules

**Administration → Rules** hold for everybody at once: whether everybody needs
two-factor authentication, when people are signed out, from which networks they may
come in, public links (allowed, only after approval, or off; passwords; how long),
AI from other companies, storage, how long the Trash and old versions stay, and how
long the audit log is kept.

### Locked out by a network rule

The rule holds for owners too. If the office's address changed and nobody can get
in, remove it on the server; this leaves no entry in the audit log, so write it
down:

```bash
docker compose exec -T postgres psql -U avikeep -d avikeep -c "UPDATE company SET ip_allowlist = '{}'"
docker compose restart backend
```

## Helping somebody who can't get in

### Forgot their password

With the recovery key they do it themselves: **Forgot password?** on the sign-in
page. Nothing is lost.

Without it, open the person under **People** and choose **Reset password**. They
get a new first password. Their files are all still there. What only their old
password or recovery key could open is not: at the next sign-in they are asked for
one of the two, and can decide to **start over**, which deletes their Vault, private
documents, saved AI conversations and folder backups. Tell them to look for the
recovery key first; a passkey or a device where they are still signed in helps too.

### Lost their phone

They sign in with a backup code or a passkey and set up the new phone. Without
either, **Lost your phone and your backup codes?** on the sign-in page needs their
password and their recovery key. If that is not possible, open the person under
**People** and choose **Reset two-factor authentication**. Make sure first that it is really them
asking: afterwards the password alone signs them in until they set it up again.

### Is locked out after wrong passwords

It ends by itself after 15 minutes: see
[the sign-in lock](#rate-limits-and-the-sign-in-lock).

### Can't confirm a new email address

This locks nobody out: until the code sent to the new address is entered, the old
one signs in. If the server sends no email, the code is in its log for 10 minutes:

```bash
docker compose logs --since 15m backend | grep -A 6 'EMAIL-DEV'
```

Give it to the person themselves and to nobody else.

### The only owner can't sign in

Whoever can run commands in the folder of the installation can help. Neither
command opens anything encrypted, and both leave an entry in the audit log.

**The phone and the backup codes are lost, the password is known:**

```bash
docker compose exec backend ./avikeep reset-2fa you@example.org
```

**The password is lost.** This makes another owner and prints a first password,
once:

```bash
docker compose exec backend ./avikeep add-owner new@example.org "Your Name"
```

Sign in with it, and reset the old account's password under **People**.

## Alerts and the audit log

**Alerts** are for what somebody should look at: many failed sign-ins, a passkey
that may have been copied, somebody guessing Vault PINs, a Vault that was changed
behind its owner's back, a full disk, a failed backup, damaged files, an audit log
that is not intact. Serious ones go to owners and administrators by email.

The **audit log** has every sign-in, every file that was opened, changed, shared or
deleted, every change to people and rules. Nobody can change it in the app, and
changes in the database are noticed: [audit-log.md](audit-log.md) explains how it is
sealed, how to check an export without this server, and how long it is kept.

## Rate limits and the sign-in lock

What limits guessing is counted in the database, so a restart resets nothing.

- **Request limits** count per signed-in person, and per address where nobody is
  signed in. `RATE_LIMIT_RPS` and `RATE_LIMIT_BURST` are what one person may ask
  for; from one address may come twenty times as much, since a whole office can
  share one. Single routes have stricter limits of their own
  (`backend/internal/api/routes.go`). A refused request gets `429` with a
  `Retry-After` header.
- **Sign-in lock:** ten wrong passwords in a row lock an account, and ten from one
  address lock that address, for 15 minutes. At 5 the account's owner gets one
  warning email; with Cloudflare Turnstile set up, a check has to be passed from the
  third on. Where a person signed in during the last 30 days, only their own ten
  tries from there count: neither a stranger nor a colleague behind the same address
  can lock them out. Failures are forgotten 30 minutes after the last one.
- **The Vault's PIN** has a counter of its own: from the fifth wrong one on it rests
  1, 2, 4, 8 and 16 minutes, and the tenth switches it off until the person sets a
  new one with their password.
- **When the database cannot answer**, requests are refused, never let through:
  `503` with the code `RATE_LIMIT_UNAVAILABLE` or `LOGIN_UNAVAILABLE`.
- **Unlocking by hand** (a mistake, and 15 minutes is too long). Put a visitor's
  address in `who` to unlock an address:

  ```bash
  docker compose exec -T postgres psql -U avikeep -d avikeep -v ON_ERROR_STOP=1 -v who=person@example.org <<'SQL'
  DELETE FROM login_failures WHERE key = lower(:'who') OR key LIKE lower(:'who') || ' %' OR key LIKE '% ' || lower(:'who');
  SQL
  ```

## Visitors' addresses and proxies

The address the backend attributes a request to decides sign-in lockouts, rate
limits, the network rule and what the audit log records, so a visitor be able to choose it (`backend/internal/middleware/clientip.go`):

- `X-Forwarded-For` and `X-Real-IP` are read **only** when the request's direct
  peer is in `TRUSTED_PROXIES`. `X-Forwarded-For` is read from the right,
  skipping trusted proxies; entries a visitor wrote are never reached.
- No platform header (`CF-Connecting-IP`, `True-Client-IP`, ...) is believed.
- `0.0.0.0/0` or `::/0` in `TRUSTED_PROXIES` stops the backend from starting.
  `TRUSTED_PROXIES=none` trusts no proxy at all.

| Setup | How the address arrives |
|---|---|
| A real server (`docker-compose.selfhost.yml`) | Caddy writes the address it saw into `X-Real-IP`, replacing whatever the visitor sent. nginx passes that and Caddy's own address on, and the backend trusts only the stack's own network. |
| Your own proxy in front (`behind-proxy`) | Caddy believes your proxy's `X-Forwarded-For` when the request comes from `AVIKEEP_PROXY_RANGES`, and reads it from the right. |
| Development (`docker-compose.yml`) | nginx is opened directly on another port, where it drops those headers and sends the connecting address alone. |
| The Vite development server | `frontend/vite.config.ts` sends the browser's own socket address. |

Every container on a trusted network can set these headers, so keep only your
own services on the network the backend trusts.

## The database's tables

Every file in `backend/migrations/` is compiled into the backend. At every start,
before it serves anything, the backend takes a lock, reads which files the database
has had, applies the missing ones, each in its own transaction, and logs
`[migrate] schema ready`. If one fails it is rolled back completely, the backend
says which one and why, and **does not start**. A database that is newer than the
backend, or whose files were changed later, is refused as well.

`DB_MIGRATE=check` in `.env` changes nothing and refuses to start when something is
missing, for places where a person applies such changes.

**Adding one:** the next number, `backend/migrations/0NN_lower_snake.sql`, without
`BEGIN`/`COMMIT` or `CREATE INDEX CONCURRENTLY`. `go test ./internal/db/` fails when
a file breaks a rule.
