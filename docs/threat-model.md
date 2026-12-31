# What AVIkeep protects against, and what it does not

For whoever decides whether AVIkeep fits, and for security reviewers. Short version:
there are two kinds of storage, and they make different promises.

- [Standard storage and the confidential part](#standard-storage-and-the-confidential-part)
- [Who can open what](#who-can-open-what)
- [What the server knows anyway](#what-the-server-knows-anyway)
- [Passwords, keys and recovery](#passwords-keys-and-recovery)
- [A server that does not play fair](#a-server-that-does-not-play-fair)
- [Known limits](#known-limits)
- [For reviewers: where to look](#for-reviewers-where-to-look)

Nobody outside the project has audited this code yet.

## Standard storage and the confidential part

**Standard storage** is Files: everybody's own files, shared folders and team
folders. The company is in charge. Administrators can open files, with a reason, and
leave traces while they do. The server can read what it stores. On the disk and in
backups the contents are encrypted, so a stolen disk or a leaked bucket is worth
nothing without the server's key.

**The confidential part** is end-to-end encrypted: the keys exist only in people's
browsers. It is

- the **Vault**: a person's passwords, notes and codes, behind a PIN;
- **confidential spaces** in the Vault: files that a named circle of people shares,
  for salaries, HR papers, board matters;
- **private documents** in Workspace, as long as their owner doesn't move them to the
  Office editor;
- **folder backups** of people's computers, and stored **AI conversations**.

Administrators have no key to it, there is no master key, and no command or setting
that opens it. That also means: if everybody who could open something loses their
password *and* their recovery key, it is gone.

## Who can open what

| Somebody who has… | Standard storage | The confidential part |
|---|---|---|
| an ordinary account | what is theirs or was shared with them | the same |
| the administrator's or owner's role | yes, but only as a [visit](administration.md#opening-somebodys-files) with a reason. For personal files the person is told at once, and an owner can switch it off | **no**. They see how many confidential spaces there are and how much room they take |
| a stolen, signed-in browser | what that person can open | private documents, folder backups and AI conversations, yes. The Vault and its spaces need the PIN too, and the server counts wrong ones |
| a person's password and their second factor | everything of that person | everything of that person: with both, one can sign in as them |
| the disk with the files, or the bucket | **no** | **no** |
| a copy of the database | **not the contents**, but names of files and folders, who has access, and the audit log | **no**; only what is listed [below](#what-the-server-knows-anyway) |
| the database *and* `SERVER_KEYS` (`.env`) | yes, together with the files | **no**, with one exception: a short Vault PIN can then be guessed on fast computers in minutes to hours. That opens the Vault and that person's confidential spaces. A longer PIN helps: each digit makes it ten times harder |
| the backups, without the backup key | **no** | **no** |
| the backups and the backup key | yes | **no** |
| control over the running server | yes | **not what is there**, but they can wait: see [below](#a-server-that-does-not-play-fair) |

An administrator could also **reset a member's password and two-factor
authentication** and sign in as them. That opens the person's files in standard
storage without a visit. It can't stay hidden: the person's password stops working,
they get an email, and the audit log has it. It does not open anything confidential:
for that, the old password or the recovery key is needed, and starting over deletes it
and removes the person from every confidential space.

## What the server knows anyway

Encryption hides contents, not that something exists. In the confidential part the
server, and so whoever has its database, can see:

- **Vault:** how many entries of which type (password, note, code…), which of them are
  in the same folder, favourites, sizes and times. Not their names, nor the folders'.
- **Confidential spaces:** who is a member and with which role, when they open it, how
  many things are in it, when something changes, and sizes, rounded up so that they
  give less away. Not the name of the space, nor names, folders, types or real sizes
  of files. The page of a space keeps a history for its managers; entries in it that
  name something are encrypted too.
- **Private documents:** whether it is a text, a sheet or slides, its size and dates,
  who it is shared with. Not its title, text or tags.
- **Folder backups:** how much and when. Not which folder.
- Which address and browser somebody signs in from.

In standard storage it knows everything: names, folders, contents, who opened what.

## Passwords, keys and recovery

- **The password never leaves the browser.** It is turned into two values (PBKDF2,
  600,000 rounds, then HKDF): one signs in, and the server keeps only an argon2id hash
  of it; the other opens the person's key and is never sent. Whoever has the database
  can try passwords against it, slowly. AVIkeep refuses passwords that are easy to
  guess.
- **The account key**, 32 random bytes made in the browser, opens everything of a
  person. The server has it only sealed: under the password, under the recovery key,
  and for passkeys that can do it, under a secret of the passkey. On a device where the
  person stays signed in, a copy lies in the browser's storage until they sign out or
  don't come back for 14 days. The Vault asks for its PIN on top of it.
- **The recovery key** (152 random bits) is made in the browser and shown there. The
  server can check that somebody has it, but not make it again.
- **Two-factor secrets** are sealed with the server's key in the database, and each
  code works only once.
- **The Vault's PIN** never leaves the browser either. The server holds one half of
  what opens the Vault and gives it out only for the right PIN; it rests after the
  fifth wrong one and is switched off after the tenth. Obvious PINs are refused.
- **What the browser finds changed, it says.** The list of what is in the Vault and in
  each confidential space is signed by the people who changed it. If the server, or
  somebody in its database, removes, swaps or rolls back something, the page says so and
  repairs nothing by itself.

## A server that does not play fair

End-to-end encryption in a web app has a limit that no web app can get around: **the
page itself comes from the server.** Whoever controls the server can deliver a changed
page that sends away what a person types or opens. They get nothing that is already
there without people coming back, but they get it from people who do.

They can also:

- **hand out false keys** to somebody who adds a person to a confidential space or
  shares a document, and so get in between. This is what the **security number** is for:
  two people who compare it once, by phone or in person, would notice. Afterwards their
  browsers remember the keys, and warn when they change.
- **hold things back**, or show an old state to a device that has never seen a newer
  one. A device that has notices.
- **see who, when and how much**, as listed above.
- **delete.** Nothing protects against that but backups out of their reach.

So choose who runs the server, and who can read `.env`, as carefully as you would choose
who gets the keys to the building. AVIkeep makes sure that a stolen disk, a leaked
database or backup, and a curious administrator are not enough.

## Known limits

- **Nothing is wiped from readable places by moving it.** A file that was in Files and
  is then put into a confidential space was readable before: delete the original for
  good, and remember that server backups keep it until they expire. Contents deleted for
  good lose their key at once and leave the disk about ten minutes later.
- **The Office editor** (ONLYOFFICE) works on the server. A document has to be moved
  there on purpose, is readable to the server from then on, and the editor keeps
  working copies for up to a day. The editor is another maker's program, so the
  browser is told to keep it apart from AVIkeep's own page: it can't read keys or act
  as the person using it. Macros and plugins are switched off.
- **The AI assistant** sends what it is shown to the AI service that was chosen. Services
  of other companies are off until an owner allows them. It can't read the Vault or
  confidential spaces.
- **Email** is not encrypted. Messages from the server name people and files as little as
  possible, and never contain keys or passwords, except the one-time code that confirms a
  new address.
- **While something is open** it can be read by malware on that computer and by browser
  extensions that may read pages. Locks shorten that time; they can't prevent it.
- **Sizes and times** can say a lot. A salary file that grows on the first of each month
  is still a pattern.
- **A lost confidential space can't be brought back.** Name two managers.

## For reviewers: where to look

| | |
|---|---|
| Password and account key | `frontend/src/utils/{password,accountKey,signIn,recoveryKey}.ts`, `backend/internal/auth/derive.go` |
| Sessions, who may do what | `backend/internal/middleware/{access,crosssite,security}.go`, `internal/db/sessions.go`, `internal/company/{roles,policy}.go` |
| Access to files | `own_role` and `open_visit` in `backend/migrations/001_init.sql`, `internal/db/{spaces,items,grants}.go` |
| Contents at rest | `internal/{blob,keyring,storage}` |
| Vault | `frontend/src/utils/{vaultCrypto,vaultPin,vaultManifest}.ts`, `internal/vaultlock`, `internal/db/vault_lock.go` |
| Confidential spaces | `internal/confidential`, `internal/db/vault_{spaces,contents}.go`, `frontend/src/{utils,services}/spaces/` |
| Private documents | `frontend/src/utils/workspace/{envelope,grant,identity,fingerprint}.ts` |
| Audit log | `internal/audit`, [audit-log.md](audit-log.md) |
| Server backups | `internal/backup` |
| The page's own policy | `Content-Security-Policy` in `frontend/nginx.conf` |

How it fits together: [architecture.md](architecture.md). Found something? See
[SECURITY.md](../SECURITY.md).
