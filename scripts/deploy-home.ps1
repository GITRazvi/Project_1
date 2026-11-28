# Requires PowerShell 7, Docker, Git and access to GitHub Actions and GHCR.
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [ValidatePattern('^[0-9a-fA-F]{40}$')] [string]$Version,
  [ValidatePattern('^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$')] [string]$Repository = 'GITRazvi/Project_1'
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $repo '.env.production'
$productionFile = Join-Path $repo 'compose.production.yaml'
$registryFile = Join-Path $repo 'compose.registry.yaml'
$projectName = 'cloud-notes-production'
$version = $Version.ToLowerInvariant()
$deploymentStarted = $false
$backupFile = $null

if ($PSVersionTable.PSVersion.Major -lt 7) { throw 'PowerShell 7 or newer is required.' }
if (-not (Test-Path -LiteralPath $envFile -PathType Leaf)) { throw 'Missing .env.production; configure it before deploying.' }
foreach ($file in @($productionFile, $registryFile)) {
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing deployment file: $file" }
}
$configuredHost = $env:CADDY_HOST
if (-not $configuredHost) {
  $hostLine = Get-Content -LiteralPath $envFile | Where-Object { $_ -match '^\s*CADDY_HOST\s*=' } | Select-Object -Last 1
  if ($hostLine) { $configuredHost = ($hostLine -split '=', 2)[1].Trim().Trim('"').Trim("'") }
}
if ($configuredHost -notmatch '^[A-Za-z0-9.-]+$') { throw 'Cannot determine the HTTPS hostname from CADDY_HOST.' }
$baseUrl = "https://$configuredHost"

# Ensure the proxy and backup configuration belong to the image version.
$head = (& git -C $repo rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $head -ne $version) {
  throw 'The repository HEAD must match the selected full commit SHA. Update the checkout safely first.'
}
& git -C $repo diff --quiet HEAD -- compose.production.yaml compose.registry.yaml Caddyfile.production scripts/scheduled-backup.sh scripts/backup-database.ps1 scripts/deploy-home.ps1
if ($LASTEXITCODE -ne 0) { throw 'Deployment configuration has uncommitted changes; commit or preserve them before deploying.' }

$headers = @{ Accept = 'application/vnd.github+json'; 'X-GitHub-Api-Version' = '2022-11-28'; 'User-Agent' = 'cloud-notes-deploy' }
if ($env:GITHUB_TOKEN) { $headers.Authorization = "Bearer $($env:GITHUB_TOKEN)" }
try {
  $runs = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repository/actions/workflows/ci.yml/runs?head_sha=$version&branch=main&event=push&status=success&per_page=100" -Headers $headers -TimeoutSec 20
  $verified = $false
  foreach ($run in $runs.workflow_runs) {
    if ($run.head_sha -ne $version -or $run.head_branch -ne 'main' -or $run.event -ne 'push' -or $run.conclusion -ne 'success') { continue }
    $jobs = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repository/actions/runs/$($run.id)/attempts/$($run.run_attempt)/jobs?per_page=100" -Headers $headers -TimeoutSec 20
    if (($jobs.jobs | Where-Object { $_.name -eq 'Build and test' -and $_.conclusion -eq 'success' }) -and
        ($jobs.jobs | Where-Object { $_.name -eq 'Publish production images' -and $_.conclusion -eq 'success' })) {
      $verified = $true
      break
    }
  }
} catch {
  throw 'Could not verify GitHub Actions. Check network access and repository Actions read permission; for a private repository set GITHUB_TOKEN securely in this PowerShell session.'
}
if (-not $verified) { throw 'No successful main-branch CI and image-publishing run was found for this SHA. Deployment stopped.' }
Write-Host "Verified successful CI and image publishing for $version."

$previousImageBase = $env:IMAGE_BASE
$previousImageVersion = $env:IMAGE_VERSION
try {
  $env:IMAGE_BASE = "ghcr.io/$($Repository.ToLowerInvariant())"
  $env:IMAGE_VERSION = $version
  $composeArgs = @('compose', '-p', $projectName, '--env-file', $envFile, '-f', $productionFile, '-f', $registryFile)

  Write-Host 'Creating a pre-deployment database backup...'
  $backupFile = & (Join-Path $PSScriptRoot 'backup-database.ps1') -OutputDirectory (Join-Path $repo 'backups') -ProjectName $projectName -PassThru
  if (-not $backupFile -or -not (Test-Path -LiteralPath $backupFile -PathType Leaf)) { throw 'Backup was not created; deployment stopped.' }

  # Validate the archive with the PostgreSQL tools in the existing DB container.
  $info = [System.Diagnostics.ProcessStartInfo]::new('docker')
  $info.UseShellExecute = $false
  $info.RedirectStandardInput = $true
  $info.RedirectStandardOutput = $true
  foreach ($arg in @('compose', '-p', $projectName, '--env-file', $envFile, '-f', $productionFile, 'exec', '-T', 'db', 'sh', '-c', 'exec pg_restore --list >/dev/null')) { $info.ArgumentList.Add($arg) }
  $process = [System.Diagnostics.Process]::Start($info)
  $archive = [System.IO.File]::OpenRead($backupFile)
  try { $archive.CopyTo($process.StandardInput.BaseStream) } finally { $archive.Dispose(); $process.StandardInput.Close() }
  $process.WaitForExit()
  if ($process.ExitCode -ne 0) { throw "Backup validation failed; deployment stopped. Backup: $backupFile" }
  Write-Host "Backup archive is readable: $backupFile (a full restore was not performed)."

  Write-Host 'Pulling both tested images...'
  & docker @composeArgs pull api web
  if ($LASTEXITCODE -ne 0) { throw 'Image pull failed; containers were not updated.' }

  Write-Host 'Starting the selected images; the API runs pending migrations on startup...'
  $deploymentStarted = $true
  & docker @composeArgs up -d --no-build --pull never --wait --wait-timeout 120
  if ($LASTEXITCODE -ne 0) { throw 'Container startup or migration failed. Inspect the API and database logs.' }

  $webResponse = Invoke-WebRequest -Uri "$baseUrl/" -NoProxy -TimeoutSec 10
  if ($webResponse.StatusCode -ne 200 -or $webResponse.Content -notmatch 'id="root"') { throw 'Web app check failed.' }
  $status = Invoke-RestMethod -Uri "$baseUrl/api/status" -NoProxy -TimeoutSec 10
  if ($status.api -ne 'available' -or $status.database -ne 'available') { throw 'API or database status check failed.' }
  Write-Host "Deployment verified: $baseUrl (API and database available)."
  Write-Host "Version: $version; pre-deployment backup: $backupFile"
} catch {
  if ($deploymentStarted) {
    Write-Error "Deployment did not complete successfully. Containers may have changed and migrations may have run. Do not automatically roll back the database. Backup: $backupFile. $($_.Exception.Message)" -ErrorAction Continue
  }
  throw
} finally {
  $env:IMAGE_BASE = $previousImageBase
  $env:IMAGE_VERSION = $previousImageVersion
}
