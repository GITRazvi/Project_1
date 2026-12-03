import { type FormEvent, useEffect, useState } from 'react';

type Archive = { name: string; size: number; modifiedAt: string };
type Job = { id: string; source: string; status: string; requestedAt: string; completedAt: string | null; fileName: string | null; error: string | null };
type Restore = { id: string; status: string; requestedAt: string; completedAt: string | null; archiveName: string; targetDatabase: string; error: string | null };
type Cleanup = { id: string; status: string; requestedAt: string; archiveName: string; error: string | null };
type Dashboard = { archives: Archive[]; jobs: Job[]; restores: Restore[]; cleanups: Cleanup[] };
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
  const [showAllArchives, setShowAllArchives] = useState(false);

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
        !dashboard?.restores?.some((job) => job.status === 'pending' || job.status === 'running') &&
        !dashboard?.cleanups?.some((job) => job.status === 'pending' || job.status === 'running')) return;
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

  async function deleteBackup() {
    if (!selectedArchive || !window.confirm(`Permanently delete backup "${selectedArchive}"? This cannot be undone.`)) return;
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/admin/backup-cleanup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archiveName: selectedArchive }) });
      const result = await response.json() as { message?: string };
      if (!response.ok) throw new Error(result.message ?? 'Could not request backup deletion.');
      setSelectedArchive('');
      setMessage('Backup deletion queued. Check cleanup history for the result.');
      await refresh();
    } catch (error: unknown) { setMessage(error instanceof Error ? error.message : 'Could not request backup deletion.'); }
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
  const activeCleanup = dashboard?.cleanups?.some((job) => job.status === 'pending' || job.status === 'running');
  const visibleArchives = showAllArchives ? dashboard?.archives ?? [] : dashboard?.archives.slice(0, 5) ?? [];
  const selectedIsVisible = visibleArchives.some((archive) => archive.name === selectedArchive);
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
        <p>Choose an archive. Restoring creates a separate database; deleting permanently removes the archive.</p>
        {!dashboard?.archives.length ? <p>No archives found in the backup folder.</p> : <>
          <fieldset className="archive-options"><legend>Select an archive</legend>{visibleArchives.map((archive) => <label className="archive-option" key={archive.name}><input type="radio" name="archive" value={archive.name} checked={selectedArchive === archive.name} onChange={() => setSelectedArchive(archive.name)} /><span><strong>{archive.name}</strong><br />{(archive.size / 1024).toFixed(1)} KB · {displayTime(archive.modifiedAt)}</span></label>)}</fieldset>
          {dashboard.archives.length > 5 && <button type="button" className="text-button" onClick={() => { setShowAllArchives(!showAllArchives); setSelectedArchive(''); }}>{showAllArchives ? 'Show recent backups' : 'Show all backups'}</button>}
          <div className="form-actions"><button type="button" onClick={() => void restoreBackup()} disabled={busy || activeRestore || activeCleanup || !selectedIsVisible}>Restore to new database</button>
          <button className="delete-button" type="button" onClick={() => void deleteBackup()} disabled={busy || activeRestore || activeCleanup || !selectedIsVisible}>Delete selected backup</button></div>
        </>}
      </section>
      <section className="card admin-panel" aria-labelledby="jobs-heading"><h2 id="jobs-heading">Recent jobs</h2>
        {!dashboard?.jobs.length ? <p>No jobs recorded yet.</p> : <ul className="admin-list">{dashboard.jobs.map((job) => <li key={job.id}><strong>{job.source} · {job.status}</strong><span>{displayTime(job.requestedAt)}{job.fileName ? ` · ${job.fileName}` : ''}{job.error ? ` · ${job.error}` : ''}</span></li>)}</ul>}
      </section>
      <section className="card admin-panel" aria-labelledby="restores-heading"><h2 id="restores-heading">Restore history</h2>
        {!dashboard?.restores?.length ? <p>No restores recorded yet.</p> : <ul className="admin-list">{dashboard.restores.map((restore) => <li key={restore.id}><strong>{restore.status} · {restore.targetDatabase}</strong><span>{displayTime(restore.requestedAt)} · {restore.archiveName}{restore.error ? ` · ${restore.error}` : ''}</span></li>)}</ul>}
        <p className="status-hint">Restored copies stay on this server and consume disk space. The app is not switched automatically.</p>
      </section>
      <section className="card admin-panel" aria-labelledby="cleanup-heading"><h2 id="cleanup-heading">Cleanup history</h2>
        {!dashboard?.cleanups?.length ? <p>No backup deletions recorded yet.</p> : <ul className="admin-list">{dashboard.cleanups.map((job) => <li key={job.id}><strong>{job.status} · {job.archiveName}</strong><span>{displayTime(job.requestedAt)}{job.error ? ` · ${job.error}` : ''}</span></li>)}</ul>}
      </section>
    </main>
  );
}
