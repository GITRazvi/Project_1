# Cloud Learning Project

A full-stack TypeScript starter for learning cloud development and version
control. It contains a React/Vite web app and a Fastify Node.js API.

For a practical overview of running, deploying, backing up, and troubleshooting
the project, see the [handover and recovery guide](HANDOVER.md).

## Requirements

- Node.js 20 or newer
- npm 10 or newer

## Start locally

The API now requires PostgreSQL. Docker Compose is the easiest way to start the
complete local environment. If you run the API directly, first set
`DATABASE_URL` to a running PostgreSQL database:

```powershell
npm install
$env:DATABASE_URL = "postgresql://cloud_notes:cloud_notes@localhost:5432/cloud_notes"
npm run migrate
npm run dev
```

Open `http://localhost:5173`. The page calls the API through Vite's local proxy;
the health status confirms both services are running.

## Run with Docker

With Docker Desktop running, start both development containers:

```powershell
docker compose up --build
```

Open `http://localhost:5173`. Docker Compose exposes the API at
`http://localhost:3001`, PostgreSQL at `localhost:5432`, and connects the Vite
proxy to the API container. The database stores its data in the named
`postgres_data` volume, so notes survive API and database-container restarts.
Docker Compose applies database migrations before the API starts. Source changes
are mounted into the containers, so the development servers reload them. Stop
the environment with `Ctrl+C`, then remove its containers with:

```powershell
docker compose down
```

For a completely fresh local database, run `docker compose down --volumes`.
This deletes the local PostgreSQL volume and all saved notes.

## Run the production containers locally

The production setup builds the React app once, serves it with Nginx, and runs
the compiled API without source mounts or file watchers. A Caddy container is
the only public-facing service: it provides HTTPS and proxies traffic to Nginx.
The production stack uses a separate Compose project and database volume from
development.

```powershell
Copy-Item .env.production.example .env.production
# Edit .env.production and replace POSTGRES_PASSWORD.
npm run prod
```

Open `https://` followed by the `CADDY_HOST` value from `.env.production`, such
as `https://192.168.68.52`. Caddy uses an internal HTTPS certificate for LAN
hosting, so devices must trust Caddy's root certificate before browsers accept
the connection and secure login cookies work.

After the stack has started, export the certificate on this Windows PC:

```powershell
docker compose --env-file .env.production --file compose.production.yaml cp caddy:/data/caddy/pki/authorities/local/root.crt .\caddy-local-root.crt
Import-Certificate -FilePath .\caddy-local-root.crt -CertStoreLocation Cert:\CurrentUser\Root
```

Import the same exported certificate into the trust store of each LAN device
that will use the app. This setup is LAN-only: do not add router port forwarding
for ports 80 or 443. Stop the production containers while preserving their
database and Caddy certificate data with:

```powershell
docker compose --env-file .env.production --file compose.production.yaml down
```

## Useful commands

```powershell
npm run lint   # Check API and web code for common mistakes
npm run migrate # Apply new database schema changes
npm run prod    # Build and start production-style containers
npm run build  # Build both applications
npm run dev    # Start the API and web app together
```

## Continuous integration

The GitHub Actions workflow in `.github/workflows/ci.yml` runs for pull
requests targeting `main` and for pushes to `main`. It starts a temporary
PostgreSQL service, installs dependencies with `npm ci`, lints the code, builds
both applications, applies database migrations, and runs the API and React
interface test suites.

To run the same tests locally while Docker Compose is running:

```powershell
$env:DATABASE_URL = "postgresql://cloud_notes:cloud_notes@localhost:5432/cloud_notes"
npm run lint
npm test
```

The API test suite creates and removes its own notes; the React tests mock API
responses to check browser behavior without needing a running API. After a push
to `main` passes these checks, a second job builds and publishes API and web
images to GitHub Container Registry (GHCR). Each is tagged with the full commit
SHA. Pull requests run checks but do not publish images; deployment to the home
server remains manual.

## Deploy a published image version at home

After merging, open GitHub Actions and wait for the **Publish production images**
job to succeed. Its job summary lists both image names and their shared full
commit SHA. On the home server, update the repository files to the matching
commit, including `compose.registry.yaml`, `compose.production.yaml`, and the
Caddy configuration. Keep the existing `.env.production` file and Docker
volumes; do not overwrite them.

