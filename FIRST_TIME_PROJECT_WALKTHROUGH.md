# Cloud Notes: write the project from scratch

This guide explains the authored files in the order we would create them in a
new project. Each section first states the problem that exists at that point,
then gives the complete file, then explains the decisions in it.

It covers application source, tests, container configuration, and operational
scripts. Generated files such as `package-lock.json`, compiled `dist/`
output, container volumes, and local secret files are intentionally excluded:
they are not handwritten application design.

## 1. Establish one workspace for the API and web app

### `package.json`

**Why write this first?** We want one command to develop, build, lint, and
test both halves of the app. npm workspaces let the root project coordinate the
two independently runnable applications below `apps/`.

```json
{
  "name": "cloud-version-control-learning-project",
  "version": "0.1.0",
  "private": true,
  "description": "A full-stack learning project for cloud development and version control.",
  "workspaces": [
    "apps/*"
  ],
  "scripts": {
    "dev": "concurrently --names api,web --prefix-colors blue,green \"npm run dev --workspace=@cloud-learning/api\" \"npm run dev --workspace=@cloud-learning/web\"",
    "migrate": "npm run migrate --workspace=@cloud-learning/api",
    "prod": "docker compose --env-file .env.production --file compose.production.yaml up --build",
    "lint": "eslint apps",
    "build": "npm run build --workspaces",
    "test": "npm run test --workspaces --if-present",
    "start": "npm run start --workspace=@cloud-learning/api"
  },
  "engines": {
    "node": ">=20"
  },
  "devDependencies": {
    "@eslint/js": "^10.0.1",
    "concurrently": "^9.1.2",
    "eslint": "^10.15.0",
    "eslint-plugin-react-hooks": "^7.1.1",
    "eslint-plugin-react-refresh": "^0.5.8",
    "globals": "^17.14.0",
    "typescript-eslint": "^8.73.0"
  }
}
```

The `workspaces` entry tells npm that every package in `apps/*` belongs to
this repository. `concurrently` makes `npm run dev` start the API and Vite
server together, while `--workspace` targets a single package. Keeping
shared developer tooling here avoids installing ESLint separately inside both
applications.

### `apps/api/package.json`

**What problem comes next?** The API needs its own dependencies and commands.
It is a Node program, not a browser bundle, so it has a different runtime and
build process from React.

```json
{
  "name": "@cloud-learning/api",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/server.ts",
    "migrate": "tsx src/migrate.ts",
    "build": "tsc --project tsconfig.json",
    "test": "vitest run",
    "start": "node dist/server.js"
  },
  "dependencies": {
    "@fastify/cookie": "^11.1.5",
    "@fastify/cors": "^11.0.0",
    "@fastify/rate-limit": "^11.3.0",
    "bcryptjs": "^3.0.3",
    "fastify": "^5.2.0",
    "pg": "^8.23.1"
  },
  "devDependencies": {
    "@types/node": "^22.10.5",
    "@types/pg": "^8.23.1",
    "tsx": "^4.19.2",
    "typescript": "^5.7.2",
    "vitest": "^5.1.0"
  }
}
```

`type: "module"` lets the API use modern `import` syntax. During development
`tsx watch` runs TypeScript directly and restarts after edits. In production,
`tsc` creates JavaScript in `dist/`, which the `start` command runs. The
runtime dependencies map directly to features: Fastify for HTTP, pg for
PostgreSQL, bcrypt for passwords, and Fastify plugins for cookie, cross-origin,
and rate-limit behavior.

### `apps/web/package.json`

**Why is this separate?** The web app executes in the browser. It must bundle
React, test against a simulated browser, and produce static files for a web
server to host.

```json
{
  "name": "@cloud-learning/web",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "test": "vitest run",
    "preview": "vite preview"
  },
  "dependencies": {
    "@vitejs/plugin-react": "^4.3.4",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "vite": "^6.0.5"
  },
  "devDependencies": {
    "@testing-library/jest-dom": "^7.0.1",
    "@testing-library/react": "^16.3.3",
    "@types/react": "^18.3.18",
    "@types/react-dom": "^18.3.5",
    "jsdom": "^31.0.1",
    "typescript": "^5.7.2",
    "vitest": "^5.1.1"
  }
}
```

`tsc -b` type-checks the linked TypeScript configurations before Vite creates
the production browser bundle. React Testing Library is included because tests
should ask what a user can see and do, rather than reach into React internals.

## 2. Enforce a baseline before application code exists

### `eslint.config.mjs`

**Why create linting now?** It is cheaper to prevent common mistakes as the
project grows than to discover them during deployment.

```js
import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/coverage/**', '**/node_modules/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['apps/api/**/*.ts'],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: {
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
);
```

The configuration distinguishes Node globals in the API from browser globals
in React. That is why `process` is valid server-side but browser code does
not silently assume it exists. The React Hooks rules catch invalid hook calls
and missing effect dependencies. A leading underscore intentionally marks a
variable as unused, which is useful when implementing a required interface.

### `apps/api/tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "rootDir": "src",
    "outDir": "dist",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true
  },
  "include": ["src"],
  "exclude": ["src/**/*.test.ts"]
}
```

This says the API is modern Node code. `rootDir` and `outDir` give the
compiler a predictable source-to-output mapping. `strict` asks TypeScript to
make us handle possible `null`, missing properties, and unsafe values instead
of allowing bugs to become runtime surprises. Tests are excluded because Vitest
runs their TypeScript itself.

### `apps/web/tsconfig.json`

```json
{
  "files": [],
  "references": [
    { "path": "./tsconfig.app.json" },
    { "path": "./tsconfig.node.json" }
  ]
}
```

The web project has two environments: browser application code and Node-based
Vite configuration. This small root file points TypeScript to separate rules
for each environment.

### `apps/web/tsconfig.app.json`

```json
{
  "compilerOptions": {
    "tsBuildInfoFile": "./node_modules/.tmp/tsconfig.app.tsbuildinfo",
    "target": "ES2020",
    "useDefineForClassFields": true,
    "lib": ["ES2020", "DOM", "DOM.Iterable"],
    "allowJs": false,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "allowSyntheticDefaultImports": true,
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "allowImportingTsExtensions": false,
    "verbatimModuleSyntax": true,
    "moduleDetection": "force",
    "noEmit": true,
    "jsx": "react-jsx"
  },
  "include": ["src"],
  "exclude": ["src/**/*.test.ts", "src/**/*.test.tsx"]
}
```

This is deliberately browser-oriented: its `lib` includes DOM types, JSX is
enabled for React, and `noEmit` lets Vite own bundle creation. The unused
local and parameter rules make the browser code easier to keep tidy.

### `apps/web/tsconfig.node.json`

```json
{
  "compilerOptions": {
    "tsBuildInfoFile": "./node_modules/.tmp/tsconfig.node.tsbuildinfo",
    "target": "ES2022",
    "lib": ["ES2023"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "Bundler",
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "moduleDetection": "force",
    "noEmit": true
  },
  "include": ["vite.config.ts"]
}
```

Only the Vite configuration uses this file. Separating it avoids accidentally
making server-only Node APIs available in React components.

### `apps/web/vite.config.ts`

```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiProxyTarget = process.env.API_PROXY_TARGET ?? 'http://localhost:3001';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': apiProxyTarget,
    },
  },
});
```

We configure a proxy before writing browser fetch calls. The React code can
always request `/api/notes`; locally Vite forwards it to port 3001, while
inside Docker the environment variable changes the target to the API container.
This keeps API addresses out of UI components and avoids development CORS
friction.

### `apps/api/vitest.config.ts`

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
  },
});
```

API tests run in Vitest's Node environment. The filename pattern keeps browser
tests out of this package.

### `apps/web/vitest.config.ts`

```ts
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.tsx'],
    setupFiles: ['./src/test/setup.ts'],
  },
});
```

The web tests need a DOM, so they use jsdom. They also load the same React
plugin as the app, allowing test files to understand JSX.

### `apps/web/index.html`

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="description" content="Cloud and version-control learning project" />
    <title>Cloud Learning Project</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

This is the only HTML page Vite serves directly. React takes control of the
`root` element, and all later screen changes happen through React rather than
separate HTML pages.

## 3. Give PostgreSQL a safe, repeatable schema

### `apps/api/src/migrate.ts`

**Why does this exist separately from the server?** Starting the web API should
not be the only way to change database structure. A dedicated command lets a
developer, CI job, or container apply pending schema changes before serving
traffic.

```ts
import { runMigrations } from './migrations.js';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL must be set before running migrations.');
}

const appliedMigrations = await runMigrations(databaseUrl);
console.info(
  appliedMigrations.length === 0
    ? 'Database schema is already up to date.'
    : `Applied migrations: ${appliedMigrations.join(', ')}`,
);
```

This file is intentionally short: it checks for the required connection string,
delegates the real work, and prints a human-readable result. That makes
`npm run migrate` both repeatable and useful in automated logs.

### `apps/api/src/migrations.ts`

**How do we prevent the same SQL file from running twice?** Track every applied
filename in the database, and lock migration work so two API containers cannot
apply the same change simultaneously.

```ts
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

const migrationsDirectory = fileURLToPath(new URL('../migrations/', import.meta.url));
const migrationFilePattern = /^\d+_[a-z0-9_]+\.sql$/;
const migrationLockId = 7_031_014_211;

type MigrationRow = {
  name: string;
};

/** Applies each numbered SQL migration once and returns files applied during this run. */
export async function runMigrations(connectionString: string): Promise<string[]> {
  const pool = new Pool({ connectionString });
  const client = await pool.connect();
  const appliedMigrations: string[] = [];

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await client.query('SELECT pg_advisory_lock($1::bigint)', [migrationLockId]);

    const migrationFiles = (await readdir(migrationsDirectory))
      .filter((fileName) => migrationFilePattern.test(fileName))
      .sort((first, second) => first.localeCompare(second));

    for (const fileName of migrationFiles) {
      const alreadyApplied = await client.query<MigrationRow>(
        'SELECT name FROM schema_migrations WHERE name = $1',
        [fileName],
      );

      if (alreadyApplied.rows[0]) continue;

      const sql = await readFile(join(migrationsDirectory, fileName), 'utf8');

      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [fileName]);
        await client.query('COMMIT');
        appliedMigrations.push(fileName);
      } catch (error: unknown) {
        await client.query('ROLLBACK');
        throw error;
      }
    }

    return appliedMigrations;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1::bigint)', [migrationLockId]).catch(() => undefined);
    client.release();
    await pool.end();
  }
}
```

The migration runner creates a tiny bookkeeping table first. It scans and sorts
only correctly named numbered SQL files, then wraps each new migration in its
own transaction. If a migration fails, PostgreSQL rolls back that migration
instead of leaving half of its statements applied. The advisory lock matters in
production: two containers may start together, but only one may change schema.

### `apps/api/migrations/001_initial_schema.sql`

**What durable data do we need before building routes?** Accounts, private
notes, and server-side sessions.

```sql
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email VARCHAR(254) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notes (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(120) NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE notes ADD COLUMN IF NOT EXISTS user_id UUID;

CREATE INDEX IF NOT EXISTS notes_user_id_created_at_idx
  ON notes (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS token_hash TEXT;
DELETE FROM sessions WHERE token_hash IS NULL;
ALTER TABLE sessions ALTER COLUMN token_hash SET NOT NULL;

CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);
```

The foreign keys express ownership directly in the database. A note cannot
belong to a nonexistent user, and deleting a user removes their notes and
sessions. The notes index matches the normal query pattern: find one user's
newest notes. A session stores a hash rather than a browser token, so a copied
database row cannot be replayed as a login cookie.

### `apps/api/migrations/002_note_tags.sql`

```sql
ALTER TABLE notes ADD COLUMN tags TEXT[] NOT NULL DEFAULT '{}';
```

We add a new migration instead of editing the first one because real databases
may already have run migration 001. The non-null default gives every existing
note an empty tag list, so old records remain valid immediately.

### `apps/api/migrations/003_admin_backups.sql`

```sql
ALTER TABLE users ADD COLUMN is_admin BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE backup_jobs (
  id UUID PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('manual', 'scheduled')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'failed')),
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  file_name TEXT,
  error_message TEXT
);

CREATE UNIQUE INDEX backup_jobs_one_active ON backup_jobs ((true))
  WHERE status IN ('pending', 'running');
```

This migration adds an explicit administrator flag; no account becomes an
administrator automatically. The partial unique index is a compact database
rule that permits historical jobs but only one queued or running backup.

### `apps/api/migrations/004_restore_jobs.sql`

```sql
CREATE TABLE restore_jobs (
  id UUID PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'completed', 'failed')),
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  archive_name TEXT NOT NULL,
  target_database TEXT NOT NULL UNIQUE,
  error_message TEXT
);

CREATE UNIQUE INDEX restore_jobs_one_active ON restore_jobs ((true))
  WHERE status IN ('pending', 'running');
```

A restore is another asynchronous job. Crucially, it records a generated
`target_database` instead of taking one from the browser, preventing a restore
request from overwriting the live database.

## 4. Define storage contracts, then implement them

### `apps/api/src/notes.ts`

