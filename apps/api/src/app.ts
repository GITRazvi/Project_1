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
      const [archives, jobs, restores, cleanups] = await Promise.all([adminBackups.listArchives(), adminBackups.listJobs(), adminBackups.listRestores(), adminBackups.listCleanups()]);
      return { archives, jobs, restores, cleanups };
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
      if (result === 'busy') return reply.code(409).send({ message: 'A restore or backup deletion is already queued or running.' });
      request.log.info({ event: 'admin_restore_requested', userId: user.id }, 'Restore to new database requested');
      return reply.code(202).send({ message: 'Restore queued.' });
    } catch {
      request.log.error({ event: 'admin_restore_request_failed' }, 'Restore request failed');
      return reply.code(503).send({ message: 'Could not queue restore.' });
    }
  }));

  app.after(() => app.post<{ Body: { archiveName?: unknown } }>('/api/admin/backup-cleanup', {
    config: { rateLimit: { max: 10, timeWindow: '15 minutes' } },
  }, async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return;
    if (!adminOrigin || request.headers.origin !== adminOrigin || request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply.code(403).send({ message: 'Request origin is not allowed.' });
    const archiveName = request.body?.archiveName;
    if (typeof archiveName !== 'string' || !/^cloud-notes-[A-Za-z0-9-]+\.dump$/.test(archiveName) || archiveName.length > 200) return reply.code(400).send({ message: 'Choose a valid backup archive.' });
    if (!adminBackups) return reply.code(503).send({ message: 'Backup administration is unavailable.' });
    try {
      const result = await adminBackups.requestCleanup(user.id, archiveName);
      if (result === 'missing') return reply.code(404).send({ message: 'Backup archive not found.' });
      if (result === 'busy') return reply.code(409).send({ message: 'A restore or backup deletion is already queued or running.' });
      request.log.info({ event: 'admin_backup_cleanup_requested', userId: user.id, archiveName }, 'Backup deletion requested');
      return reply.code(202).send({ message: 'Backup deletion queued.' });
    } catch {
      request.log.error({ event: 'admin_backup_cleanup_request_failed' }, 'Backup deletion request failed');
      return reply.code(503).send({ message: 'Could not queue backup deletion.' });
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
    return reply.code(201).send({ ...user, isAdmin: false });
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
    return { id: user.id, email: user.email, createdAt: user.createdAt, isAdmin: await authRepository.isAdmin(user.id) };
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
    if (!user) return reply.code(401).send({ message: 'You are not logged in.' });
    reply.header('Cache-Control', 'no-store');
    return { ...user, isAdmin: await authRepository.isAdmin(user.id) };
  });

  app.after(() => app.post<{ Body: { currentPassword?: unknown; newPassword?: unknown } }>('/api/account/password', {
    config: { rateLimit: { max: 5, timeWindow: '15 minutes' } },
  }, async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!user) return;
    const { currentPassword, newPassword } = request.body ?? {};
    if (typeof currentPassword !== 'string' || currentPassword.length > 72 || typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 72 || Buffer.byteLength(newPassword, 'utf8') > 72) {
      return reply.code(400).send({ message: 'Enter your current password and a new password of 8 to 72 characters (at most 72 UTF-8 bytes).' });
    }
    const stored = await authRepository.findUserByEmail(user.email);
    if (!stored || !(await compare(currentPassword, stored.passwordHash))) return reply.code(403).send({ message: 'Current password is incorrect.' });
    if (!(await authRepository.changePassword(user.id, stored.passwordHash, await hash(newPassword, 10)))) return reply.code(409).send({ message: 'Account changed; sign in and try again.' });
    reply.clearCookie(sessionCookieName, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', priority: 'high' });
    return { message: 'Password changed. Please sign in again.' };
  }));

  app.after(() => app.post<{ Body: { currentPassword?: unknown } }>('/api/account/delete', {
    config: { rateLimit: { max: 5, timeWindow: '15 minutes' } },
  }, async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!user) return;
    const password = request.body?.currentPassword;
    if (typeof password !== 'string' || !password || password.length > 72) return reply.code(400).send({ message: 'Enter your current password.' });
    const stored = await authRepository.findUserByEmail(user.email);
    if (!stored || !(await compare(password, stored.passwordHash))) return reply.code(403).send({ message: 'Current password is incorrect.' });
    if (!(await authRepository.deleteAccount(user.id, stored.passwordHash))) return reply.code(409).send({ message: 'Account changed; sign in and try again.' });
    reply.clearCookie(sessionCookieName, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', priority: 'high' });
    return { message: 'Account deleted.' };
  }));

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
