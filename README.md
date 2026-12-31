<p align="center">
  <img src="frontend/public/logo.svg" width="88" height="88" alt="">
</p>

<h1 align="center">AVIkeep</h1>

<p align="center">
  A private cloud you run yourself: files, team folders, documents, and a vault<br>
  that not even the administrator can open.
</p>

<p align="center">
  <a href="https://github.com/Weis71/avikeep/actions/workflows/checks.yml"><img src="https://github.com/Weis71/avikeep/actions/workflows/checks.yml/badge.svg?branch=main" alt="Checks"></a>
  <a href="https://github.com/Weis71/avikeep/releases"><img src="https://img.shields.io/badge/version-1.0.0--beta.1-orange" alt="Version 1.0.0-beta.1"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-AGPL--3.0--or--later-blue" alt="Licence: AGPL 3.0 or later"></a>
</p>

<p align="center">
  Made by <a href="https://aviric.com/"><b>AVIRIC</b></a>. Free software, for a company, a team, a school or a family.
</p>

> **This is a beta.** It is tested, but no outside expert has audited its security yet, and it is new. Keep a
> second copy of anything you can't lose. [What it doesn't do yet](#beta-what-to-expect)

![The files of a person in AVIkeep](docs/images/files.png)

## Install

One command. It looks for Docker and offers to install it, downloads AVIkeep and compares its checksum, makes the
secrets, builds and starts the server, and shows the address where you create your account. It asks before it
installs anything outside its own folder. The first time takes 5 to 15 minutes.

**Linux**, in a terminal. The same command is made for macOS too, but [not confirmed there yet](#where-it-runs):

```bash
curl -fsSL https://raw.githubusercontent.com/Weis71/avikeep/main/get.sh | bash
```

**Windows 11**, in PowerShell (no administrator window needed):

```powershell
irm https://raw.githubusercontent.com/Weis71/avikeep/main/get.ps1 | iex
```

It asks who will use AVIkeep. Take the first answer, "only this computer", for yourself or to try it: nothing to
prepare, and nobody else can reach it. For a server that others use, take a Linux machine and one of the other
answers: they set up HTTPS for your own domain or your own network. On Windows there is only "this computer".

You would rather read a script before you run it? [get.sh](get.sh) and [get.ps1](get.ps1) are short, and
[SELF-HOSTING.md](SELF-HOSTING.md#install) also shows the way with `git clone`.

### Where it runs

"Tested" means that the command above was run there on a machine without AVIkeep, that somebody then created an
account and used it in a browser, updated it, and removed it again
([the test](.github/workflows/install.yml)). Ubuntu 26.04, Debian and Fedora ran in a container with the whole system
in it, the others on a machine of their own.

| System | With | Tested |
|---|---|---|
| Ubuntu 22.04, 24.04, 26.04 | Docker, which the command installs | Yes; 24.04 also on ARM64 |
| Debian 12, 13 | Docker, which the command installs | Yes |
| Fedora 45 | Docker, which the command installs | Yes |
| Windows 11 | Docker Desktop, for this computer only | Yes, by hand, on Windows 11 Pro with Docker Desktop already there |
| macOS, Intel and Apple Silicon | Docker Desktop, or Colima | **Not confirmed yet.** Installing it and using it in Chrome worked on macOS 15 with an Intel processor and Colima; a complete test, with an update and uninstalling, has not passed yet. Apple Silicon and Docker Desktop on a Mac were not tested. Tell us how it goes |
| Other Linux systems that [Docker supports](https://docs.docker.com/engine/install/) | Docker | No, but nothing speaks against it |
| Windows 10 | Docker Desktop | No. Microsoft has ended its support for it |
| Windows Server, 32-bit systems | | Not supported |

All of them need a 64-bit processor, 3 GB of free disk space for the program, and about 3 GB of memory that Docker may
use while it builds; running, it needs well under 1 GB. Docker Desktop, for Windows and macOS, is free for personal
use, education and small companies ([its terms](https://www.docker.com/legal/docker-subscription-service-agreement)).

**In the browser**: the complete tests run in Chrome and Edge. In Firefox only the basics were tested: setting up,
signing in, storing and opening a file. Safari is not tested yet.

## Two kinds of storage

A company needs both: files that survive when somebody leaves, and papers that nobody but a few may read.
AVIkeep keeps them apart, and always shows which one you are in.

![The Vault: encrypted in the browser, readable by its owner alone](docs/images/vault.png)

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

## Look after it

The program is in the folder `avikeep` of your home folder. In a terminal or PowerShell, in that folder:

| | |
|---|---|
| Stop, and start again | `docker compose stop` and `docker compose start` |
| Update | the command you installed it with. It makes a backup first |
| A backup, now | `docker compose exec backend ./avikeep backup` (a new one is made every night anyway) |
| See what is wrong | `docker compose logs backend` |

Three things decide whether you get your data back one day:

1. **Keep a copy of `.env`** from that folder in a password manager. It holds the server's key.
2. **Write down the backup key** (Administration → Backups) and **keep the backups on another disk**.
3. **Keep your recovery key**, which you see at your first sign-in. Nobody can make it again.

In the guide:
[configuration](SELF-HOSTING.md#settings) ·
[HTTPS and your own domain](SELF-HOSTING.md#who-can-reach-it-the-four-modes) ·
[backups](SELF-HOSTING.md#backups) ·
[restoring](SELF-HOSTING.md#restoring) ·
[updates](SELF-HOSTING.md#updates) ·
[uninstalling](SELF-HOSTING.md#uninstalling) ·
[when something is wrong](SELF-HOSTING.md#troubleshooting) ·
[the work of an administrator](docs/administration.md)

## Beta: what to expect

- **No outside audit yet.** The code is tested and reviewed, not certified.
- **The server delivers the web page.** Whoever controls the server could deliver a changed page that sends away what
  people type. The encryption protects against a stolen disk, a leaked database and a curious administrator, not
  against an operator who sets out to attack their own people. [docs/threat-model.md](docs/threat-model.md) says
  exactly where it ends.
- **Files in standard storage can be read by the server**, and by administrators with a reason and a trace. That is
  how it is meant. What must stay secret belongs in the Vault.
- **Things can still change** between beta versions. Read [CHANGELOG.md](CHANGELOG.md) before you update. Only the
  latest version gets fixes.
- **Not there yet:** ready-made images (your computer builds them), apps for phones and desktops with sync, inviting
  people by email, calendar and contacts.

Found a security problem? Please [report it privately](SECURITY.md), not as a public issue.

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

The names AVIkeep and AVIRIC and the logo belong to [AVIRIC](https://aviric.com/). The licence gives no rights to them
as trademarks (its section 7e): please give a changed version that you pass on a name and a logo of its own.

The software it is built on, with its licences, is listed in
[frontend/public/licenses.txt](frontend/public/licenses.txt), which the app shows under Settings → About.