```ts
import { randomUUID } from 'node:crypto';

export type Note = {
  id: string;
  title: string;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
};

export type CreateNoteInput = {
  title: string;
  content: string;
  tags?: string[];
};

export interface NotesRepository {
  list(userId: string): Promise<Note[]>;
  create(userId: string, input: CreateNoteInput): Promise<Note>;
  update(userId: string, id: string, input: CreateNoteInput): Promise<Note | null>;
  delete(userId: string, id: string): Promise<boolean>;
}

/**
 * Temporary storage used only by fast in-process tests.
 */
export class NotesStore implements NotesRepository {
  private readonly notes: Array<Note & { userId: string }> = [];

  async list(userId: string): Promise<Note[]> {
    return this.notes.filter((note) => note.userId === userId).sort(
      (first, second) => Date.parse(second.createdAt) - Date.parse(first.createdAt),
    ).map(({ userId: _userId, ...note }) => note);
  }

  async create(userId: string, input: CreateNoteInput): Promise<Note> {
    const timestamp = new Date().toISOString();
    const note: Note = {
      id: randomUUID(),
      title: input.title,
      content: input.content,
      tags: input.tags ?? [],
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    this.notes.push({ ...note, userId });
    return note;
  }

  async update(userId: string, id: string, input: CreateNoteInput): Promise<Note | null> {
    const note = this.notes.find((candidate) => candidate.id === id && candidate.userId === userId);

    if (!note) return null;

    note.title = input.title;
    note.content = input.content;
    if (input.tags !== undefined) note.tags = input.tags;
    note.updatedAt = new Date().toISOString();
    const { userId: _userId, ...publicNote } = note;
    return publicNote;
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const noteIndex = this.notes.findIndex(
      (candidate) => candidate.id === id && candidate.userId === userId,
    );

    if (noteIndex === -1) return false;

    this.notes.splice(noteIndex, 1);
    return true;
  }
}
```

Write the interface before SQL. It tells us every storage choice must enforce
user ownership. `NotesStore` is not production storage; it is a small,
fast test double that obeys the same contract, helping route tests run without
PostgreSQL when that is useful.

### `apps/api/src/auth.ts`

```ts
export type User = {
  id: string;
  email: string;
  createdAt: string;
};

export type UserWithPassword = User & {
  passwordHash: string;
};

export interface AuthRepository {
  createUser(email: string, passwordHash: string): Promise<User | null>;
  findUserByEmail(email: string): Promise<UserWithPassword | null>;
  createSession(userId: string): Promise<string>;
  findUserBySessionToken(sessionToken: string): Promise<User | null>;
  deleteSessionByToken(sessionToken: string): Promise<void>;
  isAdmin(userId: string): Promise<boolean>;
}
```

The public `User` deliberately excludes the password hash. Only the login
flow receives `UserWithPassword`, and it needs that field solely to compare
the submitted password. This type distinction makes it harder to accidentally
send a hash in an API response.

### `apps/api/src/postgres-notes-repository.ts`

```ts
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import type { CreateNoteInput, Note, NotesRepository } from './notes.js';

type NoteRow = {
  id: string;
  title: string;
  content: string;
  tags: string[];
  created_at: Date;
  updated_at: Date;
};

function mapNote(row: NoteRow): Note {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    tags: row.tags,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

/** PostgreSQL-backed notes storage used by the running API. */
export class PostgresNotesRepository implements NotesRepository {
  private constructor(private readonly pool: Pool) {}

  static async connect(connectionString: string): Promise<PostgresNotesRepository> {
    return new PostgresNotesRepository(new Pool({ connectionString }));
  }

  async list(userId: string): Promise<Note[]> {
    const result = await this.pool.query<NoteRow>(`
      SELECT id, title, content, tags, created_at, updated_at
      FROM notes
      WHERE user_id = $1
      ORDER BY created_at DESC, id DESC
    `, [userId]);

    return result.rows.map(mapNote);
  }

  async create(userId: string, input: CreateNoteInput): Promise<Note> {
    const result = await this.pool.query<NoteRow>(`
      INSERT INTO notes (id, user_id, title, content, tags)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, title, content, tags, created_at, updated_at
    `, [randomUUID(), userId, input.title, input.content, input.tags ?? []]);

    return mapNote(result.rows[0]);
  }

  async update(userId: string, id: string, input: CreateNoteInput): Promise<Note | null> {
    const result = await this.pool.query<NoteRow>(`
      UPDATE notes
      SET title = $3, content = $4, tags = COALESCE($5::text[], tags), updated_at = NOW()
      WHERE id = $1 AND user_id = $2
      RETURNING id, title, content, tags, created_at, updated_at
    `, [id, userId, input.title, input.content, input.tags ?? null]);

    return result.rows[0] ? mapNote(result.rows[0]) : null;
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const result = await this.pool.query(
      'DELETE FROM notes WHERE id = $1 AND user_id = $2',
      [id, userId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async checkConnection(): Promise<void> {
    const query = { text: 'SELECT 1', query_timeout: 3000 };
    await this.pool.query(query);
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}
```

This is the real implementation of the notes contract. Every value is passed as
a PostgreSQL parameter, never inserted into a SQL string. Every read, update,
and delete includes `user_id`, which means an authenticated user cannot act
on another user’s note simply by guessing its UUID.


### `apps\api\src\postgres-auth-repository.ts`

**First-time purpose.** Authentication needs a durable user store and server-side sessions. We generate a random session secret for the browser but store only its SHA-256 hash in PostgreSQL, so a database row is not itself a valid login cookie.

```ts
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import type { AuthRepository, User, UserWithPassword } from './auth.js';

type UserRow = {
  id: string;
  email: string;
  password_hash: string;
  created_at: Date;
};

type ParsedSessionToken = {
  sessionId: string;
  secretHash: string;
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function hashSessionSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

function parseSessionToken(sessionToken: string): ParsedSessionToken | null {
  const [sessionId, secret, ...remainder] = sessionToken.split('.');

  if (!sessionId || !secret || remainder.length > 0 || !uuidPattern.test(sessionId)) return null;
  if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) return null;

  return { sessionId, secretHash: hashSessionSecret(secret) };
}

function mapUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    createdAt: row.created_at.toISOString(),
  };
}

/** PostgreSQL-backed users and opaque browser sessions. */
export class PostgresAuthRepository implements AuthRepository {
  private constructor(private readonly pool: Pool) {}

  static async connect(connectionString: string): Promise<PostgresAuthRepository> {
    return new PostgresAuthRepository(new Pool({ connectionString }));
  }

  async createUser(email: string, passwordHash: string): Promise<User | null> {
    const result = await this.pool.query<UserRow>(`
      INSERT INTO users (id, email, password_hash)
      VALUES ($1, $2, $3)
      ON CONFLICT (email) DO NOTHING
      RETURNING id, email, password_hash, created_at
    `, [randomUUID(), email, passwordHash]);

    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async findUserByEmail(email: string): Promise<UserWithPassword | null> {
    const result = await this.pool.query<UserRow>(`
      SELECT id, email, password_hash, created_at
      FROM users
      WHERE email = $1
    `, [email]);
    const user = result.rows[0];

    if (!user) return null;

    return { ...mapUser(user), passwordHash: user.password_hash };
  }

  async createSession(userId: string): Promise<string> {
    const sessionId = randomUUID();
    const secret = randomBytes(32).toString('base64url');
    const sessionToken = `${sessionId}.${secret}`;

    await this.pool.query('DELETE FROM sessions WHERE expires_at <= NOW()');
    await this.pool.query(`
      INSERT INTO sessions (id, user_id, token_hash, expires_at)
      VALUES ($1, $2, $3, NOW() + INTERVAL '7 days')
    `, [sessionId, userId, hashSessionSecret(secret)]);

    return sessionToken;
  }

  async findUserBySessionToken(sessionToken: string): Promise<User | null> {
    const parsedToken = parseSessionToken(sessionToken);
    if (!parsedToken) return null;

    const result = await this.pool.query<UserRow>(`
      SELECT users.id, users.email, users.password_hash, users.created_at
      FROM sessions
      INNER JOIN users ON users.id = sessions.user_id
      WHERE sessions.id = $1 AND sessions.token_hash = $2 AND sessions.expires_at > NOW()
    `, [parsedToken.sessionId, parsedToken.secretHash]);

    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async deleteSessionByToken(sessionToken: string): Promise<void> {
    const parsedToken = parseSessionToken(sessionToken);
    if (!parsedToken) return;

    await this.pool.query(
      'DELETE FROM sessions WHERE id = $1 AND token_hash = $2',
      [parsedToken.sessionId, parsedToken.secretHash],
    );
  }

  async deleteUser(userId: string): Promise<void> {
    await this.pool.query('DELETE FROM users WHERE id = $1', [userId]);
  }

  async isAdmin(userId: string): Promise<boolean> {
    const result = await this.pool.query<{ is_admin: boolean }>('SELECT is_admin FROM users WHERE id = $1', [userId]);
    return result.rows[0]?.is_admin === true;
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}
```


### `apps\api\src\admin-backups.ts`

**First-time purpose.** The dashboard needs a narrow service for listing backup files and queueing database jobs. It never executes arbitrary filesystem paths or shell commands from a browser request.

```ts
import { randomUUID } from 'node:crypto';
import { readdir, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { Pool } from 'pg';

export type BackupArchive = { name: string; size: number; modifiedAt: string };
export type BackupJob = { id: string; source: string; status: string; requestedAt: string; completedAt: string | null; fileName: string | null; error: string | null };
export type RestoreJob = { id: string; status: string; requestedAt: string; completedAt: string | null; archiveName: string; targetDatabase: string; error: string | null };
export interface AdminBackups {
  listArchives(): Promise<BackupArchive[]>;
  listJobs(): Promise<BackupJob[]>;
  requestBackup(userId: string): Promise<boolean>;
  listRestores(): Promise<RestoreJob[]>;
  requestRestore(userId: string, archiveName: string): Promise<'queued' | 'missing' | 'busy'>;
}

export class PostgresAdminBackups implements AdminBackups {
  private readonly pool: Pool;
  constructor(connectionString: string, private readonly directory: string) {
    this.pool = new Pool({ connectionString });
  }

  async listArchives(): Promise<BackupArchive[]> {
    const names = await readdir(this.directory);
    const archives: BackupArchive[] = [];
    for (const name of names) {
      if (!/^cloud-notes-[A-Za-z0-9-]+\.dump$/.test(name)) continue;
      try {
        const file = await lstat(join(this.directory, name));
        if (file.isFile()) archives.push({ name, size: file.size, modifiedAt: file.mtime.toISOString() });
      } catch (error: unknown) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    return archives.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  }

  async listJobs(): Promise<BackupJob[]> {
    const result = await this.pool.query<{ id: string; source: string; status: string; requested_at: Date; completed_at: Date | null; file_name: string | null; error_message: string | null }>(
      'SELECT id, source, status, requested_at, completed_at, file_name, error_message FROM backup_jobs ORDER BY requested_at DESC LIMIT 50',
    );
    return result.rows.map((row) => ({ id: row.id, source: row.source, status: row.status, requestedAt: row.requested_at.toISOString(), completedAt: row.completed_at?.toISOString() ?? null, fileName: row.file_name, error: row.error_message }));
  }

  async requestBackup(userId: string): Promise<boolean> {
    const result = await this.pool.query("INSERT INTO backup_jobs (id, source, status, requested_by) VALUES ($1, 'manual', 'pending', $2) ON CONFLICT DO NOTHING RETURNING id", [randomUUID(), userId]);
    return (result.rowCount ?? 0) === 1;
  }

  async listRestores(): Promise<RestoreJob[]> {
    const result = await this.pool.query<{ id: string; status: string; requested_at: Date; completed_at: Date | null; archive_name: string; target_database: string; error_message: string | null }>(
      'SELECT id, status, requested_at, completed_at, archive_name, target_database, error_message FROM restore_jobs ORDER BY requested_at DESC LIMIT 50',
    );
    return result.rows.map((row) => ({ id: row.id, status: row.status, requestedAt: row.requested_at.toISOString(), completedAt: row.completed_at?.toISOString() ?? null, archiveName: row.archive_name, targetDatabase: row.target_database, error: row.error_message }));
  }

  async requestRestore(userId: string, archiveName: string): Promise<'queued' | 'missing' | 'busy'> {
    if (!(await this.listArchives()).some((archive) => archive.name === archiveName)) return 'missing';
    const id = randomUUID();
    const target = `restore_${id.replaceAll('-', '')}`;
    const result = await this.pool.query("INSERT INTO restore_jobs (id, status, requested_by, archive_name, target_database) VALUES ($1, 'pending', $2, $3, $4) ON CONFLICT DO NOTHING RETURNING id", [id, userId, archiveName, target]);
    return (result.rowCount ?? 0) === 1 ? 'queued' : 'busy';
  }

  close(): Promise<void> { return this.pool.end(); }
}
```


### `apps\api\src\admin-role.ts`

**First-time purpose.** Administrator status must be granted by the server operator, not through a web form. This command is deliberately run inside the API container.

```ts
import { Pool } from 'pg';

const email = process.argv[2]?.trim().toLowerCase();
const action = process.argv[3] ?? 'grant';
if (!process.env.DATABASE_URL || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !['grant', 'revoke'].includes(action)) {
  throw new Error('Usage: admin-role <existing-email> [grant|revoke] with DATABASE_URL set.');
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const result = await pool.query('UPDATE users SET is_admin = $1 WHERE email = $2 RETURNING id', [action === 'grant', email]);
  if (result.rowCount !== 1) throw new Error('No existing account matched that email.');
  console.info(action === 'grant' ? 'Administrator access granted.' : 'Administrator access revoked.');
} finally {
  await pool.end();
}
```


### `apps\api\src\server.ts`

**First-time purpose.** This is the composition root: create real repositories, put them into the HTTP application, and close pools cleanly when the process stops.

