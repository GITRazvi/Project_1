# Cloud Notes: handover and recovery guide

This guide is a starting point for running and maintaining the project. Commands
are for PowerShell on the Windows host, run from the project folder. Use
PowerShell 7 for the backup, restore, and deployment scripts. See the [README](README.md)
for more detail and configuration options.

## How the pieces fit together

```mermaid
flowchart LR
  Browser[Browser on the LAN] -->|HTTPS| Caddy[Caddy: HTTPS and routing]
  Caddy --> Web[Nginx: React web app]
  Web -->|API requests| API[Node.js API]
  API --> DB[(PostgreSQL)]
  Worker[Backup worker] --> DB
  Worker --> Archives[Backup archives on the host]
  API -->|List available archives| Archives
```

Caddy handles encrypted connections. The web app displays the interface, the
API checks sessions and handles requests, and PostgreSQL stores accounts and
notes. The backup worker creates archives and processes administrator requests.
The admin dashboard uses the same web app and API on a separate HTTPS port.

This is a home-hosted setup: the PC and Docker Desktop must be running, and
other devices normally connect through the same LAN. It is not automatically
hosted in a public cloud.

## Start and access the app

1. Start Docker Desktop and open PowerShell in the project folder.
2. For the existing home server, start its previously created containers:

   ```powershell
   docker compose --env-file .env.production -f compose.production.yaml start
   ```

3. Open `https://<CADDY_HOST>` for the app or
   `https://<CADDY_HOST>:8443/admin` for the admin dashboard. Replace
   `<CADDY_HOST>` with the reserved LAN address configured in `.env.production`.
4. Sign in with an administrator account for the dashboard. Administrators can
   also select **Admin dashboard** from the normal app after signing in. Each device needs
   to trust the Caddy local root certificate; see the README's production setup
   and administrator sections for certificate and role setup.

The command above starts existing containers without replacing their images. If
the containers have been removed, use the deployment procedure below to
recreate them with the intended published version. To stop the production stack
while keeping its containers, data, and certificates:

```powershell
docker compose --env-file .env.production -f compose.production.yaml stop
```

Do not add `--volumes` unless you intend to delete the production database and
Caddy certificate data. Keep `.env.production` private and preserve it securely.

For development, `docker compose up --build` uses the separate `compose.yaml`
stack and a separate database. Open `http://localhost:5173`; stop it with
Ctrl+C. Changes to the development database do not update production data.

## Changes, CI, and deployment

1. Make changes on your working branch, commit them, and push it to GitHub.
2. Open a pull request targeting `main`. GitHub Actions applies migrations to a
   temporary database, then lints, builds, and tests the project. Review the
   results and merge when ready.
3. A push to `main` runs the checks again. After they pass, the publish job
   builds API and web images and tags them with that commit's full SHA. A
   skipped publish job on a pull request is expected.
4. Wait for the `main` run and **Publish production images** job to succeed.
   On the home server, safely update the checkout to that same commit, preserving
   `.env.production` and your Docker volumes. Resolve any local changes first.
5. In PowerShell 7, run the following with the full published commit SHA:

   ```powershell
   ./scripts/deploy-home.ps1 -Version '<full-published-commit-sha>'
   ```

The script checks GitHub Actions and the local deployment configuration, makes
and inspects a database backup, pulls the images, starts the services, applies
pending migrations as the API starts, and checks the app and API/database
status. Publishing does **not** automatically update the home server. Private
repositories or images can require separate GitHub API and registry access; see
the README's deployment section.

If deployment fails after startup begins, containers or the database schema may
already have changed. The script reports the backup and does not automatically
roll back; inspect the logs and check migration compatibility before recovery.

## Back up and inspect a restored copy

The backup service creates an archive at startup and every 40 days while it is
running. It cannot run when the PC is off or asleep. Archives are kept in the
configured backup directory (`backups/` by default) and are not automatically
deleted. They contain private data. A backup on the same PC does not protect
against that PC or drive failing.

To make a backup, sign in at the admin dashboard and choose **Back up now**.
Alternatively, run:

```powershell
./scripts/backup-database.ps1
```

To test a backup from the dashboard:

1. Under **Available archives**, select one of the five most recent backups.
2. Choose **Restore to new database** and confirm.
3. Check **Restore history** for completion and the generated database name.

To delete an old backup, choose **Show all backups** if needed, select the
archive, and choose **Delete selected backup**. Confirm its filename and check
**Cleanup history** for the result. Deletion is permanent; it does not delete
the live database or an already restored database. A restore and a deletion
cannot be queued or running at the same time.

The worker restores to a new database on the **same PostgreSQL server**. It does
not overwrite the current database or switch the running app. A failed restore
may leave an incomplete new database. Only restore trusted archives: a
PostgreSQL archive can contain SQL that executes during restoration.

To inspect the copy, replace `<database-name>` with the name from restore
history and `<POSTGRES_USER>` with the value from `.env.production`:

```powershell
docker compose --env-file .env.production -f compose.production.yaml exec db psql -U '<POSTGRES_USER>' -d '<database-name>'
```

Inside `psql`, `\dt` lists tables and `\q` exits. Check that the expected
tables and data are present without exposing private data to others. A completed
restore or readable archive alone does not prove that the app can use the copy.
Switching the live app to it is a separate recovery operation: plan and verify
the cutover and schema compatibility first.

For the command-line alternative, choose an unused database name and substitute
the archive path:

```powershell
./scripts/restore-database-copy.ps1 -BackupFile 'backups/cloud-notes-example.dump' -NewDatabase restored_notes
```

## Troubleshooting

Start with container status and recent logs:

```powershell
docker compose --env-file .env.production -f compose.production.yaml ps
docker compose --env-file .env.production -f compose.production.yaml logs --tail=100 api
docker compose --env-file .env.production -f compose.production.yaml logs --tail=100 db
docker compose --env-file .env.production -f compose.production.yaml logs --tail=100 backup
docker compose --env-file .env.production -f compose.production.yaml logs --tail=100 caddy
```

- **Page won't open:** Check Docker Desktop, container status, the PC's reserved
  address, and that the client is on the LAN. Check host firewall access to the
  relevant port and Caddy's logs.
- **Certificate warning:** Use the configured hostname or address and check
  whether the device trusts the correct Caddy local root certificate. Follow
  the certificate instructions in the README.
- **API unreachable or database unknown:** Use **Check status** in the app,
  then inspect API and database health and logs. A migration failure can prevent
  the API from starting.
- **Admin page denies access:** Use port 8443, sign in, and verify that the
  existing account was granted the administrator role; see the README.
- **Backup or restore is pending or failed:** Check the worker logs, disk space,
  archive availability, and job status. A stopped worker cannot process jobs;
  only one backup and one restore can each be active at a time.
- **Expected dashboard controls are missing:** Confirm the intended version was
  deployed, then refresh the page; use Ctrl+F5 to bypass the browser cache.

Logs and archives may contain sensitive operational information or data. Keep
them private when sharing diagnostics.
