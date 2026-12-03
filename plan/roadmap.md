# Roadmap

## Project goal

Build a small full-stack application while learning Git, GitHub, containers,
continuous integration, and cloud deployment.

## Proposed stack

- Web: React, TypeScript, and Vite
- API: Node.js, TypeScript, and Fastify or Express
- Data: PostgreSQL
- Local infrastructure: Docker and Docker Compose
- Source control and automation: Git, GitHub, and GitHub Actions
- First deployment target: a beginner-friendly managed platform; later, AWS

## Milestones

- [x] 1. Define the application concept and minimum viable feature set.
- [ ] 2. Set up Git conventions, issue/branch workflow, and repository docs.
- [x] 3. Create the TypeScript React web application.
- [x] 4. Create the Node.js TypeScript API and connect it to the web app.
- [x] 5. Add PostgreSQL and run the complete stack locally with Docker Compose.
  - [x] Containerize the web and API development services.
  - [x] Add PostgreSQL and connect the API to it.
  - [x] Add versioned database migrations for consistent schema updates.
- [x] 6. Add authentication, validation, and automated tests.
  - [x] Add PostgreSQL-backed API tests.
  - [x] Add first-party authentication and API coverage.
  - [x] Add broader UI test coverage.
  - [x] Harden database-backed cookie sessions and cover their security behavior.
  - [x] Limit login attempts and test expired sessions and note ownership.
  - [x] Add password changes and account deletion to account settings.
- [ ] 7. Add GitHub Actions for linting, tests, and builds.
  - [x] Add the lint, build, and test GitHub Actions workflow.
  - [ ] Push the updated test suite and inspect its GitHub Actions run.
- [ ] 8. Deploy the application, configure secrets, and document operations.
  - [x] Create production API and web container images.
  - [x] Add and configure Caddy as the HTTPS reverse-proxy container for home LAN hosting.
  - [x] Add service status checks and structured operational logging.
  - [x] Publish versioned production images after successful CI and document manual deployment.
  - [x] Add database backup and safe restore tooling.
  - [x] Schedule local database backups at startup and every 40 days.
  - [x] Add a verified, backup-first home deployment script.
  - [x] Add an authenticated admin dashboard for backup status, listing, and manual backups.
  - [x] Let administrators restore a selected recent archive into a new database.
  - [x] Add an administrator dashboard link to the signed-in app.
  - [x] Add confirmed administrator cleanup of backup archives.
  - [x] Write a project handover and recovery guide.
  - [ ] Apply login limits per LAN device using trusted proxies; verify from two actual devices after deployment.
  - [x] Add note search and tags.
- [ ] 9. Rebuild selected cloud components on AWS to deepen cloud knowledge.

## Current focus

Review and commit the admin dashboard and restore-to-copy changes; the home server is running the tested local build.