```ts
import { buildApp } from './app.js';
import { PostgresAdminBackups } from './admin-backups.js';
import { PostgresAuthRepository } from './postgres-auth-repository.js';
import { PostgresNotesRepository } from './postgres-notes-repository.js';

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? '0.0.0.0';
const databaseUrl = process.env.DATABASE_URL;

try {
  if (!databaseUrl) throw new Error('DATABASE_URL must be set to start the API.');

  const authRepository = await PostgresAuthRepository.connect(databaseUrl);
  const notesRepository = await PostgresNotesRepository.connect(databaseUrl);
  const adminBackups = new PostgresAdminBackups(databaseUrl, process.env.BACKUP_DIRECTORY ?? '/backups');
  const app = buildApp({ notesRepository, authRepository, adminBackups, adminOrigin: process.env.ADMIN_ORIGIN, checkDatabase: () => notesRepository.checkConnection(), trustedProxy: process.env.TRUSTED_PROXY });
  app.addHook('onClose', async () => {
    await notesRepository.close();
    await authRepository.close();
    await adminBackups.close();
  });
  await app.listen({ port, host });
} catch (error) {
  console.error(error);
  process.exit(1);
}
```


### `apps\api\src\app.ts`

**First-time purpose.** This is the HTTP boundary. Start with validation and reusable authorization helpers, then declare routes that translate browser requests into repository calls and meaningful HTTP responses.

```ts
import { compare, hash } from 'bcryptjs';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import type { AdminBackups } from './admin-backups.js';
import type { AuthRepository, User } from './auth.js';
import type { CreateNoteInput, NotesRepository } from './notes.js';

const sessionCookieName = 'cloud_notes_session';
const sessionLifetimeSeconds = 60 * 60 * 24 * 7;

type CredentialsBody = {
  email?: unknown;
  password?: unknown;
};

type CreateNoteBody = {
  title?: unknown;
  content?: unknown;
  tags?: unknown;
};

type NoteParams = {
  id: string;
};

type BuildAppOptions = {
  notesRepository: NotesRepository;
  authRepository: AuthRepository;
  checkDatabase: () => Promise<void>;
  trustedProxy?: string;
  adminBackups?: AdminBackups;
  adminOrigin?: string;
};

function validateCredentials(body: CredentialsBody): { email: string; password: string } | null {
  if (typeof body.email !== 'string' || typeof body.password !== 'string') return null;

  const email = body.email.trim().toLowerCase();
  const password = body.password;
  const emailIsValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  if (!emailIsValid || password.length < 8 || password.length > 72) return null;

  return { email, password };
}

function validateCreateNote(body: CreateNoteBody): CreateNoteInput | null {
  if (typeof body.title !== 'string' || typeof body.content !== 'string') return null;

  const title = body.title.trim();
  const content = body.content.trim();

  if (!title || !content || title.length > 120 || content.length > 10_000) return null;

  if (body.tags !== undefined) {
    if (!Array.isArray(body.tags) || body.tags.length > 10 || body.tags.some((tag: unknown) => typeof tag !== 'string' || !tag.trim() || tag.trim().length > 30)) return null;
    const tags = [...new Set((body.tags as string[]).map((tag) => tag.trim().toLowerCase()))];
    return { title, content, tags };
  }

  return { title, content };
}

export function buildApp({ notesRepository, authRepository, checkDatabase, trustedProxy, adminBackups, adminOrigin }: BuildAppOptions) {
  const app = Fastify({ trustProxy: trustedProxy || false, logger: { redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers.set-cookie'] } });

  app.register(cookie);
  app.register(cors, { origin: true });
  app.register(rateLimit, { global: false });

  function setSessionCookie(reply: FastifyReply, sessionToken: string) {
    reply.setCookie(sessionCookieName, sessionToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: sessionLifetimeSeconds,
      priority: 'high',
    });
  }

  async function currentUser(request: FastifyRequest): Promise<User | null> {
    const sessionId = request.cookies[sessionCookieName];
    return sessionId ? authRepository.findUserBySessionToken(sessionId) : null;
  }

  async function requireUser(request: FastifyRequest, reply: FastifyReply): Promise<User | null> {
    const user = await currentUser(request);

    if (!user) reply.code(401).send({ message: 'You must be logged in to use notes.' });

    return user;
  }

  async function requireAdmin(request: FastifyRequest, reply: FastifyReply): Promise<User | null> {
    reply.header('Cache-Control', 'no-store');
    const user = await currentUser(request);
    if (!user) { reply.code(401).send({ message: 'Sign in to continue.' }); return null; }
    if (!(await authRepository.isAdmin(user.id))) { reply.code(403).send({ message: 'Administrator access required.' }); return null; }
    return user;
  }

  app.get('/api/health', async () => ({
    status: 'ok',
    service: 'api',
    timestamp: new Date().toISOString(),
  }));

  app.get('/api/status', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    try {
      await checkDatabase();
      return { api: 'available', database: 'available' };
    } catch {
      request.log.warn({ event: 'database_status_check_failed', service: 'database' }, 'Database status check failed');
      return reply.code(503).send({ api: 'available', database: 'unavailable' });
    }
  });

  app.get('/api/admin/backups', async (request, reply) => {
    if (!(await requireAdmin(request, reply))) return;
    if (!adminBackups) return reply.code(503).send({ message: 'Backup administration is unavailable.' });
    try {
      const [archives, jobs, restores] = await Promise.all([adminBackups.listArchives(), adminBackups.listJobs(), adminBackups.listRestores()]);
      return { archives, jobs, restores };
    } catch {
      request.log.error({ event: 'admin_backup_list_failed' }, 'Backup listing failed');
      return reply.code(503).send({ message: 'Could not load backup information.' });
    }
  });

  app.after(() => app.post('/api/admin/backups', {
    config: { rateLimit: { max: 3, timeWindow: '15 minutes' } },
  }, async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return;
    if (!adminOrigin || request.headers.origin !== adminOrigin || request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return reply.code(403).send({ message: 'Request origin is not allowed.' });
    }
    if (!adminBackups) return reply.code(503).send({ message: 'Backup administration is unavailable.' });
    try {
      if (!(await adminBackups.requestBackup(user.id))) return reply.code(409).send({ message: 'A backup is already queued or running.' });
      request.log.info({ event: 'admin_backup_requested', userId: user.id }, 'Manual backup requested');
      return reply.code(202).send({ message: 'Backup queued.' });
    } catch {
      request.log.error({ event: 'admin_backup_request_failed' }, 'Backup request failed');
      return reply.code(503).send({ message: 'Could not queue backup.' });
    }
  }));

  app.after(() => app.post<{ Body: { archiveName?: unknown } }>('/api/admin/restores', {
    config: { rateLimit: { max: 3, timeWindow: '15 minutes' } },
  }, async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return;
    if (!adminOrigin || request.headers.origin !== adminOrigin || request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return reply.code(403).send({ message: 'Request origin is not allowed.' });
    }
    const archiveName = request.body?.archiveName;
    if (typeof archiveName !== 'string' || !/^cloud-notes-[A-Za-z0-9-]+\.dump$/.test(archiveName) || archiveName.length > 200) {
      return reply.code(400).send({ message: 'Choose a valid backup archive.' });
    }
    if (!adminBackups) return reply.code(503).send({ message: 'Backup administration is unavailable.' });
    try {
      const result = await adminBackups.requestRestore(user.id, archiveName);
      if (result === 'missing') return reply.code(404).send({ message: 'Backup archive not found.' });
      if (result === 'busy') return reply.code(409).send({ message: 'A restore is already queued or running.' });
      request.log.info({ event: 'admin_restore_requested', userId: user.id }, 'Restore to new database requested');
      return reply.code(202).send({ message: 'Restore queued.' });
    } catch {
      request.log.error({ event: 'admin_restore_request_failed' }, 'Restore request failed');
      return reply.code(503).send({ message: 'Could not queue restore.' });
    }
  }));

  app.post<{ Body: CredentialsBody }>('/api/auth/register', async (request, reply) => {
    const credentials = validateCredentials(request.body ?? {});

    if (!credentials) {
      return reply.code(400).send({
        message: 'Enter a valid email and a password between 8 and 72 characters.',
      });
    }

    const user = await authRepository.createUser(
      credentials.email,
      await hash(credentials.password, 10),
    );

    if (!user) return reply.code(409).send({ message: 'An account with that email already exists.' });

    setSessionCookie(reply, await authRepository.createSession(user.id));
    return reply.code(201).send(user);
  });

  app.after(() => app.post<{ Body: CredentialsBody }>('/api/auth/login', {
    config: { rateLimit: { max: 10, timeWindow: '15 minutes' } },
  }, async (request, reply) => {
    const credentials = validateCredentials(request.body ?? {});

    if (!credentials) return reply.code(401).send({ message: 'Email or password is incorrect.' });

    const user = await authRepository.findUserByEmail(credentials.email);
    const passwordMatches = user ? await compare(credentials.password, user.passwordHash) : false;

    if (!user || !passwordMatches) {
      return reply.code(401).send({ message: 'Email or password is incorrect.' });
    }

    setSessionCookie(reply, await authRepository.createSession(user.id));
    return { id: user.id, email: user.email, createdAt: user.createdAt };
  }));

  app.post('/api/auth/logout', async (request, reply) => {
    const sessionId = request.cookies[sessionCookieName];

    if (sessionId) await authRepository.deleteSessionByToken(sessionId);

    reply.clearCookie(sessionCookieName, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      priority: 'high',
    });
    return reply.code(204).send();
  });

  app.get('/api/auth/me', async (request, reply) => {
    const user = await currentUser(request);
    return user ?? reply.code(401).send({ message: 'You are not logged in.' });
  });

  app.get('/api/notes', async (request, reply) => {
    const user = await requireUser(request, reply);
    return user ? notesRepository.list(user.id) : undefined;
  });

  app.post<{ Body: CreateNoteBody }>('/api/notes', async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!user) return;

    const input = validateCreateNote(request.body ?? {});

    if (!input) {
      return reply.code(400).send({
        message: 'A title and content are required. Use up to 10 tags of at most 30 characters each.',
      });
    }

    return reply.code(201).send(await notesRepository.create(user.id, input));
  });

  app.patch<{ Params: NoteParams; Body: CreateNoteBody }>('/api/notes/:id', async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!user) return;

    const input = validateCreateNote(request.body ?? {});

    if (!input) {
      return reply.code(400).send({
        message: 'A title and content are required. Use up to 10 tags of at most 30 characters each.',
      });
    }

    const updatedNote = await notesRepository.update(user.id, request.params.id, input);

    if (!updatedNote) return reply.code(404).send({ message: 'Note not found.' });

    return updatedNote;
  });

  app.delete<{ Params: NoteParams }>('/api/notes/:id', async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!user) return;

    if (!(await notesRepository.delete(user.id, request.params.id))) {
      return reply.code(404).send({ message: 'Note not found.' });
    }

    return reply.code(204).send();
  });

  return app;
}
```

The design rule across these files is that browser input is validated before it changes state, and privileged operations require both an authenticated session and server-side authorization.


## 6. Build the browser client after the API contract exists

### `apps\web\src\main.tsx`

**First-time purpose.** React needs one browser entry point. We choose the component from the path so the normal notes app and protected admin interface stay separate.

```tsx
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import Admin from './Admin';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {window.location.pathname === '/admin' ? <Admin /> : <App />}
  </StrictMode>,
);
```


### `apps\web\src\ServiceStatus.tsx`

**First-time purpose.** A loaded page does not prove the API or database is available. This component performs an explicit, time-limited status check and reports the three layers separately.

```tsx
import { useState } from 'react';

type Status = 'idle' | 'checking' | 'healthy' | 'database-down' | 'unreachable';

export default function ServiceStatus() {
  const [status, setStatus] = useState<Status>('idle');

  async function checkStatus() {
    setStatus('checking');
    try {
      const response = await fetch('/api/status', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      const body: unknown = await response.json();
      if (typeof body !== 'object' || body === null || !('api' in body) || body.api !== 'available' || !('database' in body)) {
        throw new Error('Invalid status response');
      }
      if (response.ok && body.database === 'available') setStatus('healthy');
      else if (response.status === 503 && body.database === 'unavailable') setStatus('database-down');
      else throw new Error('Unexpected status response');
    } catch {
      setStatus('unreachable');
    }
  }

  return (
    <section className="service-status card" aria-labelledby="status-heading">
      <h2 id="status-heading">Service status</h2>
      <button type="button" className="secondary-button" onClick={() => void checkStatus()} disabled={status === 'checking'}>
        {status === 'checking' ? 'Checking…' : 'Check status'}
      </button>
      <div aria-live="polite">
        <p>Web app: loaded</p>
        <p>API: {status === 'healthy' || status === 'database-down' ? 'reachable' : status === 'unreachable' ? 'unreachable' : 'not checked'}</p>
        <p>Database: {status === 'healthy' ? 'connected' : status === 'database-down' ? 'unavailable' : 'unknown'}</p>
      </div>
      <p className="status-hint">A loaded page confirms the web app loaded; it does not continuously monitor the server.</p>
    </section>
  );
}
```


### `apps\web\src\App.tsx`

**First-time purpose.** Build the customer-facing interface around state: session state first, then authentication, then note editing and client-side search. Every asynchronous action has loading, success, and error state.

