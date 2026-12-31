# Self-hosting AVIkeep

Your own AVIkeep server: a private cloud for yourself on one computer, or for
you and the people you add on a server. One command installs it. You open a
setup page, enter a one-time code, and create the owner's account. Nobody can
sign up by themselves; administrators add people.

- [What you need](#what-you-need)
- [Install](#install)
- [Who can reach it: the four modes](#who-can-reach-it-the-four-modes)
- [The first sign-in](#the-first-sign-in)
- [Your data](#your-data)
- [The secrets](#the-secrets)
- [Backups](#backups)
- [Restoring](#restoring)
- [Watching the server](#watching-the-server)
- [Updates](#updates)
- [Uninstalling](#uninstalling)
- [Everyday commands](#everyday-commands)
- [Changing the server's key](#changing-the-servers-key)
- [Settings](#settings)
- [Optional services](#optional-services)
- [Limits you should know](#limits-you-should-know)
- [Troubleshooting](#troubleshooting)

People, groups, rules and the audit log: [docs/administration.md](docs/administration.md).
What the encryption protects against, and what it does not:
[docs/threat-model.md](docs/threat-model.md).

## What you need

- A computer with a 64-bit processor (x86-64 or ARM64). **For other people and
  devices: a Linux machine** that stays on, such as a small VPS or a home
  server. For yourself alone: your own computer with Linux or Windows 11 will do;
  macOS is not confirmed yet. [README.md](README.md#where-it-runs) says which systems were tested.
- Memory: the running server needs well under 1 GB, but building its images
  needs about 3 GB, memory and swap together: the Go compiler alone peaks at
  about 2.5 GB. With less on Linux, add swap first (the installer stops and
  says so):

  ```bash
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
  sudo mkswap /swapfile && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
  ```

  Docker Desktop has a memory setting of its own (Settings, Resources; on
  Windows with WSL 2 it is
  [WSL's](https://learn.microsoft.com/windows/wsl/wsl-config), usually half of
  the computer's memory).
- Docker with the Compose plugin (`docker compose version` must work). If it is
  missing, the command below offers to install it: on Linux with
  [Docker's own script](https://docs.docker.com/engine/install/), on Windows
  Docker Desktop with winget, on macOS Docker Desktop with Homebrew.
- Disk: about 3 GB for the images, plus room for your files.
- For a server that other devices use, a name. Browsers only allow the
  encryption and passkeys AVIkeep relies on over HTTPS, at a name, not an IP
  address:
  - a domain you own pointing at the server (`cloud.example.org`), or
  - on a home or office network, a local name (`cloud.home.arpa`) that your
    router's DNS, or each device's hosts file, points at the server.

## Install

Linux, and macOS (not confirmed there yet), in a terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/Weis71/avikeep/main/get.sh | bash
```

Windows 11, in PowerShell:

```powershell
irm https://raw.githubusercontent.com/Weis71/avikeep/main/get.ps1 | iex
```

This:

1. looks for Docker, and offers to install it if it is missing. Nothing outside
   AVIkeep's own folder is installed without asking;
2. downloads the release, compares its SHA-256 checksum, and unpacks it into the
   folder `avikeep` of your home folder;
3. checks that the ports are free, and that there is disk space and memory for
   the build;
4. asks how people will reach the server (the four modes below), its name, and
   where to keep the files (`--files-dir`) and the backups (`--backup-dir`):
   folders you choose, or Docker volumes. **Put the backups on another disk than
   the files** if there is one. For this computer only, and on Windows, it asks
   nothing;
5. writes `.env` with new secrets, readable only by you;
6. builds and starts the server (the first time takes several minutes);
7. prints the setup link and a one-time code, for example:

```
    Create your account, the owner of this server:

      https://cloud.example.org/setup

      Setup code:  7KQ2M-XR4TD-9HFWN-C3VJP
```

Open the link, enter the code and create the owner's account. The code works
until that account exists. It changes every time the server restarts; run the
command again to see the current one. That never changes your secrets, and it
neither rebuilds nor restarts a server that is up to date and running.

If Docker needs `sudo` on your machine, the script uses it, and says so. Then put
`sudo` in front of the `docker compose` commands in this guide too. It adds nobody
to the `docker` group, because whoever is in it is as good as root.

**Without questions** (scripts, provisioning tools):

```bash
curl -fsSL https://raw.githubusercontent.com/Weis71/avikeep/main/get.sh | bash -s -- \
  --yes --install-docker --https letsencrypt --domain cloud.example.org --email you@example.org
```

`--dir` chooses another folder; every other option goes on to
`scripts/install.sh`, whose `--help` lists them. On Windows the options are
variables, set before the command: `$env:AVIKEEP_DIR`, `$env:AVIKEEP_PORT`, and
`$env:AVIKEEP_YES = '1'`.

**With git**, on Linux and macOS, if you want to read or change the code first, or
follow it between releases:

```bash
git clone https://github.com/Weis71/avikeep.git
cd avikeep
./scripts/install.sh
```

## Who can reach it: the four modes

Caddy, in front of everything, is the only part of the server with open ports.
It works in one of four ways.

### `local`: this computer only

For yourself, or to try AVIkeep. It is at `http://localhost:8420`, and the port
is open to this computer alone: other devices on your network can't reach it.
What you send never leaves the computer, so there is no certificate and none is
needed; browsers treat this address like HTTPS. Everybody who can sign in to this
computer can open the page, but not your account. Browsers don't separate the
programs behind one name, so another web program on this computer that you also
open at `localhost` gets AVIkeep's sign-in cookie along with its own: open only
ones you trust in the same browser.

AVIkeep runs while Docker runs. `--http-port` takes another port. If you later
want to use it from other devices, install it on a Linux machine in one of the
modes below and [restore a backup](#restoring) there.

### `letsencrypt`: a public domain

For a server reachable from the internet. Caddy gets a free certificate from
Let's Encrypt and renews it by itself.

- The domain's DNS record (A, and AAAA if you have IPv6) points at the server.
- Ports 80 and 443 are open to the internet, also in any firewall in front of
  the server: Let's Encrypt checks the domain through them. Plain HTTP is then
  redirected to HTTPS.
- The email you give is your contact at Let's Encrypt.

### `local-ca`: a home or office network

For a server only your own network reaches, with no public domain. Caddy runs
its own small certificate authority and signs the server's certificate. Each
device trusts that authority once:

1. The installer copies the authority's certificate to
   `selfhost/avikeep-root-ca.crt` and prints its SHA-256 fingerprint.
2. Make the server's name resolve to its address on your network: a DNS entry
   on your router, or a line in each device's hosts file
   (`192.168.1.20  cloud.home.arpa`).
3. Install `avikeep-root-ca.crt` on each device as a trusted root certificate,
   after checking its fingerprint:
   - **Windows**: double-click the file → Install Certificate → Local Machine →
     "Trusted Root Certification Authorities".
   - **macOS**: open the file in Keychain Access, in the System keychain; open
     it again and set "When using this certificate" to Always Trust.
   - **iPhone, iPad**: send the file to the device, install the profile
     (Settings → Profile Downloaded), then turn it on under Settings → General
     → About → Certificate Trust Settings.
   - **Android**: Settings → Security → Encryption & credentials → Install a
     certificate → CA certificate.
   - **Linux**: copy it to `/usr/local/share/ca-certificates/avikeep.crt` and run
     `sudo update-ca-certificates`.
   - **Firefox** keeps its own list: Settings → Privacy & Security →
     Certificates → View Certificates → Authorities → Import.

The authority lives in the `caddy_data` volume, which AVIkeep's own backups do
not contain. Keep a copy of it: if it is lost, Caddy makes a new one and every
device has to trust the new one.

```bash
docker run --rm -v avikeep_caddy_data:/data:ro -v "$PWD":/out alpine tar -czf /out/caddy-data.tar.gz -C /data .
```

### `behind-proxy`: your own reverse proxy

If a proxy you already run (Traefik, nginx, HAProxy, a load balancer) handles
HTTPS, Caddy serves plain HTTP on one port (8080 by default) for it. Your proxy
must:

- serve `https://<your domain>` and forward to that port, keeping the `Host`
  header and setting `X-Forwarded-For` and `X-Forwarded-Proto` (most do by
  default);
- pass WebSocket upgrades (the app's live updates use `/api/ws`).

Caddy believes your proxy's `X-Forwarded-For` only when the request comes from
a private network address. If your proxy connects from a public address, list
it in `.env` as `AVIKEEP_PROXY_RANGES` (space-separated). If the proxy runs on
the same machine, set `AVIKEEP_BIND=127.0.0.1` so the port is not reachable from
elsewhere.

An nginx example:

```nginx
server {
    listen 443 ssl;
    server_name cloud.example.org;
    # ssl_certificate ... ;
    client_max_body_size 0;
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 3600s;
        proxy_request_buffering off;
    }
}
```

## The first sign-in

After the setup page, sign in with the owner's account. AVIkeep then:

1. shows your **recovery key**, made in your browser. Keep it somewhere safe,
   away from this server, then type it in once. If you forget your password it
   is the only way back to what only you can decrypt: the Vault, private
   documents and folder backups. Nobody can make it again, the server included.
2. asks you to set up **two-factor authentication** with an authenticator app,
   and to save 10 backup codes. Owners, administrators and auditors need it.

Then open **Administration**:

1. **Backups**: write down the backup key, and check when backups run.
2. **People**: add your colleagues. Each gets a first password that is shown to
   you once and works for 7 days. They choose their own at their first sign-in,
   so nobody else ever knows the password that opens their things.
3. Make a second owner, so that one can help the other. If the only owner can't
   sign in any more, whoever can open a terminal on the server can
   [help](docs/administration.md#the-only-owner-cant-sign-in).

## Your data

Everything lives in Docker volumes of the `avikeep` project, or in the folders
you chose:

| Where | What is in it |
|---|---|
| `avikeep_postgres_data` | The database: accounts, the folder tree, who has access, the audit log, everything from the Vault in encrypted form |
| `avikeep_storage`, or `AVIKEEP_FILES_DIR` | What is in the files. Each content has a key of its own, sealed with the server's key; what comes from the Vault was already encrypted in the browser |
| `avikeep_backups`, or `BACKUP_DIR` | The automatic backups, encrypted with the backup key |
| `avikeep_caddy_data` | Certificates, and in the `local-ca` mode the certificate authority |

On a standard Linux install the volumes are under `/var/lib/docker/volumes/`. A
folder you chose belongs to the user the server runs as inside its container,
number 10001; only that user and root can open it. On macOS and Windows everything
is inside Docker's own virtual machine.

The files are useless without the database, and both without `SERVER_KEYS`.

**Never run `docker compose down -v`**, except to
[uninstall](#uninstalling). The `-v` deletes these volumes.

## The secrets

`.env` holds this server's secrets. Keep a copy in a password manager or an
offline place, away from the server **and away from the backups**:

| Secret | If it is lost |
|---|---|
| `SERVER_KEYS` | **The files, the two-factor secrets and the Vault's PINs can't be read any more.** With a backup and the backup key everything comes back, because a restore gives the files new keys |
| The backup key (shown under Administration, Backups; not in `.env`) | The backups can't be opened. While the server runs, an owner can look at the key or make a new one |
| `DB_PASSWORD` | Nothing is lost: set a new one in the database (`docker compose exec postgres psql -U avikeep -c "ALTER USER avikeep PASSWORD '<new>'"`) and in `.env`, then `docker compose up -d` |
| `ONLYOFFICE_JWT_SECRET` | Nothing is lost: set a new one, then `docker compose up -d` |

Every secret can also come from a file: `DB_PASSWORD_FILE=/run/secrets/db`
instead of `DB_PASSWORD=`.

## Backups

AVIkeep backs itself up every night, the database and the files together. The
first backup is made a few minutes after the owner exists. **Administration →
Backups** shows each one, when they run, how many are kept (days, weeks,
months), and a warning when one failed or is overdue; owners also get an email.
Before a backup counts, it is read back and compared.

What you have to do yourself:

1. **Write down the backup key**: Administration → Backups → "Show the key". It
   looks like `BACK-XXXX-…`. Without it nobody can restore a backup, on a new
   machine least of all.
2. **Keep a copy of `.env`.** It is in no backup.
3. **Get the backups off this machine.** A backup on the server's own disk dies
   with that disk, and the page warns you as long as they are there. Either:
   - choose a folder on another disk or a mounted network drive (`BACKUP_DIR`),
   - or a bucket at any S3 provider: `BACKUP_PROVIDER=s3` and the
     `BACKUP_S3_…` settings in `.env`,
   - or copy them somewhere else yourself, a folder with `rclone`, `restic` or
     `rsync`, a Docker volume (as on Windows) with
     `docker compose cp backend:/data/backups ./avikeep-backups`. What is in them
     is encrypted.

Whoever can read the place where the backups are, but has no key, sees how many
there are, when they were made and how large they are.

By hand, for example before an update:

```bash
docker compose exec backend ./avikeep backup          # one more backup, now
docker compose exec backend ./avikeep backups         # which there are
docker compose exec backend ./avikeep check-backup    # read the newest one completely
```

## Restoring

Rehearse it once before you need it, on another machine: it is the only proof
that your backups, the backup key and your notes are complete.

A backup goes into an **empty** server: a new one, or this one after its
database is gone. Nothing that exists is ever overwritten.

1. Install AVIkeep as above, but **don't create an account**. New `SERVER_KEYS`
   are fine: the files get new keys.
2. Stop the server, and give it the backups. If they are in a folder or a bucket,
   set `BACKUP_DIR` (or the S3 settings) in `.env`. If you copied them out of a
   volume, copy them back:

   ```bash
   docker compose stop backend
   docker compose cp ./avikeep-backups/. backend:/data/backups
   docker compose run --rm --no-deps --user root --entrypoint chown backend -R avikeep:avikeep /data/backups
   ```
3. Restore. The command asks for the backup key:

   ```bash
   docker compose run --rm backend ./avikeep backups
   docker compose run --rm backend ./avikeep restore          # the newest
   docker compose run --rm backend ./avikeep restore <name>   # or this one
   ```
4. Start it: `docker compose up -d`. Everybody signs in as before.

After a restore, the Vault and confidential spaces say that their contents are
**older than before**. That is true, and it is the same warning that would show
up if somebody secretly put old data in place. Each person confirms it once.

The key can also come from the environment (`BACKUP_KEY`) or a file
(`BACKUP_KEY_FILE`), for a restore without questions.

## Watching the server

- **Administration → Overview, Alerts and Server status** show the disk, the database,
  mail, backups and unusual sign-ins. Owners and administrators get an email
  about the serious ones, once email is set up.
- **The disk.** AVIkeep keeps a reserve free (a twentieth of the disk, between
  512 MB and 5 GB). It warns well before, and refuses uploads when the reserve
  is reached, so that a full disk never damages the database.
- **From outside.** The server can't tell you that it is off. Let another machine
  or a service ask for `https://<your server>/api/health` every few minutes: it
  answers `200` when the server works, and says nothing about it otherwise.

## Updates

Run the command you installed it with once more. If there is a newer version, it
asks, makes a backup, replaces the program's files, builds and starts it. Your
settings, your data and files of your own in the folder stay. If the backup or the
build fails, the old version goes on running. Read [CHANGELOG.md](CHANGELOG.md)
first; the server brings the database up to date itself when it starts, and there
is no way back to the older version except through that backup.

If you chose another folder, say so again (`--dir`, or `$env:AVIKEEP_DIR`).

**Once a month, also without a new version**, fetch the latest base images with
their security fixes. With a `git clone`, this is the update as well:

```bash
cd /path/to/avikeep
docker compose exec backend ./avikeep backup
git pull        # only with a git clone
for s in backend frontend caddy; do docker compose build --pull "$s"; done
docker compose up -d
```

In PowerShell, the third line is
`foreach ($s in 'backend','frontend','caddy') { docker compose build --pull $s }`.
One image at a time: built together, their memory needs add up.

## Uninstalling

In AVIkeep's folder. The first command removes the program and **keeps your data**;
installing again with the same `.env` brings everything back:

```bash
docker compose down --rmi local
```

This one **deletes everything for good**: accounts, files, the Vault, and the
backups, if they are in a Docker volume. Nobody can bring it back.

```bash
docker compose down -v --rmi local
```

Then delete the folder `avikeep`, and the folders for files and backups if you chose
some. Docker itself stays: remove it like any other program if you don't need it
any more.

## Everyday commands

From the folder you installed in:

| | |
|---|---|
| `docker compose ps` | what runs, and its health |
| `docker compose logs -f backend` | the server's log |
| `docker compose logs -f caddy` | HTTPS and certificates |
| `docker compose restart backend` | restart the server |
| `docker compose down` | stop everything (the volumes stay) |
| `docker compose up -d` | start again |
| the command you installed it with | the same, and shows the setup code if setup is not done |

The server's own commands: `docker compose exec backend ./avikeep <command>`

| Command | |
|---|---|
| `help` | all of them, explained |
| `add-owner <address> <name>` | one more owner, when nobody can sign in |
| `reset-2fa <address>` | switches somebody's two-factor authentication off |
| `backup`, `backups`, `check-backup [<name>]` | see [Backups](#backups) |
| `backup-key [--new]` | shows the backup key, or makes a new one |
| `restore [<name>]` | see [Restoring](#restoring) |
| `check-storage [--repair] [--remove-unused]` | reads every file; `--repair` takes damaged ones back from the backups |
| `new-key`, `rotate-keys` | see [Changing the server's key](#changing-the-servers-key) |
| `version` | |

They end with 0 when all is well, 1 when something failed, 2 for a wrong use and
3 when a check found damage, so a script can tell.

## Changing the server's key

When somebody who could read `.env` leaves, or once a year:

1. Make a key: `docker compose exec backend ./avikeep new-key`
2. In `.env`, put it **in front** of the old one, with a comma between them:
   `SERVER_KEYS=<new>,<old>`
3. `docker compose up -d`, then
   `docker compose exec backend ./avikeep rotate-keys`. It seals everything with
   the new key; the files themselves are not written again.
4. When it says that nothing uses the old key any more, remove the old one from
   `.env`, and `docker compose up -d` again. **Keep a copy of the old key** as
   long as you keep audit entries from its time: it is what proves that nobody
   changed them.

This does not take back what somebody already copied. If you think that the
server itself was broken into, install a new one and restore a backup.

## Settings

The installer writes them to `.env`, with a comment on each. The ones you
might change:

| Setting | |
|---|---|
| `AVIKEEP_HTTPS_MODE` | `local`, `letsencrypt`, `local-ca` or `behind-proxy` |
| `AVIKEEP_DOMAIN` | the server's name. Changing it means changing `APP_URL`, `FRONTEND_ORIGIN`, `WEBAUTHN_RP_ID` and `WEBAUTHN_RP_ORIGINS` too, and passkeys made under the old name stop working |
| `AVIKEEP_HTTP_PORT`, `AVIKEEP_HTTPS_PORT` | the published ports; a non-standard HTTPS port must also appear in `APP_URL`, `FRONTEND_ORIGIN` and `WEBAUTHN_RP_ORIGINS` |
| `AVIKEEP_BIND` | the address the ports are published on (`0.0.0.0`: all) |
| `AVIKEEP_PROXY_RANGES` | `behind-proxy` only: your proxy's addresses, if not private |
| `AVIKEEP_SUBNET` | the stack's internal network; change it only if Docker reports an overlap |
| `AVIKEEP_FILES_DIR`, `BACKUP_DIR` | the folders for the files and the backups; empty: a volume. To move one: `docker compose stop backend`, copy it with its owner (`cp -a`), set this, then run `./scripts/install.sh` again |
| `MAX_UPLOAD_SIZE` | the largest file, in bytes (10 GiB) |
| `PLACES_DIR` | see [Where people sign in from](#optional-services) |
| `RATE_LIMIT_RPS`, `RATE_LIMIT_BURST` | requests per second for one signed-in person, and how many at once (10 and 40). From one address, which a whole office can share, twenty times as many are allowed |

After a change: `docker compose up -d`. How much each person may store, how long
the Trash and old versions stay, public links, allowed networks and the rest are
in the app: **Administration → Rules**.

How the visitor's address reaches the server matters, because sign-in locks,
rate limits, network rules and the audit log rely on it. Caddy records the
address that connected to it (or, in `behind-proxy`, the one your proxy
reports). The backend believes forwarded addresses only from the stack's own
network, so a visitor cannot pass off a made-up address.

## Optional services

Off unless you turn them on in `.env`, then `docker compose up -d`:

- **Email.** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`,
  `SMTP_SECURITY` (`starttls`, `tls`) and `MAIL_FROM_ADDRESS`; any mailbox that
  speaks SMTP will do. Or the service Resend, with `EMAIL_API_KEY`. Test it under
  Administration → Server status. Without email nobody is warned about a strange
  sign-in, and changing one's address needs an administrator to read the code
  from the log. Recommended.
- **Editing Office files together (ONLYOFFICE).** Set `ONLYOFFICE_JWT_SECRET` to a
  long random value (`openssl rand -base64 36`) and add `onlyoffice` to
  `COMPOSE_PROFILES`. It needs about 2 GB of memory more, and may take 4 GB at
  most (`ONLYOFFICE_MEMORY`). A document opened this way is no longer end-to-end
  encrypted: this server can read it. The owner of the document is asked first.
  What people write is saved every two minutes, and when the last of them leaves.
- **An AI model on this server.** Add `ai` to `COMPOSE_PROFILES`, set
  `OLLAMA_BASE_URL=http://avikeep-ollama:11434` and `AI_LOCAL_MODELS`, start, then
  download the model once:
  `docker compose exec ollama ollama pull qwen2.5:3b-instruct-q4_K_M`.
- **AI from Anthropic, OpenAI or Google**, with a key of your own
  (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`). It stays off until an
  owner also allows it under Administration → Rules, because what people show the
  assistant then goes to that company.
- **A check against robots at sign-in** (Cloudflare Turnstile): `CAPTCHA_SITE_KEY`
  and `CAPTCHA_SECRET`, both. After three wrong passwords the sign-in page shows
  Cloudflare's check, and the visitor's browser talks to Cloudflare. Repeated
  wrong passwords are slowed down and locked either way.
- **Where people sign in from.** Put a `GeoLite2-City.mmdb` (free from MaxMind,
  with an account there) into a folder, set `PLACES_DIR` to it, and switch it on
  under Administration → Server settings. The town is looked up in that file; no address
  leaves the server.
- **S3-compatible storage** (MinIO, Backblaze B2, Wasabi, Cloudflare R2, Amazon
  S3) for the files instead of this machine's disk: `STORAGE_PROVIDER=s3` and the
  `S3_…` settings. Choose it before the first upload: files already stored are
  not moved. The provider sees only encrypted contents under random names. Use
  another bucket for the backups.

## Limits you should know

- **No outside audit yet.** The code was tested and reviewed, not certified.
- **The server delivers the web page.** Somebody who takes over the server, or its
  operator, could change the page so that it sends what a person types. The
  encryption protects against a stolen disk, a leaked database, a curious
  administrator; [docs/threat-model.md](docs/threat-model.md) says exactly where
  it ends.
- **One backend per database.** Don't start a second one for more speed.
- **IPv6 visitors:** unless Docker's IPv6 support is turned on, connections over
  IPv6 all seem to come from one internal address, so they share one sign-in lock
  and rate limit. IPv4 is not affected.
- **On a computer that sleeps or is switched off**, automatic backups are late:
  they run when it is on again.
- **Not there yet:** ready-made images, inviting people by email, apps with sync,
  calendar and contacts.

## Troubleshooting

- **The installer says a port is in use.** Another web server is running.
  Stop it, or use `behind-proxy` with that server in front.
- **"The data of an earlier installation is still here."** The folder with `.env` is
  gone, but the Docker volumes are not. Put `.env` back, or see
  [Uninstalling](#uninstalling).
- **Windows: "Docker Desktop is set to Windows containers".** Right-click its icon
  near the clock, and choose "Switch to Linux containers".
- **Windows: Docker Desktop does not start.** It needs WSL 2 and virtualization
  switched on in the computer's firmware:
  [Docker's list](https://docs.docker.com/desktop/troubleshoot-and-support/troubleshoot/topics/).
- **"Pool overlaps with other one on this address space."** Another Docker
  network uses `172.31.240.0/24`. Set another private range in
  `AVIKEEP_SUBNET`, then `docker compose up -d`.
- **No certificate in `letsencrypt` mode.** `docker compose logs caddy` says
  why. Usually the DNS record does not point at this server yet, or port 80 is
  blocked by a firewall.
- **The browser warns about the certificate in `local-ca` mode.** The device
  does not trust `avikeep-root-ca.crt` yet, or the name you typed is not the one
  you installed with.
- **The setup page says the server is set up**, but you did not finish: an
  account exists. Sign in with it.
- **The backend does not start.** `docker compose logs backend`: it names the
  setting it refuses. "The database belongs to an earlier version" means that the
  volume holds data from before 1.0: this version starts with an empty one.
- **The build stops with `signal: killed`.** Too little memory: add swap
  (see "What you need").
- **"could not prepare the files folder"** (or the backups folder). Docker could
  not use the folder. On a system where Docker runs with SELinux (Fedora, RHEL
  and relatives), label it for containers:
  `sudo chcon -Rt container_file_t /your/folder`, then run the installer again.
- **A file "is damaged".** `docker compose exec backend ./avikeep check-storage`
  finds every one, and with `--repair` takes them back from the backups.
- **Everybody is locked out by a network rule:** see
  [docs/administration.md](docs/administration.md#locked-out-by-a-network-rule).
