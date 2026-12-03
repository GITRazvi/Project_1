import { type FormEvent, useEffect, useState } from 'react';
import ServiceStatus from './ServiceStatus';
import AccountSettings from './AccountSettings';
import { adminDashboardUrl } from './admin-url';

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
  isAdmin: boolean;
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
  const [showSettings, setShowSettings] = useState(false);
  const [accountMessage, setAccountMessage] = useState('');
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
    setShowSettings(false);
  }

  function finishAccountChange(message: string) {
    setUser(null);
    setNotes([]);
    setSearch('');
    setShowSettings(false);
    setPassword('');
    resetNoteForm();
    setAccountMessage(message);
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
          {accountMessage && <p className="message success" role="status">{accountMessage}</p>}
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
            {user.isAdmin && <a className="secondary-button admin-link" href={adminDashboardUrl(window.location.origin)}>Admin dashboard</a>}
            <button type="button" className="secondary-button" onClick={() => setShowSettings((open) => !open)}>Account settings</button>
            <button type="button" className="secondary-button" onClick={() => void handleLogout()}>
              Log out
            </button>
          </div>
        </div>
        <p className="intro">Your notes are private to your account and stored in PostgreSQL.</p>
      </header>

      {showSettings && <AccountSettings onClose={() => setShowSettings(false)} onFinished={finishAccountChange} />}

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