```tsx
import { type FormEvent, useEffect, useState } from 'react';
import ServiceStatus from './ServiceStatus';

type Note = {
  id: string;
  title: string;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
};

type User = {
  id: string;
  email: string;
  createdAt: string;
};

type AuthMode = 'login' | 'register';

async function getErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: unknown };
    if (typeof body.message === 'string') return body.message;
  } catch {
    // Use the status message when the response does not contain JSON.
  }

  return `Request failed with status ${response.status}.`;
}

function formatDate(isoDate: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(isoDate));
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tags, setTags] = useState('');
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [editingNote, setEditingNote] = useState<Note | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function loadNotes() {
    setIsLoading(true);
    setLoadError(null);

    try {
      const response = await fetch('/api/notes');

      if (response.status === 401) {
        setUser(null);
        setNotes([]);
        return;
      }
      if (!response.ok) throw new Error(await getErrorMessage(response));

      setNotes((await response.json()) as Note[]);
    } catch (error: unknown) {
      setLoadError(error instanceof Error ? error.message : 'Could not load notes.');
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    async function loadSession() {
      try {
        const response = await fetch('/api/auth/me');

        if (response.status === 401) return;
        if (!response.ok) throw new Error(await getErrorMessage(response));

        setUser((await response.json()) as User);
        await loadNotes();
      } catch (error: unknown) {
        setAuthError(error instanceof Error ? error.message : 'Could not check your session.');
      } finally {
        setIsCheckingSession(false);
      }
    }

    void loadSession();
  }, []);

  function resetNoteForm() {
    setEditingNote(null);
    setTitle('');
    setContent('');
    setTags('');
    setSubmitError(null);
  }

  function startEditing(note: Note) {
    setEditingNote(note);
    setTitle(note.title);
    setContent(note.content);
    setTags((note.tags ?? []).join(', '));
    setSubmitError(null);
    setSuccessMessage(null);
  }

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError(null);
    setIsAuthenticating(true);

    try {
      const response = await fetch(`/api/auth/${authMode === 'login' ? 'login' : 'register'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      if (!response.ok) throw new Error(await getErrorMessage(response));

      setUser((await response.json()) as User);
      setPassword('');
      await loadNotes();
    } catch (error: unknown) {
      setAuthError(error instanceof Error ? error.message : 'Could not sign you in.');
    } finally {
      setIsAuthenticating(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setNotes([]);
    setSearch('');
    setLoadError(null);
    setSuccessMessage(null);
    resetNoteForm();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    setSuccessMessage(null);

    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();

    if (!trimmedTitle || !trimmedContent) {
      setSubmitError('Please add both a title and note content.');
      return;
    }

    setIsSaving(true);

    try {
      const response = await fetch(editingNote ? `/api/notes/${editingNote.id}` : '/api/notes', {
        method: editingNote ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: trimmedTitle, content: trimmedContent, tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean) }),
      });

      if (!response.ok) throw new Error(await getErrorMessage(response));

      const savedNote = (await response.json()) as Note;

      if (editingNote) {
        setNotes((currentNotes) => currentNotes.map((note) => (
          note.id === savedNote.id ? savedNote : note
        )));
        setSuccessMessage('Note updated.');
      } else {
        setNotes((currentNotes) => [savedNote, ...currentNotes]);
        setSuccessMessage('Note saved.');
      }

      resetNoteForm();
    } catch (error: unknown) {
      setSubmitError(error instanceof Error ? error.message : 'Could not save the note.');
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete(note: Note) {
    if (!window.confirm(`Delete "${note.title}"? This cannot be undone.`)) return;

    setDeletingId(note.id);
    setSubmitError(null);
    setSuccessMessage(null);

    try {
      const response = await fetch(`/api/notes/${note.id}`, { method: 'DELETE' });

      if (!response.ok) throw new Error(await getErrorMessage(response));

      setNotes((currentNotes) => currentNotes.filter((currentNote) => currentNote.id !== note.id));
      if (editingNote?.id === note.id) resetNoteForm();
      setSuccessMessage('Note deleted.');
    } catch (error: unknown) {
      setSubmitError(error instanceof Error ? error.message : 'Could not delete the note.');
    } finally {
      setDeletingId(null);
    }
  }

  if (isCheckingSession) {
    return <main className="auth-shell"><p className="state card">Checking your session…</p></main>;
  }

  const query = search.trim().toLowerCase();
  const visibleNotes = notes.filter((note) => [note.title, note.content, ...(note.tags ?? [])].some((value) => value.toLowerCase().includes(query)));

  if (!user) {
    return (
      <main className="auth-shell">
        <section className="auth-card card" aria-labelledby="auth-heading">
          <p className="eyebrow">Cloud Notes</p>
          <h1 id="auth-heading">{authMode === 'login' ? 'Welcome back.' : 'Create your space.'}</h1>
          <p className="intro">Your account keeps your notes separate from everyone else’s.</p>
          <form onSubmit={handleAuth}>
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={isAuthenticating}
              required
            />
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              maxLength={72}
              disabled={isAuthenticating}
              required
            />
            {authError && <p className="message error" role="alert">{authError}</p>}
            <button type="submit" disabled={isAuthenticating}>
              {isAuthenticating ? 'Please wait…' : authMode === 'login' ? 'Log in' : 'Create account'}
            </button>
          </form>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setAuthMode((mode) => mode === 'login' ? 'register' : 'login');
              setAuthError(null);
            }}
          >
            {authMode === 'login' ? 'Need an account? Sign up' : 'Already have an account? Log in'}
          </button>
        </section>
        <ServiceStatus />
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="page-header">
        <div className="header-row">
          <div>
            <p className="eyebrow">Cloud Notes</p>
            <h1>Write it down. Keep learning.</h1>
          </div>
          <div className="account-actions">
            <span>{user.email}</span>
            <button type="button" className="secondary-button" onClick={() => void handleLogout()}>
              Log out
            </button>
          </div>
        </div>
        <p className="intro">Your notes are private to your account and stored in PostgreSQL.</p>
      </header>

      <div className="workspace">
        <section className="composer card" aria-labelledby="new-note-heading">
          <h2 id="new-note-heading">{editingNote ? 'Edit note' : 'New note'}</h2>
          <form onSubmit={handleSubmit}>
            <label htmlFor="note-title">Title</label>
            <input id="note-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} placeholder="What do you want to remember?" disabled={isSaving} required />
            <label htmlFor="note-content">Content</label>
            <textarea id="note-content" value={content} onChange={(event) => setContent(event.target.value)} maxLength={10_000} placeholder="Write your note here…" rows={7} disabled={isSaving} required />
            <label htmlFor="note-tags">Tags (comma-separated)</label>
            <input id="note-tags" value={tags} onChange={(event) => setTags(event.target.value)} placeholder="cloud, learning" disabled={isSaving} />
            <p className="status-hint">Up to 10 tags, 30 characters each.</p>
            {submitError && <p className="message error" role="alert">{submitError}</p>}
            {successMessage && <p className="message success" role="status">{successMessage}</p>}
            <div className="form-actions">
              <button type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : editingNote ? 'Save changes' : 'Save note'}</button>
              {editingNote && <button type="button" className="secondary-button" onClick={resetNoteForm} disabled={isSaving}>Cancel</button>}
            </div>
          </form>
        </section>

        <section className="notes-panel" aria-labelledby="your-notes-heading">
          <div className="notes-heading">
            <div><p className="section-label">Your collection</p><h2 id="your-notes-heading">Notes</h2></div>
            {!isLoading && !loadError && <span className="note-count">{notes.length}</span>}
          </div>
          <label htmlFor="note-search">Search notes and tags</label>
          <input id="note-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search your notes" />
          {isLoading && <p className="state card">Loading notes…</p>}
          {loadError && <div className="state card error-state" role="alert"><p>We could not load your notes: {loadError}</p><button type="button" className="secondary-button" onClick={() => void loadNotes()}>Try again</button></div>}
          {!isLoading && !loadError && notes.length === 0 && <p className="state card">No notes yet. Your first note will appear here.</p>}
          {!isLoading && !loadError && notes.length > 0 && visibleNotes.length === 0 && <p className="state card">No notes match your search.</p>}
          {!isLoading && !loadError && visibleNotes.length > 0 && (
            <ol className="notes-list">
              {visibleNotes.map((note) => (
                <li key={note.id} className="note-card card">
                  <article>
                    <p className="note-date">Created {formatDate(note.createdAt)}</p>
                    <h3>{note.title}</h3><p className="note-content">{note.content}</p>
                    {(note.tags ?? []).length > 0 && <p>Tags: {note.tags.join(', ')}</p>}
                    <div className="note-actions">
                      <button type="button" className="secondary-button" onClick={() => startEditing(note)} disabled={isSaving || deletingId === note.id}>Edit</button>
                      <button type="button" className="delete-button" onClick={() => void handleDelete(note)} disabled={isSaving || deletingId === note.id}>{deletingId === note.id ? 'Deleting…' : 'Delete'}</button>
                    </div>
                  </article>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
      <ServiceStatus />
    </main>
  );
}
```


### `apps\web\src\Admin.tsx`

**First-time purpose.** Administration is a separate UI because its actions are higher risk. It checks authorization on load, polls only while a job is active, and confirms a restore before requesting it.

```tsx
import { type FormEvent, useEffect, useState } from 'react';

type Archive = { name: string; size: number; modifiedAt: string };
type Job = { id: string; source: string; status: string; requestedAt: string; completedAt: string | null; fileName: string | null; error: string | null };
type Restore = { id: string; status: string; requestedAt: string; completedAt: string | null; archiveName: string; targetDatabase: string; error: string | null };
type Dashboard = { archives: Archive[]; jobs: Job[]; restores: Restore[] };
type View = 'loading' | 'login' | 'forbidden' | 'ready' | 'error';

function displayTime(value: string): string {
  return new Date(value).toLocaleString();
}

export default function Admin() {
  const [view, setView] = useState<View>('loading');
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedArchive, setSelectedArchive] = useState('');

  async function refresh() {
    try {
      const response = await fetch('/api/admin/backups', { cache: 'no-store' });
      if (response.status === 401) { setView('login'); return; }
      if (response.status === 403) { setView('forbidden'); return; }
      if (!response.ok) throw new Error('Could not load backup information.');
      setDashboard(await response.json() as Dashboard);
      setView('ready');
    } catch {
      setMessage('Could not load backup information. Check the API and backup directory.');
      setView('error');
    }
  }

  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    if (!dashboard?.jobs.some((job) => job.status === 'pending' || job.status === 'running') &&
        !dashboard?.restores?.some((job) => job.status === 'pending' || job.status === 'running')) return;
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [dashboard]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
      if (!response.ok) throw new Error('Could not sign in. Check your credentials or try again later.');
      setPassword(''); await refresh();
    } catch { setMessage('Could not sign in. Check your credentials or try again later.'); }
    finally { setBusy(false); }
  }

  async function createBackup() {
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/admin/backups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const result = await response.json() as { message?: string };
      if (!response.ok) throw new Error(result.message ?? 'Could not request a backup.');
      setMessage('Backup queued. The backup service will pick it up shortly.');
      await refresh();
    } catch (error: unknown) { setMessage(error instanceof Error ? error.message : 'Could not request a backup.'); }
    finally { setBusy(false); }
  }

  async function restoreBackup() {
    if (!selectedArchive || !window.confirm(`Restore "${selectedArchive}" into a new database? The live app will not be changed.`)) return;
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/admin/restores', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archiveName: selectedArchive }) });
      const result = await response.json() as { message?: string };
      if (!response.ok) throw new Error(result.message ?? 'Could not request a restore.');
      setMessage('Restore queued. The live app will continue using its current database.');
      await refresh();
    } catch (error: unknown) { setMessage(error instanceof Error ? error.message : 'Could not request a restore.'); }
    finally { setBusy(false); }
  }

  async function logout() {
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Logout failed');
      setDashboard(null); setView('login'); setMessage('');
    } catch { setMessage('Could not log out. Please try again.'); }
  }

  if (view === 'loading') return <main className="app-shell"><p>Checking administrator access…</p></main>;
  if (view === 'login') return (
    <main className="auth-shell"><section className="auth-card card">
      <p className="eyebrow">Cloud Notes administration</p><h1>Admin sign in</h1>
      <p className="intro">Sign in with an account granted administrator access by the server owner.</p>
      <form onSubmit={login}>
        <label htmlFor="admin-email">Email</label><input id="admin-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" required />
        <label htmlFor="admin-password">Password</label><input id="admin-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required />
        <button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      {message && <p className="message error" role="alert">{message}</p>}
    </section></main>
  );
  if (view === 'forbidden' || view === 'error') return (
    <main className="app-shell"><section className="card admin-panel">
      <h1>{view === 'forbidden' ? 'Access denied' : 'Dashboard unavailable'}</h1>
      <p>{view === 'forbidden' ? 'This account has not been granted administrator access.' : message}</p>
      <button type="button" className="secondary-button" onClick={() => void logout()}>Log out</button>{' '}
      <button type="button" className="secondary-button" onClick={() => void refresh()}>Try again</button>
    </section></main>
  );
  const active = dashboard?.jobs.some((job) => job.status === 'pending' || job.status === 'running');
  const activeRestore = dashboard?.restores?.some((job) => job.status === 'pending' || job.status === 'running');
  const latest = dashboard?.jobs[0];
  return (
    <main className="app-shell admin-shell">
      <header className="admin-header"><div><p className="eyebrow">Cloud Notes administration</p><h1>Backup dashboard</h1><p className="intro">Review backups and request a new database archive.</p></div><button type="button" className="secondary-button" onClick={() => void logout()}>Log out</button></header>
      <section className="card admin-panel" aria-labelledby="backup-heading">
        <h2 id="backup-heading">Backup service</h2>
        <p>{latest ? `Latest recorded job: ${latest.status} · ${displayTime(latest.requestedAt)}` : 'No backup jobs have been recorded yet.'}</p>
        <p className="status-hint">A completed job means the archive directory was checked, not that a restore was tested.</p>
        <div className="form-actions"><button type="button" onClick={() => void createBackup()} disabled={busy || active}>Back up now</button><button type="button" className="secondary-button" onClick={() => void refresh()}>Refresh</button></div>
        {message && <p role="status" className="message">{message}</p>}
      </section>
      <section className="card admin-panel" aria-labelledby="archives-heading">
        <h2 id="archives-heading">Available archives</h2>
        <p>Choose from the five most recent archives. Restoring creates a separate database and does not change the live app.</p>
        {!dashboard?.archives.length ? <p>No archives found in the backup folder.</p> : <>
          <fieldset className="archive-options"><legend>Select an archive</legend>{dashboard.archives.slice(0, 5).map((archive) => <label className="archive-option" key={archive.name}><input type="radio" name="archive" value={archive.name} checked={selectedArchive === archive.name} onChange={() => setSelectedArchive(archive.name)} /><span><strong>{archive.name}</strong><br />{(archive.size / 1024).toFixed(1)} KB · {displayTime(archive.modifiedAt)}</span></label>)}</fieldset>
          <button type="button" onClick={() => void restoreBackup()} disabled={busy || activeRestore || !dashboard.archives.slice(0, 5).some((archive) => archive.name === selectedArchive)}>Restore to new database</button>
        </>}
      </section>
      <section className="card admin-panel" aria-labelledby="jobs-heading"><h2 id="jobs-heading">Recent jobs</h2>
        {!dashboard?.jobs.length ? <p>No jobs recorded yet.</p> : <ul className="admin-list">{dashboard.jobs.map((job) => <li key={job.id}><strong>{job.source} · {job.status}</strong><span>{displayTime(job.requestedAt)}{job.fileName ? ` · ${job.fileName}` : ''}{job.error ? ` · ${job.error}` : ''}</span></li>)}</ul>}
      </section>
      <section className="card admin-panel" aria-labelledby="restores-heading"><h2 id="restores-heading">Restore history</h2>
        {!dashboard?.restores?.length ? <p>No restores recorded yet.</p> : <ul className="admin-list">{dashboard.restores.map((restore) => <li key={restore.id}><strong>{restore.status} · {restore.targetDatabase}</strong><span>{displayTime(restore.requestedAt)} · {restore.archiveName}{restore.error ? ` · ${restore.error}` : ''}</span></li>)}</ul>}
        <p className="status-hint">Restored copies stay on this server and consume disk space. The app is not switched automatically.</p>
      </section>
    </main>
  );
}
```


### `apps\web\src\styles.css`

**First-time purpose.** Keep visual rules outside components, using semantic class names so JSX remains focused on structure and behavior.

```css
:root {
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
  color: #e8eef9;
  background: #0a1020;
  font-synthesis: none;
}

