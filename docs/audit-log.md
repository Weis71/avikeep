# The audit log

Every sign-in, every file that was opened, changed, shared or deleted, every
change to people and rules: AVIkeep writes an entry in the same step, so there is
no change without one. Owners, administrators and auditors read it under
**Administration → Audit log**.

- [What is in it](#what-is-in-it)
- [How it is sealed](#how-it-is-sealed)
- [What the check proves](#what-the-check-proves)
- [Checking an export without the server](#checking-an-export-without-the-server)
- [How long it is kept](#how-long-it-is-kept)
- [The format](#the-format)

## What is in it

Who (their address and role at that moment), what, on which file, folder, person or
rule, when, from which network address and with which browser, and whether it worked,
failed or was refused. For what an administrator does while somebody else's files are
open, also under which visit, with the reason they gave.

**Not in it:** passwords, codes and keys; anything from inside the Vault and
confidential spaces, except that a space was made, deleted or found changed, without
its name. A confidential space has a history of its own, which only its managers can
read.

The log says a lot about people. Decide who gets the auditor's role with that in
mind, and tell your people that it exists.

## How it is sealed

- Every entry contains the hash of the one before it, and is signed (Ed25519). A
  signed head names the first and the last entry.
- The signing key is made from `SERVER_KEYS`. It exists only in the running server
  and in `.env`, never in the database.
- The database refuses to change or delete entries, except when the server itself
  removes those that are older than the rules allow.

The server checks the whole log once a day, and whenever somebody presses **Check
now**. If anything is wrong, owners and administrators get a serious alert that says at
which entry.

## What the check proves

That nobody without the server's key changed, removed, inserted or reordered an
entry, not even somebody who can write to the database.

What it can't prove:

- **Somebody with the server's key** (whoever can read `.env`, or takes over the
  running server) can write a new, consistent log.
- **A database that was put back** to an earlier state is consistent too.

Exports kept somewhere else show both. For evidence that has to survive the server,
export the log regularly (**Export → With signatures**) and keep it out of reach of whoever
runs the server. Each export is itself an entry.

## Checking an export without the server

A JSON Lines export ends with the signed head and the public keys. With
[Node.js](https://nodejs.org) 20 or newer:

```bash
node scripts/check-audit-export.mjs audit-2026-12-29.jsonl
```

It names every entry that is not what the server wrote. Note the public key it
prints, once, on paper: whoever invents a whole log signs it with another key. Given
as further arguments, only the keys you noted are accepted:

```bash
node scripts/check-audit-export.mjs audit-2026-12-29.jsonl 'dGj0CSNH…'
```

An export with a filter leaves entries out, so numbers are missing in between; the
script says how many. Every entry that is there can still be checked.

After [changing the server's key](../SELF-HOSTING.md#changing-the-servers-key), new
entries are signed with the new one. The old entries keep their signature and can be
checked as long as the server, or your export, knows the old public key.

## How long it is kept

For ever, unless you set a limit under **Rules** (90 days at least). Then the server
removes older entries once a day, writes down how many and the hash of the last one,
and the rest can still be checked.

How long you must, or may, keep it depends on your contracts and on the law that
applies to you.

## The format

One JSON object per line. `hash` is the SHA-256, in hexadecimal, of a JSON array of
strings, without spaces, in this order:

```
"avikeep-audit-v1", seq, at, actor_id, actor_email, actor_role, action, result,
target_type, target_id, target_label, space_id, visit_id, ip, location, user_agent,
details, prev_hash, key_id
```

- `seq` as a decimal number, `at` in UTC exactly as it stands in the export,
  `details` as the text it is in the export.
- Characters as they are, not escaped, except quotes, backslashes, control
  characters, and U+2028 and U+2029 as `\u2028` and `\u2029`.
- `signature` (base64) is Ed25519 over `avikeep-audit-v1`, a line feed, and `hash`.
- The head is signed the same way, over the JSON array of `"avikeep-audit-head-v1"`,
  `first_seq`, `first_prev`, `last_seq`, `last_hash`, `key_id`.

The code: `backend/internal/audit/audit.go`.
