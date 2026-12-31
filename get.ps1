# get.ps1 - AVIkeep on this computer, in one command. For Windows, in PowerShell:
#
#   irm https://raw.githubusercontent.com/Weis71/avikeep/main/get.ps1 | iex
#
# (Linux and macOS: get.sh.) It
#   1. looks for Docker Desktop, and offers to install it if it is missing;
#   2. downloads this version of AVIkeep and compares its checksum;
#   3. unpacks it into the folder "avikeep" of your user folder, makes the
#      secrets, builds and starts it, and opens the page where you create your
#      account.
# Only this computer can open it, at http://localhost:8420. For a server that
# others use, take a Linux machine (SELF-HOSTING.md).
#
# It asks before it installs anything outside that folder. The same command
# later starts AVIkeep again, or updates it (after a backup) when there is a
# newer version.
#
# Options are environment variables, because "irm | iex" takes none:
#   $env:AVIKEEP_DIR        where to put it (default: avikeep in your user folder)
#   $env:AVIKEEP_PORT       another port than 8420
#   $env:AVIKEEP_YES = '1'  ask nothing, open no browser
#
# Works in Windows PowerShell 5.1 and in PowerShell 7. This file is plain ASCII:
# 5.1 reads anything else wrongly.

& {
  Set-StrictMode -Version 2
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # its progress bar makes downloads many times slower
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $Version = '1.0.0-beta.1' # the version this script installs; the same as in frontend/package.json
  $Releases = 'https://github.com/Weis71/avikeep/releases/download'
  $Marker = '# avikeep-selfhost-env'
  $Ask = -not $env:AVIKEEP_YES

  function Say([string]$Text = '') { Write-Host $Text }
  function Ok([string]$Text) { Write-Host '  ok    ' -ForegroundColor Green -NoNewline; Write-Host $Text }
  function Note([string]$Text) { Write-Host '  note  ' -ForegroundColor Yellow -NoNewline; Write-Host $Text }
  # Ends the script, never the window it runs in ("exit" would).
  function Stop-Here([string]$Text) { throw "AVIkeep: $Text" }

  function Test-Yes([string]$Question) {
    if (-not $Ask) { return $false }
    return (Read-Host "$Question [Y/n]") -match '^\s*(y|yes)?\s*$'
  }

  # A program's answer and exit code. What it says on its error channel must not
  # end the script: Docker reports progress there, and Windows PowerShell takes
  # that for an error.
  function Invoke-Quiet([string]$Program, [string[]]$With) {
    $ErrorActionPreference = 'Continue'
    $global:LASTEXITCODE = 0
    try { $out = & $Program @With 2>&1 | Where-Object { $_ -isnot [Management.Automation.ErrorRecord] } } catch { return @{ Ok = $false; Out = '' } }
    return @{ Ok = ($LASTEXITCODE -eq 0); Out = (@($out) -join "`n").Trim() }
  }
  # The same with everything on the screen.
  function Invoke-Shown([string]$Program, [string[]]$With) {
    $ErrorActionPreference = 'Continue'
    $global:LASTEXITCODE = 0
    & $Program @With | Out-Host
    return ($LASTEXITCODE -eq 0)
  }

  # -- Docker ------------------------------------------------------------------

  function Find-DockerDesktop {
    foreach ($path in "$env:ProgramFiles\Docker\Docker", "$env:LOCALAPPDATA\Programs\DockerDesktop") {
      if (Test-Path "$path\Docker Desktop.exe") { return $path }
    }
    return $null
  }

  function Get-Docker {
    $desktop = Find-DockerDesktop
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
      # Installed a moment ago: this window does not know its folder yet.
      if ($desktop -and (Test-Path "$desktop\resources\bin\docker.exe")) { $env:Path += ";$desktop\resources\bin" }
      else {
        Say 'Docker is missing. On Windows AVIkeep runs in Docker Desktop, which is free for'
        Say 'personal use, education and small companies. Its terms:'
        Say 'https://www.docker.com/legal/docker-subscription-service-agreement'
        $page = 'https://docs.docker.com/desktop/setup/install/windows-install/'
        if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { Stop-Here "install Docker Desktop ($page), open it once, then run this command again" }
        if (-not (Test-Yes 'Install Docker Desktop now, with winget, and accept these terms?')) { Stop-Here "install Docker Desktop ($page), open it once, then run this command again" }
        if (-not (Invoke-Shown 'winget' @('install', '--exact', '--id', 'Docker.DockerDesktop', '--accept-package-agreements', '--accept-source-agreements'))) {
          Stop-Here "winget could not install Docker Desktop; its message is above. By hand: $page"
        }
        Say
        Say 'Docker Desktop is installed. Now:'
        Say '  1. Restart Windows if the installer asked for it.'
        Say '  2. Open Docker Desktop once and wait until it says that it is running.'
        Say '  3. Run the AVIkeep command again, in a new PowerShell window.'
        return $false
      }
    }
    if (-not (Invoke-Quiet 'docker' @('info')).Ok) {
      if (-not $desktop) { Stop-Here 'Docker is installed but not running. Start it, then run this command again' }
      Say 'Starting Docker Desktop (the first time it asks you to accept its terms: look for its window)...'
      Start-Process "$desktop\Docker Desktop.exe"
      $end = (Get-Date).AddMinutes(5)
      while (-not (Invoke-Quiet 'docker' @('info')).Ok) {
        if ((Get-Date) -gt $end) { Stop-Here 'Docker Desktop is not running after 5 minutes. Open it, wait until it says that it is running, then run this command again' }
        Start-Sleep -Seconds 3
      }
    }
    if ((Invoke-Quiet 'docker' @('info', '--format', '{{.OSType}}')).Out -ne 'linux') {
      Stop-Here 'Docker Desktop is set to Windows containers. Right-click its icon near the clock, choose "Switch to Linux containers", then run this command again'
    }
    $compose = Invoke-Quiet 'docker' @('compose', 'version', '--short')
    if (-not $compose.Ok) { Stop-Here 'this Docker has no "docker compose". Update Docker Desktop, then run this command again' }
    Ok "Docker $((Invoke-Quiet 'docker' @('version', '--format', '{{.Server.Version}}')).Out), Compose $($compose.Out)"
    return $true
  }

  # -- AVIkeep itself ----------------------------------------------------------

  # Unpacks this version into $Temp\avikeep.
  function Get-Program([string]$Temp) {
    $name = "avikeep-$Version.zip"
    $archive = Join-Path $Temp $name
    if ($env:AVIKEEP_ARCHIVE) { # for tests: a file made from a checkout
      Note "using $($env:AVIKEEP_ARCHIVE) instead of the release"
      Copy-Item $env:AVIKEEP_ARCHIVE $archive
    } else {
      try {
        Invoke-WebRequest -UseBasicParsing "$Releases/v$Version/$name" -OutFile $archive
        Invoke-WebRequest -UseBasicParsing "$Releases/v$Version/SHA256SUMS" -OutFile "$Temp\SHA256SUMS"
      } catch { Stop-Here "could not download $Releases/v$Version/$name ($($_.Exception.Message))" }
      $line = @(Get-Content "$Temp\SHA256SUMS" | Where-Object { ($_ -split '\s+')[1] -eq $name })
      if ($line.Count -ne 1 -or (Get-FileHash $archive -Algorithm SHA256).Hash -ne ($line[0] -split '\s+')[0]) {
        Stop-Here 'the download is damaged or was changed on the way (wrong checksum). Nothing was installed'
      }
    }
    Expand-Archive $archive -DestinationPath $Temp
    if (-not (Test-Path "$Temp\avikeep\docker-compose.selfhost.yml")) { Stop-Here 'the download does not contain AVIkeep. Nothing was installed' }
  }

  function Get-VersionIn([string]$Folder) {
    $file = Join-Path $Folder 'frontend\package.json'
    if (Test-Path $file) { return (Get-Content $file -Raw | ConvertFrom-Json).version }
    return ''
  }

  function Get-Setting([string]$Name) {
    foreach ($line in [IO.File]::ReadAllLines("$Dir\.env")) { if ($line.StartsWith("$Name=")) { return $line.Substring($Name.Length + 1) } }
    return ''
  }

  function New-Secret([int]$Bytes) {
    $b = New-Object byte[] $Bytes
    $random = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $random.GetBytes($b) } finally { $random.Dispose() }
    return [Convert]::ToBase64String($b).TrimEnd('=').Replace('+', '-').Replace('/', '_')
  }

  # Writes .env from selfhost/settings.template, as scripts/install.sh does.
  function New-Settings([int]$Port) {
    $answers = @{
      COMPOSE_FILES = 'docker-compose.selfhost.yml'; MODE = 'local'; DOMAIN = 'localhost'; EMAIL = ''
      HTTP_PORT = "$Port"; HTTPS_PORT = '443'; BIND = '127.0.0.1'; ORIGIN = "http://localhost:$Port"; COOKIE_SECURE = 'false'
      DB_PASSWORD = New-Secret 32
      SERVER_KEY = 'k' + [DateTime]::UtcNow.ToString('yyyyMMdd') + '-' + (New-Secret 12).Replace('-', '').Replace('_', '').Substring(0, 6) + ':' + (New-Secret 32)
      FILES_DIR = ''; BACKUP_DIR = ''
    }
    $lines = @($Marker, "# Written by get.ps1 on $([DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')).")
    foreach ($line in [IO.File]::ReadAllLines("$Dir\selfhost\settings.template")) {
      if ($line -eq '@EXTRA@') { continue }
      if ($line -match '^([A-Z_]+)=@([A-Z_]+)@$') {
        if (-not $answers.ContainsKey($Matches[2])) { Stop-Here "the settings need an answer this script does not know: $($Matches[2])" }
        $line = $Matches[1] + '=' + $answers[$Matches[2]]
      }
      $lines += $line
    }
    # Without a byte order mark, and with the line ends Docker expects.
    [IO.File]::WriteAllText("$Dir\.env", ($lines -join "`n") + "`n", (New-Object Text.UTF8Encoding $false))
  }

  function Test-PortFree([int]$Port) {
    $probe = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback), $Port
    try { $probe.ExclusiveAddressUse = $true; $probe.Start(); return $true } catch { return $false } finally { $probe.Stop() }
  }

  # Compose prefers this window's variables to .env: while AVIkeep's commands
  # run, none of its settings may be set here. Afterwards they are back.
  function Use-OwnSettings([scriptblock]$Do) {
    $saved = @{}
    foreach ($line in [IO.File]::ReadAllLines("$Dir\.env")) {
      if ($line -match '^([A-Za-z_][A-Za-z0-9_]*)=' -and (Test-Path "Env:$($Matches[1])")) {
        $saved[$Matches[1]] = (Get-Item "Env:$($Matches[1])").Value
        # Not SetEnvironmentVariable with $null: PowerShell 7 leaves an empty one.
        Remove-Item "Env:$($Matches[1])"
      }
    }
    Push-Location $Dir
    try { & $Do } finally {
      Pop-Location
      foreach ($name in $saved.Keys) { Set-Item "Env:$name" $saved[$name] }
    }
  }

  function Install-AVIkeep {
    Say
    Say "AVIkeep $Version"
    Say
    if ($env:OS -ne 'Windows_NT') { Stop-Here 'this is for Windows. On Linux and macOS:  curl -fsSL https://raw.githubusercontent.com/Weis71/avikeep/main/get.sh | bash' }
    if (Test-Path "$Dir\.git") { Stop-Here "$Dir is a git checkout; choose another folder with `$env:AVIKEEP_DIR" }
    if (-not (Get-Docker)) { return }

    $build = $false
    $there = Get-VersionIn $Dir
    if ($there -and (Test-Path "$Dir\.env")) {
      if (-not [IO.File]::ReadAllText("$Dir\.env").StartsWith($Marker)) { Stop-Here "$Dir\.env was not written by this installer. Move it away, or choose another folder with `$env:AVIKEEP_DIR" }
      if ($there -eq $Version -and -not $env:AVIKEEP_ARCHIVE -and -not (Test-Path "$Dir\.update-unfinished")) { Ok "AVIkeep $Version is already in $Dir" }
      else {
        Say "AVIkeep $there is in $Dir."
        if ($Ask -and -not (Test-Yes "Update it to $Version? (What changes: https://github.com/Weis71/avikeep/blob/main/CHANGELOG.md)")) { Say 'Nothing was changed.'; return }
        Get-Program $Temp
        Use-OwnSettings {
          $running = Invoke-Quiet 'docker' @('compose', 'ps', '--status', 'running', '-q', 'backend')
          if (-not $running.Ok) { Invoke-Shown 'docker' @('compose', 'config', '--quiet') | Out-Null; Stop-Here 'Docker does not accept the settings; its message is above. Nothing was changed' }
          if (-not $running.Out) { Stop-Here "the server is not running, so no backup can be made first. Start it, in ${Dir}: docker compose up -d" }
          Say 'Making a backup first...'
          if (-not (Invoke-Shown 'docker' @('compose', 'exec', '-T', 'backend', './avikeep', 'backup'))) { Stop-Here 'the backup failed, so nothing was updated. Its message is above' }
        }
        # Until everything is built: if this breaks off, the next run goes on here.
        New-Item -ItemType File -Force "$Dir\.update-unfinished" | Out-Null
        # What belongs to this installation stays: .env and your own files.
        foreach ($part in 'backend', 'frontend', 'docs', 'e2e', 'scripts', 'selfhost', '.github') { if (Test-Path "$Dir\$part") { Remove-Item "$Dir\$part" -Recurse -Force } }
        Get-ChildItem "$Temp\avikeep" -Force | Copy-Item -Destination $Dir -Recurse -Force
        $build = $true
      }
    } else {
      if ((Test-Path $Dir) -and -not $there -and @(Get-ChildItem $Dir -Force).Count) { Stop-Here "$Dir exists and has other things in it. Choose another folder with `$env:AVIKEEP_DIR" }
      $port = 8420
      if ($env:AVIKEEP_PORT) { $port = [int]$env:AVIKEEP_PORT }
      if (-not (Test-PortFree $port)) { Stop-Here "port $port is already in use on this computer. Choose another one, for example `$env:AVIKEEP_PORT = '8421', then run this command again" }
      # A database keeps the password it was made with; new secrets could never open it.
      if ((Invoke-Quiet 'docker' @('volume', 'inspect', 'avikeep_postgres_data')).Ok) {
        Stop-Here "the data of an earlier installation is still here (Docker volume avikeep_postgres_data), but not its settings.`n  To go on with it, put its .env and the other files back into $Dir.`n  To start afresh, delete the old data for good first: SELF-HOSTING.md, `"Uninstalling`""
      }
      Get-Program $Temp
      New-Item -ItemType Directory -Force $Dir | Out-Null
      Get-ChildItem "$Temp\avikeep" -Force | Copy-Item -Destination $Dir -Recurse -Force
      Ok "AVIkeep $Version is in $Dir"
      New-Settings $port
      Ok "settings written to $Dir\.env with fresh secrets"
    }

    Use-OwnSettings {
      $missing = @('backend', 'frontend', 'caddy') | Where-Object { $build -or -not (Invoke-Quiet 'docker' @('image', 'inspect', "avikeep-$_")).Ok }
      if ($missing) {
        # The Go compiler alone needs about 2.5 GB.
        $memory = [math]::Floor([double](Invoke-Quiet 'docker' @('info', '--format', '{{.MemTotal}}')).Out / 1MB)
        if ($memory -lt 2800) { Stop-Here "Docker may use only $memory MB of memory; building AVIkeep needs about 3 GB. Give WSL more (https://learn.microsoft.com/windows/wsl/wsl-config, `"memory`"), then run this command again" }
        Say
        Say 'Building AVIkeep (the first time takes several minutes)...'
        foreach ($service in $missing) {
          $with = @('compose', 'build'); if ($build) { $with += '--pull' }
          if (-not (Invoke-Shown 'docker' ($with + $service))) { Stop-Here "building `"$service`" failed; its message is above. Run this command again to go on" }
        }
        Remove-Item "$Dir\.update-unfinished" -Force -ErrorAction SilentlyContinue
      }
      Say 'Starting...'
      if (-not (Invoke-Shown 'docker' @('compose', 'up', '-d'))) { Stop-Here 'AVIkeep did not start; the message is above' }

      $id = (Invoke-Quiet 'docker' @('compose', 'ps', '-q', 'backend')).Out
      $end = (Get-Date).AddMinutes(4)
      while ($true) {
        $state = (Invoke-Quiet 'docker' @('inspect', '-f', '{{.State.Status}} {{.State.Health.Status}}', $id)).Out
        if ($state -eq 'running healthy') { break }
        if ($state -match '^(exited|dead|restarting)' -or (Get-Date) -gt $end) {
          Invoke-Shown 'docker' @('compose', 'logs', '--tail', '40', 'backend') | Out-Null
          Stop-Here 'the server did not start; its log is above'
        }
        Start-Sleep -Seconds 2
      }
      Ok 'the server is up'

      $origin = Get-Setting 'FRONTEND_ORIGIN'
      $log = (Invoke-Quiet 'docker' @('compose', 'logs', '--no-log-prefix', 'backend')).Out -split "`n"
      # The newest of the two: a code, or that the setup page is closed.
      $last = @($log | Where-Object { $_ -match 'Setup code: |setup (page )?is closed' })[-1]
      Say
      if ($last -match 'Setup code: ([0-9A-Z-]+)') {
        Say '  ------------------------------------------------------------------'
        Say '    Create your account, the owner of this server:'
        Say
        Say "      $origin/setup"
        Say
        Say "      Setup code:  $($Matches[1])"
        Say
        Say '    The code works until that account exists. It changes every time'
        Say '    the server restarts; run the AVIkeep command again to see it.'
        Say '  ------------------------------------------------------------------'
        if ($Ask) { Start-Process "$origin/setup" }
      } else {
        Say "  AVIkeep is running. Sign in at $origin"
        if ($Ask) { Start-Process $origin }
      }
    }
    Say
    Say 'Only this computer can open it, and only while Docker Desktop is running.'
    Say "Keep a copy of $Dir\.env somewhere safe (a password manager is fine):"
    Say 'without the SERVER_KEYS in it nobody can read the files again.'
    Say
    Say 'Later, in PowerShell:'
    Say "  cd `"$Dir`""
    Say '  docker compose stop      stop it (nothing is lost)'
    Say '  docker compose start     start it again'
    Say 'The command you used just now also updates AVIkeep. Backups, restoring and'
    Say 'uninstalling: SELF-HOSTING.md in that folder.'
    Say
  }

  $Dir = Join-Path $env:USERPROFILE 'avikeep'
  if ($env:AVIKEEP_DIR) { $Dir = [IO.Path]::GetFullPath($env:AVIKEEP_DIR) }
  $Temp = Join-Path ([IO.Path]::GetTempPath()) ("avikeep-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))
  New-Item -ItemType Directory $Temp | Out-Null
  $failed = $false
  try { Install-AVIkeep }
  catch {
    if (-not "$($_.Exception.Message)".StartsWith('AVIkeep: ')) { throw }
    # A reason in plain words, without PowerShell's own lines around it.
    $failed = $true
    Write-Host 'error: ' -ForegroundColor Red -NoNewline; Write-Host $_.Exception.Message.Substring(9)
  }
  finally { Remove-Item $Temp -Recurse -Force -ErrorAction SilentlyContinue }
  if ($failed -and $PSCommandPath) { exit 1 } # as a file; "irm | iex" must leave the window open
}