* {
  box-sizing: border-box;
}

body {
  min-width: 320px;
  min-height: 100vh;
  margin: 0;
  background:
    radial-gradient(circle at 15% 5%, #213e73 0, transparent 28rem),
    radial-gradient(circle at 86% 22%, #194d4c 0, transparent 24rem),
    #0a1020;
}

button,
input,
textarea {
  font: inherit;
}

button {
  cursor: pointer;
}

button:disabled,
input:disabled,
textarea:disabled {
  cursor: not-allowed;
  opacity: 0.65;
}

.app-shell {
  width: min(1120px, 100%);
  margin: 0 auto;
  padding: 5.5rem 1.5rem;
}

.auth-shell {
  display: grid;
  min-height: 100vh;
  place-items: center;
  padding: 1.5rem;
}

.auth-card {
  width: min(100%, 480px);
  padding: 2rem;
}

.auth-card h1 {
  font-size: clamp(2.4rem, 8vw, 4rem);
}

.auth-card .intro {
  margin-bottom: 1.5rem;
}

.page-header {
  max-width: 730px;
  margin-bottom: 3rem;
}

.header-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1.5rem;
}

.account-actions {
  display: grid;
  justify-items: end;
  gap: 0.5rem;
  color: #bae6fd;
  font-size: 0.88rem;
}

.account-actions button {
  padding: 0.55rem 0.8rem;
}

.eyebrow,
.section-label {
  margin: 0 0 0.65rem;
  color: #7dd3fc;
  font-size: 0.75rem;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

h1,
h2,
h3,
p {
  margin-top: 0;
}

h1 {
  max-width: 650px;
  margin-bottom: 1rem;
  font-size: clamp(2.6rem, 7vw, 5.2rem);
  line-height: 0.98;
  letter-spacing: -0.055em;
}

h2 {
  margin-bottom: 1.25rem;
  font-size: 1.35rem;
}

.intro {
  max-width: 660px;
  margin-bottom: 0;
  color: #b7c7df;
  font-size: 1.08rem;
  line-height: 1.65;
}

.workspace {
  display: grid;
  grid-template-columns: minmax(270px, 0.85fr) minmax(0, 1.4fr);
  gap: 2rem;
  align-items: start;
}

.card {
  border: 1px solid rgb(148 163 184 / 0.19);
  border-radius: 1rem;
  background: rgb(15 23 42 / 0.78);
  box-shadow: 0 1.5rem 3.5rem rgb(0 0 0 / 0.16);
}

.composer {
  position: sticky;
  top: 1.5rem;
  padding: 1.45rem;
}

form {
  display: grid;
  gap: 0.6rem;
}

label {
  margin-top: 0.5rem;
  color: #cbd5e1;
  font-size: 0.9rem;
  font-weight: 700;
}

input,
textarea {
  width: 100%;
  border: 1px solid #3b4a62;
  border-radius: 0.65rem;
  padding: 0.75rem 0.85rem;
  color: #f8fafc;
  background: #0b1427;
  outline: none;
  transition: border-color 150ms ease, box-shadow 150ms ease;
}

textarea {
  resize: vertical;
}

input:focus,
textarea:focus {
  border-color: #38bdf8;
  box-shadow: 0 0 0 3px rgb(56 189 248 / 0.2);
}

button {
  border: 0;
  border-radius: 0.65rem;
  padding: 0.75rem 1rem;
  color: #082f49;
  font-weight: 800;
  background: #7dd3fc;
  transition: filter 150ms ease, transform 150ms ease;
}

button:not(:disabled):hover {
  filter: brightness(1.08);
  transform: translateY(-1px);
}

.message {
  margin: 0.25rem 0;
  font-size: 0.92rem;
}

.form-actions,
.note-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem;
}

.form-actions {
  margin-top: 0.25rem;
}

.success {
  color: #86efac;
}

.error {
  color: #fda4af;
}

.notes-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 1.15rem;
}

.notes-heading h2 {
  margin-bottom: 0;
}

.notes-heading .section-label {
  margin-bottom: 0.35rem;
}

.note-count {
  display: grid;
  min-width: 2.25rem;
  min-height: 2.25rem;
  place-items: center;
  border: 1px solid #2e7493;
  border-radius: 50%;
  color: #bae6fd;
  font-weight: 800;
  background: rgb(14 116 144 / 0.22);
}

.state {
  margin: 0;
  padding: 1.25rem;
  color: #cbd5e1;
  line-height: 1.55;
}

.error-state {
  color: #fecdd3;
}

.error-state p {
  margin-bottom: 1rem;
}

.secondary-button {
  color: #bae6fd;
  background: #164e63;
}

.text-button {
  margin-top: 1.25rem;
  padding: 0;
  color: #7dd3fc;
  font-size: 0.9rem;
  font-weight: 700;
  background: transparent;
}

.text-button:not(:disabled):hover {
  filter: none;
  text-decoration: underline;
  transform: none;
}

.delete-button {
  color: #ffe4e6;
  background: #9f1239;
}

