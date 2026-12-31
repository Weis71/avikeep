# AVIkeep

A private cloud you run yourself, for a company, a team, a school or a family: files, team folders,
documents, and a vault that not even the administrator can open. Free software, made as an alternative to
Nextcloud.

AVIkeep is made by [AVIRIC](https://aviric.com/).

**This is a beta.** It is tested, but no outside expert has audited its security yet. Keep a second copy of
anything you can't lose.

## Two kinds of storage

A company needs both: files that survive when somebody leaves, and papers that nobody but a few may read.
AVIkeep keeps them apart, and always shows which one you are in.

| | **Files** (standard storage) | **Vault** (confidential) |
|---|---|---|
| For | Everyday work: projects, offers, photos | Salaries, contracts, HR papers, bank details, passwords |
| Where it is encrypted | On the server's disk, with the server's key, and on the way | In your browser, before anything is sent |
| Who can open it | Whoever was given access. An administrator too, but only with a written reason, for a limited time, and the person is told | Only its members. No administrator, no master key, no way back for the server |
| Names of files and folders | The server can read them | Encrypted as well |
| Somebody loses their password | An administrator helps, and nothing is lost | They need their recovery key |
| What administrators see | People, access, activity, storage, the audit log | That confidential spaces exist, and how much room they take |

[docs/threat-model.md](docs/threat-model.md) says what this protects against and what it doesn't, also when
the person who runs the server is the attacker.

## What you get

| | |
|---|---|
| **Files** | Folders, search, previews, earlier versions, Trash, favourites, import of a folder or ZIP from another cloud |
| **Sharing** | With people and groups, to view, edit or manage. Team folders that belong to the company. Public links with a password, an end date and a download limit |
| **Vault** | Passwords, notes, keys and two-factor codes behind a PIN the server counts, and confidential spaces shared by a few people. It warns when something was changed or taken out behind your back |
| **Workspace** | Private documents, sheets and slides, end-to-end encrypted and shared with whom you choose. Opens Word, Excel and PowerPoint files |
| **Backup** | Encrypted, versioned copies of a folder of your computer |
| **Administration** | People, groups, rules, alerts, a sealed audit log, storage and health of the server, automatic encrypted backups with a tested way back |
| **Accounts** | Passkeys, two-factor authentication, a recovery key, a list of devices to sign out. Your password never reaches the server |

In English, French, Spanish, German, Italian, Portuguese, Turkish and Russian, light or dark, on a computer
or a phone.

Three things stay off until you turn them on: an AI assistant (with a key of your own, or a model on your
server), editing Office files together with ONLYOFFICE, and email.

## Install it on a server

You need a Linux machine (x86-64 or ARM64) with Docker, a name for it, and about 3 GB of memory for the
first installation.

```bash
git clone https://github.com/Weis71/avikeep.git
cd avikeep
./scripts/install.sh
```

The installer asks a few questions, sets up HTTPS, and prints an address and a one-time code. With them you
create the owner's account. Nobody can sign up by themselves: administrators add people.

- [SELF-HOSTING.md](SELF-HOSTING.md): the choices, backups, updates, and what to do when something is wrong.
- [docs/administration.md](docs/administration.md): people, rules and the everyday work of an administrator.

## Try it on your computer

On Windows, Mac or Linux with Docker Desktop. Only this computer can open it, and its database password is
the example from the template, so don't put real data in it.

```bash
cp .env.example .env
docker compose build backend
docker compose build frontend
docker compose up -d
```

Open <http://avikeep.localhost:8090> in Chrome, Edge or Firefox. The page asks for a one-time code: it is in
the line "Setup code" of `docker compose logs backend`, and changes at every restart until the owner exists.
`docker compose stop` stops the server and keeps your data.

**Never run `docker compose down -v`.** The `-v` deletes the database, the files and the keys.

## Take part

- [CONTRIBUTING.md](CONTRIBUTING.md): how to run, test and change it.
- [docs/architecture.md](docs/architecture.md): how it is built, and why.
- [SECURITY.md](SECURITY.md): how to report a security problem privately.
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md): how we treat each other.
- [CHANGELOG.md](CHANGELOG.md): what changed.

## Licence

Copyright © 2026 AVIRIC and the AVIkeep contributors.

AVIkeep is free software under the [GNU AGPL, version 3 or later](LICENSE). You may use, change and share
it. If you offer a changed version to others over a network, you must offer them its source code too.

The software it is built on, with its licences, is listed in
[frontend/public/licenses.txt](frontend/public/licenses.txt), which the app shows under Settings → About.