If the packages are private, first authenticate Docker to GHCR as an account
with permission to read them. GitHub supports a personal access token (classic)
with `read:packages`; keep the token private and use `--password-stdin` as
described in [GitHub's registry authentication guide](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry#authenticating-to-the-container-registry).

In PowerShell 7, replace the example SHA with the full SHA from the successful
publishing job:

```powershell
./scripts/deploy-home.ps1 -Version '<full-published-commit-sha>'
```

The script requires the local checkout's HEAD and deployment configuration to
match the selected SHA. It uses the GitHub API to verify a successful `main`
push run with both build/test and publish jobs passing. For a private repository,
set `GITHUB_TOKEN` securely in the PowerShell session to a token with Actions
read permission; Docker registry authentication is separate. See [GitHub's
workflow run API permissions](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-workflow).

The running database must be available before deployment. The script creates a
backup in `backups/` and checks that PostgreSQL can read its archive directory,
then pulls both images before starting containers. Archive inspection is not a
full restore test. Docker preserves the existing database and Caddy volumes,
and the API runs pending migrations on startup. Finally, the script checks the
web page and `/api/status` through Caddy over trusted HTTPS. The local Caddy root
certificate must already be trusted by the Windows user running the script.

If startup or a health check fails, the script reports the backup location and
stops; containers may already have changed and migrations may already have run.
It does not automatically roll back. Record the deployed SHA: before returning
to an earlier version, check database migration compatibility and test the
recovery plan. Rolling back images does not undo migrations.

Image publishing can be disabled by repository or package permissions, and new
GHCR packages may be private. Check the Actions job and package settings if the
first publish or pull fails. The workflow does not log in to or update your home
server automatically.

## Database migrations

The API keeps versioned SQL files in `apps/api/migrations`. `npm run migrate`
creates the `schema_migrations` record table, runs each unapplied numbered file
once, and records it. It is safe to run repeatedly: a second run makes no
changes.

To change the database later, add a new file such as
`002_add_note_tags.sql`; do not edit a migration that has already been applied
to a shared environment. Migrations run before the Docker Compose API starts
and as a dedicated CI step.

## Authentication

Cloud Notes has a simple first-party account system. Create an account from the
web app with an email address and a password between 8 and 72 characters. The
API hashes the password with bcrypt before storing it in PostgreSQL. After a
successful sign-up or login, the API sends an HTTP-only, same-site session
cookie; the browser automatically includes it in later requests, but React
cannot read it. The cookie holds an opaque, random session token, while
PostgreSQL stores only a SHA-256 hash of its secret. A token expires after seven
days, and production cookies are sent only over HTTPS.

Every note query includes the authenticated user's ID, so users can view and
change only their own notes. This first version intentionally does not include
email verification, password reset by email, multi-factor authentication, or OAuth.
Signed-in users can change their password or delete their account from **Account
settings** after entering their current password. Changing the password signs
out every session; deleting an account removes its notes and sessions from the
live database. Existing backups may still contain the deleted data.

Login accepts at most 10 attempts per 15 minutes per client address; all
attempts count, including successful ones. Further attempts return HTTP 429 with
a retry time. The production proxy chain uses dedicated Docker networks and
trusts only the fixed addresses of the adjacent proxies. Caddy replaces any
client-supplied forwarding header; Nginx forwards the verified client address.
Docker Desktop networking may obscure client addresses on some systems, so test
from two devices after deployment. Counters are held in API process memory,
reset on restart, and are not shared across multiple API instances. This is a
basic safeguard, not complete protection against distributed attacks. If the
proxy topology or network ranges change, update all three trusted-address
settings together; never enable unrestricted proxy trust.

## Search and tags

Add up to ten comma-separated tags to each note (30 characters per tag). Tags
are normalized to lowercase. Search filters your loaded notes by title, content,
or tag without sending a separate search query to the server. Migration
`002_note_tags.sql` preserves existing notes and gives them an empty tag list.

## Backup and restore a copy

The production Compose stack includes a backup service. It creates a local
database archive in `backups/` when the service starts, then every 40 days
while it remains running. If a backup fails, it logs the failure and retries
after one hour. Completed archives are not automatically deleted.

The service starts with the production stack; Docker Desktop must be running.
If the PC is asleep or off, no backup can run. When the service starts again it
creates another backup immediately. Check its recent activity with:

```powershell
docker compose --env-file .env.production -f compose.production.yaml logs --tail=100 backup
```

The default `backups/` folder is on this PC. A drive failure can therefore
affect both the database and these backups. Monitor disk space, protect access
to the files, and periodically test restoration.

In PowerShell 7, with the production database running, create a backup:

```powershell
./scripts/backup-database.ps1
```

This writes a dated PostgreSQL custom-format archive under `backups/` (ignored
by Git). It contains notes, account data and session records; protect it and
store a copy off this PC. It does not include `.env.production` or Caddy's
certificate authority; preserve those separately and securely.

To test a backup, restore it into a **new** database in the same PostgreSQL
container (substitute the actual backup file):

```powershell
./scripts/restore-database-copy.ps1 -BackupFile 'backups/cloud-notes-example.dump' -NewDatabase restored_notes
```

The command refuses to overwrite an existing database and does not switch the
running app. If restoration fails, the newly created database may be incomplete.
Switching the app to a restored database is a separate manual recovery operation;
verify the copy and plan the cutover before changing the live database. Never use
`docker compose down --volumes` on the production stack unless you intend to
delete its database and Caddy certificate authority.

## Administrator backup dashboard

The dashboard is served over HTTPS on port 8443 at
`https://<CADDY_HOST>:8443/admin`. The normal HTTPS port does not serve admin
routes. It shows the five most recent archives, recent jobs, and can queue a
manual backup, restore a selected archive into a newly named database, or queue
an archive for deletion after confirmation. It does not download backups,
overwrite the live database, switch the
app automatically, or expose Docker access.

No account is automatically an administrator. After deploying the new images
and migration, create a normal Cloud Notes account, then grant that **existing**
account administrator access from PowerShell on the server (replace the email):

```powershell
docker compose --env-file .env.production -f compose.production.yaml exec -T api node apps/api/dist/admin-role.js 'you@example.com' grant
```

Use `revoke` instead of `grant` to remove access. Sign in at the admin URL with
that account, or select **Admin dashboard** in the normal app after signing in
as an administrator. The app and dashboard share a session on the same hostname, so
logging out from one also invalidates that session on the other. Clients need
to trust the same Caddy local CA used by the main app, and the Windows firewall
may need to allow LAN connections to TCP 8443. Do not forward it on the router.

Admin routes check the role on the server for every request; manual requests
also require the configured admin origin, JSON, and a rate limit. Only one
backup and one restore can each be queued or running at a time. The backup
worker polls both queues; if it is stopped, requests can remain pending. Keep a
single backup worker. An interrupted running job is marked failed after a
24-hour lease; inspect the worker logs before retrying.

To remove an archive, select it under **Available archives** and choose **Delete
selected backup**. Use **Show all backups** to select older archives. Confirm
the filename carefully: deletion is permanent. The worker processes the request
and **Cleanup history** shows the result. A restore and a deletion cannot be
queued or running at the same time. If the worker stops, inspect the archive
and job status before retrying; deletion does not change the live database or
remove restored databases.

To inspect a backup, select an archive, choose **Restore to new database**, and
confirm. Restore history shows the generated `restore_...` database name and
job result. The copy is created in the same PostgreSQL server, consumes disk
space, and contains private account and note data. Only restore archives you
trust: PostgreSQL archives can contain SQL that executes during restoration.
If a restore fails, the new database may be incomplete. The worker never
overwrites an existing database or switches the live app. A completed restore
still needs verification; review the copy and plan a separate cutover before
changing the live database.

## Service status and logs

Use **Check status** on the login or notes screen to check whether the API is
reachable and whether it can run a PostgreSQL query. This is an on-demand
snapshot; a loaded web page does not guarantee that its server is still running.
The API's `/api/health` endpoint checks that the process responds, while
`/api/status` also checks database connectivity and returns HTTP 503 if that
check fails.

The API writes structured JSON request logs and a warning when a database status
check fails. View production logs with:

```powershell
docker compose --env-file .env.production --file compose.production.yaml logs --tail=100 api
```

Request bodies are not logged by default; cookie and authorization headers are
also configured for redaction. Avoid putting secrets into URLs or log messages.

## Structure

- `apps/web` — React, TypeScript, and Vite client
- `apps/api` — Fastify and TypeScript API
- `compose.yaml` — local web, API, and PostgreSQL services
- `.github/workflows/ci.yml` — GitHub Actions build and test pipeline
- `plan` — the continuously maintained roadmap, progress, and decisions