.notes-list {
  display: grid;
  gap: 1rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.note-card {
  padding: 1.35rem;
}

.note-date {
  margin-bottom: 0.65rem;
  color: #7dd3fc;
  font-size: 0.78rem;
  font-weight: 700;
}

.note-card h3 {
  margin-bottom: 0.65rem;
  color: #f8fafc;
  font-size: 1.25rem;
}

.note-content {
  margin-bottom: 0;
  color: #cbd5e1;
  line-height: 1.6;
  white-space: pre-wrap;
}

.note-actions {
  margin-top: 1.25rem;
}

.note-actions button {
  padding: 0.55rem 0.8rem;
  font-size: 0.88rem;
}

@media (max-width: 760px) {
  .app-shell {
    padding-top: 3.5rem;
  }

  .workspace {
    grid-template-columns: 1fr;
  }

  .composer {
    position: static;
  }

  .header-row {
    display: grid;
  }

  .account-actions {
    justify-items: start;
  }
}
.service-status { margin-top: 1.5rem; padding: 1.25rem; }
.service-status h2 { margin-top: 0; }
.service-status p { margin: 0.5rem 0; }
.service-status .status-hint { font-size: 0.85rem; opacity: 0.75; }
.admin-shell { max-width: 980px; }
.admin-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; }
.admin-header h1 { font-size: clamp(2.4rem, 6vw, 4rem); }
.admin-panel { padding: 1.5rem; margin-top: 1rem; }
.admin-list { list-style: none; margin: 0; padding: 0; }
.admin-list li { display: grid; gap: 0.35rem; padding: 0.85rem 0; border-top: 1px solid #38506d; overflow-wrap: anywhere; }
.admin-list span { color: #c5d3e9; }
.archive-options { border: 0; padding: 0; margin: 0 0 1rem; }
.archive-options legend { font-weight: 700; margin-bottom: 0.5rem; }
.archive-option { display: flex; align-items: flex-start; gap: 0.75rem; padding: 0.75rem 0; border-top: 1px solid #38506d; overflow-wrap: anywhere; }
.archive-option input { width: auto; margin-top: 0.3rem; }
.archive-option span { color: #c5d3e9; }
@media (max-width: 600px) { .admin-header { flex-direction: column; } }
```

When writing this client from scratch, build one state transition at a time: load the session, render the right screen, send a request, handle its failure, then update local state only after a successful response. The server still enforces all security rules; disabled buttons and confirmation dialogs improve usability but are not security boundaries.


## 7. Prove the behavior before shipping

### `apps\api\src\app.test.ts`

**First-time purpose.** These tests exercise the API at its HTTP boundary, covering authentication, ownership, validation, rate limiting, health, admin access, and restore queues. They protect behavior while later changes are made.

```ts
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { PostgresAdminBackups } from './admin-backups.js';
import { runMigrations } from './migrations.js';
import { PostgresAuthRepository } from './postgres-auth-repository.js';
import { PostgresNotesRepository } from './postgres-notes-repository.js';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL must be set before running API tests.');
}

await runMigrations(databaseUrl);

const authRepository = await PostgresAuthRepository.connect(databaseUrl);
const notesRepository = await PostgresNotesRepository.connect(databaseUrl);
const checkDatabase = () => notesRepository.checkConnection();
const app = buildApp({ authRepository, notesRepository, checkDatabase });

function sessionCookie(response: { headers: Record<string, string | string[] | undefined> }): string {
  const header = sessionCookieHeader(response);

  return header.split(';')[0];
}

function sessionCookieHeader(response: { headers: Record<string, string | string[] | undefined> }): string {
  const header = response.headers['set-cookie'];
  const cookie = Array.isArray(header) ? header[0] : header;

  if (!cookie) throw new Error('Expected the response to set a session cookie.');

  return cookie;
}

beforeAll(async () => app.ready());
afterAll(async () => {
  await app.close();
  await notesRepository.close();
  await authRepository.close();
});

describe('Cloud Notes API', () => {
  it('protects backup administration, validates the origin, and queues only one job', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'cloud-notes-admin-test-'));
    const pool = new Pool({ connectionString: databaseUrl });
    const backups = new PostgresAdminBackups(databaseUrl!, directory);
    const adminApp = buildApp({ authRepository, notesRepository, checkDatabase, adminBackups: backups, adminOrigin: 'https://notes.test:8443' });
    let userId: string | undefined;
    try {
      await writeFile(join(directory, 'cloud-notes-20261130-test.dump'), 'test archive');
      await writeFile(join(directory, 'private.txt'), 'not an archive');
      expect((await adminApp.inject({ method: 'GET', url: '/api/admin/backups' })).statusCode).toBe(401);
      expect((await adminApp.inject({ method: 'POST', url: '/api/admin/restores', remoteAddress: '192.0.2.1', payload: { archiveName: 'cloud-notes-20261130-test.dump' } })).statusCode).toBe(401);
      const registered = await adminApp.inject({ method: 'POST', url: '/api/auth/register', payload: { email: `admin-${randomUUID()}@example.test`, password: 'correct-horse-battery-staple' } });
      userId = registered.json().id as string;
      const cookie = sessionCookie(registered);
      expect((await adminApp.inject({ method: 'GET', url: '/api/admin/backups', headers: { cookie } })).statusCode).toBe(403);
      expect((await adminApp.inject({ method: 'POST', url: '/api/admin/restores', remoteAddress: '192.0.2.2', headers: { cookie }, payload: { archiveName: 'cloud-notes-20261130-test.dump' } })).statusCode).toBe(403);
      await pool.query('UPDATE users SET is_admin = true WHERE id = $1', [userId]);
      const list = await adminApp.inject({ method: 'GET', url: '/api/admin/backups', headers: { cookie } });
      expect(list.statusCode).toBe(200);
      expect(list.headers['cache-control']).toBe('no-store');
      expect(list.json().archives.map((archive: { name: string }) => archive.name)).toEqual(['cloud-notes-20261130-test.dump']);
      const badOrigin = await adminApp.inject({ method: 'POST', url: '/api/admin/backups', headers: { cookie, origin: 'https://evil.test', 'content-type': 'application/json' }, payload: {} });
      expect(badOrigin.statusCode).toBe(403);
      const goodHeaders = { cookie, origin: 'https://notes.test:8443', 'content-type': 'application/json' };
      expect((await adminApp.inject({ method: 'POST', url: '/api/admin/backups', headers: goodHeaders, payload: {} })).statusCode).toBe(202);
      expect((await adminApp.inject({ method: 'POST', url: '/api/admin/backups', headers: goodHeaders, payload: {} })).statusCode).toBe(409);
      const restoreRequest = (archiveName: string, origin = 'https://notes.test:8443', remoteAddress = '192.0.2.3') => adminApp.inject({ method: 'POST', url: '/api/admin/restores', remoteAddress, headers: { cookie, origin, 'content-type': 'application/json' }, payload: { archiveName } });
      expect((await restoreRequest('cloud-notes-20261130-test.dump', 'https://evil.test')).statusCode).toBe(403);
      expect((await restoreRequest('../secret.dump')).statusCode).toBe(400);
      expect((await restoreRequest('cloud-notes-missing.dump')).statusCode).toBe(404);
      expect((await restoreRequest('cloud-notes-20261130-test.dump', 'https://notes.test:8443', '192.0.2.4')).statusCode).toBe(202);
      expect((await restoreRequest('cloud-notes-20261130-test.dump', 'https://notes.test:8443', '192.0.2.4')).statusCode).toBe(409);
      const restoredList = await adminApp.inject({ method: 'GET', url: '/api/admin/backups', headers: { cookie } });
      expect(restoredList.json().restores).toEqual(expect.arrayContaining([expect.objectContaining({ status: 'pending', archiveName: 'cloud-notes-20261130-test.dump', targetDatabase: expect.stringMatching(/^restore_[0-9a-f]{32}$/) })]));
      await pool.query('UPDATE users SET is_admin = false WHERE id = $1', [userId]);
      expect((await adminApp.inject({ method: 'GET', url: '/api/admin/backups', headers: { cookie } })).statusCode).toBe(403);
    } finally {
      if (userId) { await pool.query('DELETE FROM restore_jobs WHERE requested_by = $1', [userId]); await pool.query('DELETE FROM backup_jobs WHERE requested_by = $1', [userId]); await authRepository.deleteUser(userId); }
      await adminApp.close(); await backups.close(); await pool.end();
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('registers, logs in, owns notes, and logs out', async () => {
    const email = `ci-${randomUUID()}@example.test`;
    const password = 'correct-horse-battery-staple';
    let userId: string | undefined;
    let noteId: string | undefined;

    try {
      const registered = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { email, password },
      });
      const registeredUser = JSON.parse(registered.body) as { id: string; email: string };
      const firstSession = sessionCookie(registered);
      userId = registeredUser.id;

      expect(registered.statusCode).toBe(201);
      expect(registeredUser.email).toBe(email);
      expect(firstSession).toMatch(/^cloud_notes_session=[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/);
      expect(sessionCookieHeader(registered)).toContain('HttpOnly');
      expect(sessionCookieHeader(registered)).toContain('SameSite=Lax');
      expect(sessionCookieHeader(registered)).toContain('Max-Age=604800');

      const created = await app.inject({
        method: 'POST',
        url: '/api/notes',
        headers: { cookie: firstSession },
        payload: { title: 'CI note', content: 'Created during an automated test.' },
      });
      const createdNote = JSON.parse(created.body) as { id: string; title: string };
      noteId = createdNote.id;

      expect(created.statusCode).toBe(201);
      expect(createdNote.title).toBe('CI note');

      const listed = await app.inject({
        method: 'GET',
        url: '/api/notes',
        headers: { cookie: firstSession },
      });
      const listedNotes = JSON.parse(listed.body) as Array<{ id: string }>;
      expect(listedNotes.some((note) => note.id === noteId)).toBe(true);

      const tamperedSession = `${firstSession.slice(0, -1)}${firstSession.endsWith('A') ? 'B' : 'A'}`;
      const tamperedSessionResponse = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { cookie: tamperedSession },
      });
      expect(tamperedSessionResponse.statusCode).toBe(401);

      const updated = await app.inject({
        method: 'PATCH',
        url: `/api/notes/${noteId}`,
        headers: { cookie: firstSession },
        payload: { title: 'Updated CI note', content: 'The note was updated in PostgreSQL.' },
      });
      expect(updated.statusCode).toBe(200);

      const loggedOut = await app.inject({
        method: 'POST',
        url: '/api/auth/logout',
        headers: { cookie: firstSession },
      });
      const afterLogout = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { cookie: firstSession },
      });

      expect(loggedOut.statusCode).toBe(204);
      expect(afterLogout.statusCode).toBe(401);

      const loggedIn = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email, password },
      });
      expect(loggedIn.statusCode).toBe(200);
      expect(sessionCookie(loggedIn)).toMatch(/^cloud_notes_session=[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/);
    } finally {
      if (userId && noteId) await notesRepository.delete(userId, noteId);
      if (userId) await authRepository.deleteUser(userId);
    }
  });

  it('rejects unauthenticated, invalid, and incorrect credentials', async () => {
    const unauthenticated = await app.inject({ method: 'GET', url: '/api/notes' });
    const invalidRegistration = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'not-an-email', password: 'short' },
    });
    const incorrectLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'missing@example.test', password: 'correct-horse-battery-staple' },
    });

    expect(unauthenticated.statusCode).toBe(401);
    expect(invalidRegistration.statusCode).toBe(400);
    expect(incorrectLogin.statusCode).toBe(401);
  });

  it('limits login attempts and returns a retry delay', async () => {
    const isolatedApp = buildApp({ authRepository, notesRepository, checkDatabase });
    try {
      for (let attempt = 0; attempt < 10; attempt++) {
        const response = await isolatedApp.inject({
          method: 'POST', url: '/api/auth/login',
          payload: { email: 'missing@example.test', password: 'incorrect-password' },
        });
        expect(response.statusCode).toBe(401);
      }
      const blocked = await isolatedApp.inject({
        method: 'POST', url: '/api/auth/login',
        payload: { email: 'missing@example.test', password: 'incorrect-password' },
      });
      expect(blocked.statusCode).toBe(429);
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      const healthy = await isolatedApp.inject({ method: 'GET', url: '/api/health' });
      expect(healthy.statusCode).toBe(200);
    } finally {
      await isolatedApp.close();
    }
  });

  it('uses forwarded client addresses only from the configured trusted proxy', async () => {
    const isolatedApp = buildApp({ authRepository, notesRepository, checkDatabase, trustedProxy: '172.29.111.2' });
    const attempt = (remoteAddress: string, forwarded: string) => isolatedApp.inject({
      method: 'POST', url: '/api/auth/login', remoteAddress,
      headers: { 'x-forwarded-for': forwarded },
      payload: { email: 'missing@example.test', password: 'incorrect-password' },
    });
    try {
      for (let i = 0; i < 10; i++) expect((await attempt('172.29.111.2', '192.168.68.10')).statusCode).toBe(401);
      expect((await attempt('172.29.111.2', '192.168.68.10')).statusCode).toBe(429);
      expect((await attempt('172.29.111.2', '192.168.68.11')).statusCode).toBe(401);
      for (let i = 0; i < 10; i++) expect((await attempt('10.0.0.9', `192.168.70.${i}`)).statusCode).toBe(401);
      expect((await attempt('10.0.0.9', '192.168.70.99')).statusCode).toBe(429);
    } finally { await isolatedApp.close(); }
  });

  it('reports database availability without exposing errors', async () => {
    const healthy = await app.inject({ method: 'GET', url: '/api/status' });
    expect(healthy.statusCode).toBe(200);
    expect(healthy.json()).toEqual({ api: 'available', database: 'available' });
    const failingApp = buildApp({ authRepository, notesRepository, checkDatabase: async () => { throw new Error('secret connection details'); } });
    try {
      const failed = await failingApp.inject({ method: 'GET', url: '/api/status' });
      expect(failed.statusCode).toBe(503);
      expect(failed.json()).toEqual({ api: 'available', database: 'unavailable' });
      expect(failed.body).not.toContain('secret');
    } finally {
      await failingApp.close();
    }
  });

  it('denies expired sessions and prevents access to another user’s notes', async () => {
    const pool = new Pool({ connectionString: databaseUrl });
    const users: string[] = [];
    let noteId: string | undefined;
    try {
      const register = async () => {
        const response = await app.inject({
          method: 'POST', url: '/api/auth/register',
          payload: { email: `security-${randomUUID()}@example.test`, password: 'correct-horse-battery-staple' },
        });
        expect(response.statusCode).toBe(201);
        const user = JSON.parse(response.body) as { id: string };
        users.push(user.id);
        return sessionCookie(response);
      };
      const ownerCookie = await register();
      const otherCookie = await register();
      const created = await app.inject({
        method: 'POST', url: '/api/notes', headers: { cookie: ownerCookie },
        payload: { title: 'Private', content: 'Only the owner can see this.', tags: ['Cloud', ' learning ', 'cloud'] },
      });
      expect(created.statusCode).toBe(201);
      noteId = (JSON.parse(created.body) as { id: string }).id;
      expect(created.json().tags).toEqual(['cloud', 'learning']);

      const list = await app.inject({ method: 'GET', url: '/api/notes', headers: { cookie: otherCookie } });
      expect(JSON.parse(list.body)).toEqual([]);
      const update = await app.inject({
        method: 'PATCH', url: `/api/notes/${noteId}`, headers: { cookie: otherCookie },
        payload: { title: 'Changed', content: 'Unauthorized change' },
      });
      const deletion = await app.inject({ method: 'DELETE', url: `/api/notes/${noteId}`, headers: { cookie: otherCookie } });
      expect(update.statusCode).toBe(404);
      expect(deletion.statusCode).toBe(404);
      const ownerList = await app.inject({ method: 'GET', url: '/api/notes', headers: { cookie: ownerCookie } });
      expect(JSON.parse(ownerList.body)).toEqual(expect.arrayContaining([expect.objectContaining({ id: noteId, title: 'Private' })]));

      const sessionId = ownerCookie.split('=')[1].split('.')[0];
      await pool.query("UPDATE sessions SET expires_at = NOW() - INTERVAL '1 second' WHERE id = $1", [sessionId]);
      const expired = await app.inject({ method: 'GET', url: '/api/notes', headers: { cookie: ownerCookie } });
      expect(expired.statusCode).toBe(401);
    } finally {
      if (noteId && users[0]) await notesRepository.delete(users[0], noteId);
      for (const userId of users) await authRepository.deleteUser(userId);
      await pool.end();
    }
  });
});
```


### `apps\web\src\test\setup.ts`

**First-time purpose.** Configure browser-oriented assertions once so every React test can use them.

```ts
import '@testing-library/jest-dom/vitest';
```


### `apps\web\src\ServiceStatus.test.tsx`

**First-time purpose.** Test the status component's user-visible states for healthy, database-down, and unreachable services.

```tsx
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import ServiceStatus from './ServiceStatus';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('shows when the API responds but the database is unavailable', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, json: async () => ({ api: 'available', database: 'unavailable' }) })));
  render(<ServiceStatus />);
  fireEvent.click(screen.getByRole('button', { name: 'Check status' }));
  expect(await screen.findByText('Database: unavailable')).toBeInTheDocument();
  expect(screen.getByText('API: reachable')).toBeInTheDocument();
});

it('shows an unknown database when the API cannot be reached', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network error')));
  render(<ServiceStatus />);
  fireEvent.click(screen.getByRole('button', { name: 'Check status' }));
  expect(await screen.findByText('API: unreachable')).toBeInTheDocument();
  expect(screen.getByText('Database: unknown')).toBeInTheDocument();
});
```


### `apps\web\src\App.test.tsx`

**First-time purpose.** Test real user flows—login, registration, notes, errors, and logout—by mocking only the network boundary.

```tsx
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';

const testUser = {
  id: '8c47a355-6576-4d30-a2ca-c94b6b5c5a3c',
  email: 'learner@example.test',
  createdAt: '2026-11-18T00:00:00.000Z',
};

function apiResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Cloud Notes interface', () => {
  it('shows login by default and lets a visitor switch to sign-up', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => apiResponse({ message: 'Not logged in.' }, 401)));

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Welcome back.' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Need an account? Sign up' }));
    expect(screen.getByRole('heading', { name: 'Create your space.' })).toBeInTheDocument();
  });

  it('shows an existing user and their notes', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/auth/me') return apiResponse(testUser);
      if (String(input) === '/api/notes') {
        return apiResponse([{
          id: 'note-1',
          title: 'Cloud practice',
          content: 'Learn how sessions protect notes.',
          tags: ['security'],
          createdAt: '2026-11-18T10:00:00.000Z',
          updatedAt: '2026-11-18T10:00:00.000Z',
        }]);
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    expect(await screen.findByText(testUser.email)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Cloud practice' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search notes and tags'), { target: { value: 'security' } });
    expect(screen.getByRole('heading', { name: 'Cloud practice' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search notes and tags'), { target: { value: 'no-match' } });
    expect(screen.getByText('No notes match your search.')).toBeInTheDocument();
  });

  it('logs in and then returns to the login screen after logout', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/auth/me') return apiResponse({ message: 'Not logged in.' }, 401);
      if (String(input) === '/api/auth/login') return apiResponse(testUser);
      if (String(input) === '/api/notes') return apiResponse([]);
      if (String(input) === '/api/auth/logout' && init?.method === 'POST') return apiResponse(null, 204);
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    const email = await screen.findByLabelText('Email');
    fireEvent.change(email, { target: { value: testUser.email } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-horse-battery-staple' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText(testUser.email)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/login', expect.objectContaining({ method: 'POST' }));

    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('heading', { name: 'Welcome back.' })).toBeInTheDocument();
  });
});
```


### `apps\web\src\Admin.test.tsx`

**First-time purpose.** The dashboard tests prove that unauthorized visitors are handled safely and that a successful administrator can request jobs.

```tsx
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Admin from './Admin';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('shows access denied for a signed-in non-admin', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 403, ok: false })));
  render(<Admin />);
  expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Back up now' })).not.toBeInTheDocument();
});

it('lists archives and requests a manual backup for an admin', async () => {
  const data = { archives: [{ name: 'cloud-notes-test.dump', size: 1024, modifiedAt: '2026-11-30T10:00:00Z' }], jobs: [], restores: [] };
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => init?.method === 'POST'
    ? { status: 202, ok: true, json: async () => ({ message: 'Backup queued.' }) }
    : { status: 200, ok: true, json: async () => data });
  vi.stubGlobal('fetch', fetchMock);
  render(<Admin />);
  expect(await screen.findByText('cloud-notes-test.dump')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Back up now' }));
  expect(await screen.findByText(/Backup queued/)).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith('/api/admin/backups', expect.objectContaining({ method: 'POST' }));
});

it('confirms and queues the selected archive without switching the live database', async () => {
  const data = { archives: Array.from({ length: 6 }, (_, i) => ({ name: `cloud-notes-${i}.dump`, size: 1024, modifiedAt: '2026-11-30T10:00:00Z' })), jobs: [], restores: [] };
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => init?.method === 'POST'
    ? { status: 202, ok: true, json: async () => ({ message: 'Restore queued.' }) }
    : { status: 200, ok: true, json: async () => data });
  vi.stubGlobal('fetch', fetchMock);
  const confirmMock = vi.spyOn(window, 'confirm').mockReturnValue(true);
  try {
    render(<Admin />);
    expect(await screen.findByText('cloud-notes-0.dump')).toBeInTheDocument();
    expect(screen.queryByText('cloud-notes-5.dump')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /cloud-notes-0.dump/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Restore to new database' }));
    expect(await screen.findByText(/Restore queued/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/restores', expect.objectContaining({ method: 'POST', body: JSON.stringify({ archiveName: 'cloud-notes-0.dump' }) }));
  } finally { confirmMock.mockRestore(); }
});
```

A good first project treats tests as executable examples. Each one names a behavior that must remain true, so refactoring is safer than relying on memory or manual clicking.


## 8. Package the working application for development and production

### `Dockerfile`

**First-time purpose.** The development image gives both workspace packages one repeatable Node environment while source code remains mounted for fast reloads.

```dockerfile
FROM node:24-alpine

WORKDIR /app

# Install workspace dependencies before copying source code so Docker can reuse
# this layer when only application files change.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci

COPY . .

EXPOSE 3001 5173

CMD ["npm", "run", "dev"]
```


### `Dockerfile.production`

**First-time purpose.** Production needs immutable, smaller runtime images. Build once, then put only compiled API output in Node and static web output in Nginx.

```dockerfile
FROM node:24-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci

COPY . .
RUN npm run build

FROM node:24-alpine AS api-production

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci --omit=dev

COPY --from=build --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --from=build --chown=node:node /app/apps/api/migrations ./apps/api/migrations

USER node
EXPOSE 3001
CMD ["sh", "-c", "node apps/api/dist/migrate.js && node apps/api/dist/server.js"]

FROM nginx:1.27-alpine AS web-production

COPY nginx.production.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html

EXPOSE 80
```


### `compose.yaml`

**First-time purpose.** Local development needs PostgreSQL, API, and Vite to start together, wait for database readiness, and preserve database data between restarts.

```yaml
services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: cloud_notes
      POSTGRES_USER: cloud_notes
      POSTGRES_PASSWORD: cloud_notes
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U cloud_notes -d cloud_notes"]
      interval: 5s
      timeout: 3s
      retries: 10
      start_period: 5s

  api:
    build:
      context: .
      dockerfile: Dockerfile
    command: >-
      sh -c "npm run migrate --workspace=@cloud-learning/api &&
      npm run dev --workspace=@cloud-learning/api"
    environment:
      HOST: 0.0.0.0
      PORT: 3001
      ADMIN_ORIGIN: http://localhost:5173
      BACKUP_DIRECTORY: /backups
      DATABASE_URL: postgresql://cloud_notes:cloud_notes@db:5432/cloud_notes
    ports:
      - "3001:3001"
    volumes:
      - .:/app
      - node_modules:/app/node_modules
      - ./backups:/backups:ro
    depends_on:
      db:
        condition: service_healthy
    healthcheck:
      test: ["CMD-SHELL", "wget --quiet --output-document=- http://127.0.0.1:3001/api/health > /dev/null"]
      interval: 5s
      timeout: 3s
      retries: 10
      start_period: 5s

  web:
    build:
      context: .
      dockerfile: Dockerfile
    command: npm run dev --workspace=@cloud-learning/web
    environment:
      API_PROXY_TARGET: http://api:3001
      CHOKIDAR_USEPOLLING: "true"
    ports:
      - "5173:5173"
    volumes:
      - .:/app
      - node_modules:/app/node_modules
    depends_on:
      api:
        condition: service_healthy

volumes:
  node_modules:
  postgres_data:
```


### `compose.production.yaml`

**First-time purpose.** Production has a stricter topology: database is private, Caddy is the only public entry point, and backup work has its own container.

```yaml
name: cloud-notes-production

services:
  db:
    image: postgres:16-alpine
    restart: unless-stopped
    networks:
      - backend
    environment:
      POSTGRES_DB: ${POSTGRES_DB:?Set POSTGRES_DB in .env.production}
      POSTGRES_USER: ${POSTGRES_USER:?Set POSTGRES_USER in .env.production}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD in .env.production}
    volumes:
      - postgres_production_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $$POSTGRES_USER -d $$POSTGRES_DB"]
      interval: 5s
      timeout: 3s
      retries: 10
      start_period: 5s

  api:
    build:
      context: .
      dockerfile: Dockerfile.production
      target: api-production
    restart: unless-stopped
    networks:
      - backend
    environment:
      NODE_ENV: production
      HOST: 0.0.0.0
      PORT: 3001
      TRUSTED_PROXY: 172.29.111.2
      ADMIN_ORIGIN: https://${CADDY_HOST:?Set CADDY_HOST in .env.production}:8443
      BACKUP_DIRECTORY: /backups
      DATABASE_URL: postgresql://${POSTGRES_USER:?Set POSTGRES_USER in .env.production}:${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD in .env.production}@db:5432/${POSTGRES_DB:?Set POSTGRES_DB in .env.production}
    volumes:
      - ${BACKUP_DIRECTORY:-./backups}:/backups:ro
    depends_on:
      db:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3001/api/health').then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"]
      interval: 5s
      timeout: 3s
      retries: 10
      start_period: 10s

  web:
    build:
      context: .
      dockerfile: Dockerfile.production
      target: web-production
    restart: unless-stopped
    networks:
      frontend: {}
      backend:
        ipv4_address: 172.29.111.2
    depends_on:
      api:
        condition: service_healthy

  caddy:
    image: caddy:2.11.9-alpine
    restart: unless-stopped
    networks:
      frontend:
        ipv4_address: 172.29.110.2
    environment:
      CADDY_HOST: ${CADDY_HOST:?Set CADDY_HOST in .env.production}
    ports:
      - "80:80"
      - "443:443"
      - "8443:8443"
    volumes:
      - ./Caddyfile.production:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on:
      web:
        condition: service_started

  backup:
    image: postgres:16-alpine
    restart: unless-stopped
    entrypoint: ["/bin/sh", "/opt/cloud-notes/scheduled-backup.sh"]
    networks:
      - backend
    environment:
      PGHOST: db
      PGDATABASE: ${POSTGRES_DB:?Set POSTGRES_DB in .env.production}
      PGUSER: ${POSTGRES_USER:?Set POSTGRES_USER in .env.production}
      PGPASSWORD: ${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD in .env.production}
      BACKUP_INTERVAL_SECONDS: ${BACKUP_INTERVAL_SECONDS:-3456000}
      BACKUP_RETRY_SECONDS: ${BACKUP_RETRY_SECONDS:-3600}
      BACKUP_POLL_SECONDS: ${BACKUP_POLL_SECONDS:-15}
    volumes:
      - ${BACKUP_DIRECTORY:-./backups}:/backups
      - ./scripts/scheduled-backup.sh:/opt/cloud-notes/scheduled-backup.sh:ro
    depends_on:
      db:
        condition: service_healthy

volumes:
  postgres_production_data:
  caddy_data:
  caddy_config:

networks:
  frontend:
    ipam:
      config:
        - subnet: 172.29.110.0/24
          ip_range: 172.29.110.128/25
  backend:
    internal: true
    ipam:
      config:
        - subnet: 172.29.111.0/24
          ip_range: 172.29.111.128/25
```


### `compose.registry.yaml`

**First-time purpose.** This optional overlay replaces local builds with the images published by CI for a selected commit.

```yaml
# Use with compose.production.yaml to deploy published images without local builds.
services:
  api:
    build: !reset null
    image: ${IMAGE_BASE:?Set IMAGE_BASE to the lowercase GHCR repository path}-api:${IMAGE_VERSION:?Set IMAGE_VERSION to a published commit SHA}
    pull_policy: always
  web:
    build: !reset null
    image: ${IMAGE_BASE:?Set IMAGE_BASE to the lowercase GHCR repository path}-web:${IMAGE_VERSION:?Set IMAGE_VERSION to a published commit SHA}
    pull_policy: always
```


### `Caddyfile.production`

**First-time purpose.** HTTPS is required for secure production cookies. Caddy terminates LAN TLS and exposes admin traffic only on its separate port.

```caddyfile
{
	default_sni {$CADDY_HOST}
}

https://{$CADDY_HOST}:8443 {
  tls internal
  reverse_proxy web:80 {
    header_up X-Forwarded-For {remote_host}
  }
}

https://{$CADDY_HOST} {
  tls internal
  @admin path /admin /admin/ /api/admin /api/admin/*
  handle @admin {
    respond 404
  }
  handle {
    reverse_proxy web:80 {
      header_up X-Forwarded-For {remote_host}
    }
  }
}
```


### `nginx.production.conf`

**First-time purpose.** Nginx serves the React bundle and forwards only `/api/` to Fastify. It also carries the verified client address to the API.

```nginx
server {
  listen 80;
  server_name _;

  root /usr/share/nginx/html;
  index index.html;

  set_real_ip_from 172.29.110.2;
  real_ip_header X-Forwarded-For;
  real_ip_recursive off;

  location /api/ {
    proxy_pass http://api:3001;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
  }

  location / {
    try_files $uri $uri/ /index.html;
  }
}
```

The key progression is intentional: Compose development prioritizes feedback speed; the production configuration prioritizes a controlled network boundary, HTTPS, persistent data, and a predictable deployable image.


## 9. Automate operations without automating unsafe recovery

### `scripts\backup-database.ps1`

**First-time purpose.** An operator needs a deliberate, dated PostgreSQL archive before risky work. This PowerShell command creates it without exposing database data through the application.

```powershell
# Requires PowerShell 7 and a running production Compose database.
param(
  [string]$OutputDirectory = 'backups',
  [string]$ProjectName = 'cloud-notes-production',
  [switch]$PassThru
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $repo '.env.production'
$composeFile = Join-Path $repo 'compose.production.yaml'
if (-not (Test-Path -LiteralPath $envFile -PathType Leaf)) { throw 'Missing .env.production.' }
$null = New-Item -ItemType Directory -Path $OutputDirectory -Force
$file = Join-Path (Resolve-Path -LiteralPath $OutputDirectory).Path ("cloud-notes-{0}-{1}.dump" -f (Get-Date -Format 'yyyyMMdd-HHmmss'), [guid]::NewGuid().ToString('N').Substring(0, 8))
$info = [System.Diagnostics.ProcessStartInfo]::new('docker')
$info.UseShellExecute = $false
$info.RedirectStandardOutput = $true
@('compose', '-p', $ProjectName, '--env-file', $envFile, '-f', $composeFile, 'exec', '-T', 'db', 'sh', '-c', 'exec pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"') | ForEach-Object { $info.ArgumentList.Add($_) }
$process = [System.Diagnostics.Process]::Start($info)
$output = [System.IO.File]::Open($file, [System.IO.FileMode]::CreateNew)
try { $process.StandardOutput.BaseStream.CopyTo($output) } finally { $output.Dispose() }
$process.WaitForExit()
if ($process.ExitCode -ne 0) { throw "Backup failed; incomplete file remains at $file. Do not use it." }
if ($PassThru) { Write-Output $file } else {
  Write-Output "Backup created: $file"
  Write-Output 'Backups contain account and note data; protect access to them.'
}
```


### `scripts\restore-database-copy.ps1`

**First-time purpose.** Recovery should be tested without touching the live app. This script restores into a newly named database and refuses to overwrite an existing one.

```powershell
# Restores only into a newly created database; never overwrites an existing database.
param(
  [Parameter(Mandatory)] [string]$BackupFile,
  [Parameter(Mandatory)] [ValidatePattern('^[a-z][a-z0-9_]{0,48}$')] [string]$NewDatabase,
  [string]$ProjectName = 'cloud-notes-production'
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $repo '.env.production'
$composeFile = Join-Path $repo 'compose.production.yaml'
$archive = (Resolve-Path -LiteralPath $BackupFile).Path
$composeArgs = @('compose', '-p', $ProjectName, '--env-file', $envFile, '-f', $composeFile, 'exec', '-T', 'db')

function Invoke-ArchiveCommand([string[]]$extraArgs) {
  $info = [System.Diagnostics.ProcessStartInfo]::new('docker')
  $info.UseShellExecute = $false
  $info.RedirectStandardInput = $true
  foreach ($arg in ($composeArgs + $extraArgs)) { $info.ArgumentList.Add($arg) }
  $process = [System.Diagnostics.Process]::Start($info)
  $inputFile = [System.IO.File]::OpenRead($archive)
  try { $inputFile.CopyTo($process.StandardInput.BaseStream) } finally { $inputFile.Dispose(); $process.StandardInput.Close() }
  $process.WaitForExit()
  if ($process.ExitCode -ne 0) { throw "Archive command failed with exit code $($process.ExitCode)." }
}

Invoke-ArchiveCommand @('pg_restore', '--list')
& docker @composeArgs sh -c 'exec createdb -U "$POSTGRES_USER" "$1"' sh $NewDatabase
if ($LASTEXITCODE -ne 0) { throw 'Could not create the new database. An existing database is never overwritten.' }
try {
  Invoke-ArchiveCommand @('sh', '-c', 'exec pg_restore --exit-on-error --no-owner --no-privileges -U "$POSTGRES_USER" -d "$1"', 'sh', $NewDatabase)
  Write-Output "Restored into new database: $NewDatabase. The running app was not switched."
} catch {
  Write-Error "Restore failed. The new database '$NewDatabase' may be incomplete; the running app was not changed. $_"
  throw
}
```


### `scripts\scheduled-backup.sh`

**First-time purpose.** The backup container must perform scheduled and manually requested jobs, validate archives, and record success or failure in PostgreSQL.

```sh
#!/bin/sh
set -u
umask 077

interval=${BACKUP_INTERVAL_SECONDS:-3456000}
retry=${BACKUP_RETRY_SECONDS:-3600}
poll=${BACKUP_POLL_SECONDS:-15}
case "$interval:$retry:$poll" in
  *[!0-9:]*|0:*|*:0:*|*:0|'':*|*::*) echo 'Backup intervals must be positive integers.' >&2; exit 1 ;;
esac
export PGCONNECT_TIMEOUT=5

sql() { psql -X -q -t -A -v ON_ERROR_STOP=1 -c "$1"; }
next_scheduled=0

process_restore() {
  # Older deployed databases can keep backing up before the restore migration.
  restore_ready=$(sql "SELECT to_regclass('public.restore_jobs') IS NOT NULL") || return 1
  [ "$restore_ready" = 't' ] || return 0
  sql "UPDATE restore_jobs SET status='failed', completed_at=NOW(), error_message='Worker stopped before completing the restore; the new database may be incomplete.' WHERE status='running' AND started_at < NOW() - INTERVAL '24 hours'" >/dev/null || return 1
  restore_job=$(sql "UPDATE restore_jobs SET status='running', started_at=NOW() WHERE id = (SELECT id FROM restore_jobs WHERE status='pending' ORDER BY requested_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id") || return 1
  [ -n "$restore_job" ] || return 0
  if ! printf '%s' "$restore_job" | grep -Eq '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'; then
    echo 'Invalid restore job ID.' >&2; return 1
  fi
  archive_name=$(sql "SELECT archive_name FROM restore_jobs WHERE id='$restore_job' AND status='running'") || return 1
  recorded_target=$(sql "SELECT target_database FROM restore_jobs WHERE id='$restore_job' AND status='running'") || return 1
  target="restore_$(printf '%s' "$restore_job" | tr -d '-')"
  archive="/backups/$archive_name"
  if ! printf '%s' "$archive_name" | grep -Eq '^cloud-notes-[A-Za-z0-9-]+\.dump$' ||
     [ "$recorded_target" != "$target" ] || [ ! -f "$archive" ] || [ -L "$archive" ] ||
     ! pg_restore --list "$archive" >/dev/null 2>&1; then
    sql "UPDATE restore_jobs SET status='failed', completed_at=NOW(), error_message='Archive is unavailable or invalid.' WHERE id='$restore_job' AND status='running'" >/dev/null || true
    echo 'Restore failed: archive unavailable or invalid.' >&2
    return 0
  fi
  echo "Starting restore into new database: $target"
  if createdb --maintenance-db="$PGDATABASE" --template=template0 "$target" &&
     pg_restore --exit-on-error --no-owner --no-privileges --dbname="$target" "$archive" >/dev/null 2>&1; then
    sql "UPDATE restore_jobs SET status='completed', completed_at=NOW() WHERE id='$restore_job' AND status='running'" >/dev/null || echo 'Could not record restore completion.' >&2
    echo "Restore completed in new database: $target"
  else
    sql "UPDATE restore_jobs SET status='failed', completed_at=NOW(), error_message='Restore failed; the new database may be incomplete.' WHERE id='$restore_job' AND status='running'" >/dev/null || true
    echo "Restore failed; the new database may be incomplete: $target" >&2
  fi
}

while :; do
  now=$(date +%s)
  if [ "$now" -ge "$next_scheduled" ]; then
    if sql "INSERT INTO backup_jobs (id, source, status) VALUES (gen_random_uuid(), 'scheduled', 'pending') ON CONFLICT DO NOTHING" >/dev/null; then
      next_scheduled=$((now + interval))
    else
      echo 'Could not schedule backup; retrying.' >&2
      next_scheduled=$((now + poll))
    fi
  fi
  process_restore || { sleep "$poll"; continue; }
  # A crashed worker's job becomes retryable after a conservative 24-hour lease.
  sql "UPDATE backup_jobs SET status='failed', completed_at=NOW(), error_message='Worker stopped before completing the backup.' WHERE status='running' AND started_at < NOW() - INTERVAL '24 hours'" >/dev/null || { sleep "$poll"; continue; }
  job=$(sql "UPDATE backup_jobs SET status='running', started_at=NOW() WHERE id = (SELECT id FROM backup_jobs WHERE status='pending' ORDER BY requested_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id") || { sleep "$poll"; continue; }
  if [ -z "$job" ]; then sleep "$poll"; continue; fi
  case "$job" in *[!0-9a-f-]*|'') echo 'Invalid job ID.' >&2; sleep "$poll"; continue ;; esac

  temporary=$(mktemp /backups/.cloud-notes-XXXXXX) || {
    echo 'Could not create backup file.' >&2
    sql "UPDATE backup_jobs SET status='failed', completed_at=NOW(), error_message='Could not create backup file.' WHERE id='$job' AND status='running'" >/dev/null || true
    next_scheduled=$((now + retry)); sleep "$poll"; continue
  }
  suffix=${temporary##*-}
  filename="cloud-notes-$(date -u +%Y%m%dT%H%M%SZ)-${suffix}.dump"
  destination="/backups/$filename"
  echo "Starting database backup at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  if pg_dump --format=custom --no-owner --no-privileges --file="$temporary" &&
     pg_restore --list "$temporary" >/dev/null &&
     mv -n "$temporary" "$destination" && [ ! -e "$temporary" ]; then
    echo "Backup completed: $destination"
    sql "UPDATE backup_jobs SET status='completed', completed_at=NOW(), file_name='$filename' WHERE id='$job' AND status='running'" >/dev/null || echo 'Could not record completed backup.' >&2
  else
    echo "Backup failed; retrying in $retry seconds." >&2
    rm -f -- "$temporary"
    sql "UPDATE backup_jobs SET status='failed', completed_at=NOW(), error_message='Backup could not be completed.' WHERE id='$job' AND status='running'" >/dev/null || true
    next_scheduled=$((now + retry))
  fi
  sleep "$poll"
done
```


### `scripts\deploy-home.ps1`

**First-time purpose.** Deployment is a sequence of safety checks: prove the chosen version passed CI, create and inspect a backup, pull/build images, start services, then verify HTTPS health.

```powershell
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
```

These scripts intentionally do not switch the running app to a restored database or silently roll back a failed deployment. Those decisions can destroy data or make an outage worse, so they remain explicit operator actions.

## 10. Documentation and planning files

The authored documentation files are part of the project, but they explain the
source rather than implement it:

- `README.md` is the user-facing setup, operation, and deployment guide.
- `HANDOVER.md` records operational handover and recovery information.
- `plan/mvp.md` records the original product scope.
- `plan/roadmap.md`, `plan/progress.md`, and `plan/decisions.md` retain
  scope, factual progress, and key technical choices.
- `AGENTS.md` supplies the repository's working agreement for contributors.

Read them after the code walkthrough: they make more sense once the API, UI,
database, and container flow are familiar.

## Build order recap

1. Create the npm workspace and TypeScript/linting foundation.
2. Design PostgreSQL migrations and repository interfaces.
3. Implement authentication, note storage, and Fastify routes.
4. Build the React client against those API contracts.
5. Add tests for visible behavior and security properties.
6. Containerize development, then create a more restricted production topology.
7. Add backup, restore-to-copy, and deployment operations.

That order minimizes guessing: every later file depends on a behavior that an
earlier file already defines and can be tested.


## 10. Add collaboration, secret, and continuous-delivery safeguards

### `.dockerignore`

**First-time purpose.** Docker build context should contain only source needed to build images. Excluding dependencies, compiled output, Git data, and local environment files makes builds smaller and reduces accidental secret exposure.

```text
node_modules
**/node_modules
dist
**/dist
.git
.env
.env.*
npm-debug.log
```


### `.env.production.example`

**First-time purpose.** Give deployers a safe template for required production settings without committing the actual password or local address.

```dotenv
# Use URL-safe values (letters, numbers, hyphen, underscore) for the password
# because Compose also inserts it into DATABASE_URL.
POSTGRES_DB=cloud_notes
POSTGRES_USER=cloud_notes
POSTGRES_PASSWORD=replace_with_a_long_unique_value
# The reserved LAN address of the computer that runs Docker.
CADDY_HOST=192.168.68.52
```


### `.gitattributes`

**First-time purpose.** Shell scripts execute inside Linux containers, so Git must preserve their LF line endings even when contributors work on Windows.

```text
*.sh text eol=lf
```


### `.gitignore`

**First-time purpose.** Keep generated dependencies, compiled output, secrets, backups, certificate exports, logs, and operating-system files out of commits.

```text
node_modules/
dist/
coverage/
.env
.env.local
.env.production
caddy-local-root.crt
backups/
*.log
.DS_Store
```


### `.github\workflows\ci.yml`

**First-time purpose.** Every change to main should be independently checked in a clean Linux environment. Only a successful main push may publish immutable container images.

```yaml
name: Continuous Integration

on:
  pull_request:
    branches: [main]
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  build-and-test:
    name: Build and test
    runs-on: ubuntu-latest

    services:
      postgres:
        image: postgres:16-alpine
        env:
          POSTGRES_DB: cloud_notes_test
          POSTGRES_USER: cloud_notes
          POSTGRES_PASSWORD: cloud_notes
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U cloud_notes -d cloud_notes_test"
          --health-interval 5s
          --health-timeout 3s
          --health-retries 10

    env:
      DATABASE_URL: postgresql://cloud_notes:cloud_notes@127.0.0.1:5432/cloud_notes_test

    steps:
      - name: Check out repository
        uses: actions/checkout@v6

      - name: Set up Node.js
        uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: npm

      - name: Install dependencies
        run: npm ci

      - name: Apply database migrations
        run: npm run migrate

      - name: Lint applications
        run: npm run lint

      - name: Build applications
        run: npm run build

      - name: Run test suites
        run: npm test

  publish-images:
    name: Publish production images
    needs: build-and-test
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
    steps:
      - name: Check out tested commit
        uses: actions/checkout@v6
        with:
          ref: ${{ github.sha }}

      - name: Log in to GitHub Container Registry
        env:
          REGISTRY_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: echo "$REGISTRY_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin

      - name: Build and publish images
        shell: bash
        run: |
          image_base="ghcr.io/${GITHUB_REPOSITORY,,}"
          docker build --file Dockerfile.production --target api-production --tag "${image_base}-api:${GITHUB_SHA}" .
          docker build --file Dockerfile.production --target web-production --tag "${image_base}-web:${GITHUB_SHA}" .
          docker push "${image_base}-api:${GITHUB_SHA}"
          docker push "${image_base}-web:${GITHUB_SHA}"
          echo "Published ${image_base}-api:${GITHUB_SHA} and ${image_base}-web:${GITHUB_SHA}" >> "$GITHUB_STEP_SUMMARY"
```


### `apps\api\.env.example`

**First-time purpose.** Document the minimum local API environment without providing real credentials.

```dotenv
PORT=3001
HOST=0.0.0.0
DATABASE_URL=postgresql://cloud_notes:cloud_notes@localhost:5432/cloud_notes
```

The repository also contains `README.md`, `HANDOVER.md`, and the
`plan/` records. They are intentionally not reproduced here because they are
already prose guides rather than application or configuration source. Read them
alongside this walkthrough for setup, recovery, scope, and decision history.

## Build order recap

1. Create the npm workspace and TypeScript/linting foundation.
2. Design PostgreSQL migrations and repository interfaces.
3. Implement authentication, note storage, and Fastify routes.
4. Build the React client against those API contracts.
5. Add tests for visible behavior and security properties.
6. Containerize development, then create a more restricted production topology.
7. Add backup, restore-to-copy, CI, and deployment operations.

That order minimizes guessing: every later file depends on a behavior that an
earlier file already defines and can be tested.
