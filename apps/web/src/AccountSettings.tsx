import { type FormEvent, useState } from 'react';

type Props = { onClose: () => void; onFinished: (message: string) => void };

export default function AccountSettings({ onClose, onFinished }: Props) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function send(path: string, body: object, success: string) {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await response.json() as { message?: string };
      if (!response.ok) throw new Error(result.message ?? 'Request failed.');
      onFinished(success);
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : 'Request failed.');
    } finally { setBusy(false); }
  }

  function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword !== confirmation) { setMessage('New passwords do not match.'); return; }
    void send('/api/account/password', { currentPassword, newPassword }, 'Password changed. Please sign in again.');
  }

  function deleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!window.confirm('Delete your account and all its notes? This cannot be undone. Existing backups may still contain your data.')) return;
    void send('/api/account/delete', { currentPassword: deletePassword }, 'Your account was deleted.');
  }

  return <section className="card settings-panel" aria-labelledby="settings-heading">
    <div className="settings-header"><h2 id="settings-heading">Account settings</h2><button className="secondary-button" type="button" onClick={onClose} disabled={busy}>Close</button></div>
    <h3>Change password</h3>
    <p>Enter your current password. You will be signed out on all devices.</p>
    <form onSubmit={changePassword}>
      <label htmlFor="settings-current">Current password</label>
      <input id="settings-current" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} maxLength={72} required disabled={busy} />
      <label htmlFor="settings-new">New password</label>
      <input id="settings-new" type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={8} maxLength={72} required disabled={busy} />
      <label htmlFor="settings-confirm">Confirm new password</label>
      <input id="settings-confirm" type="password" autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} minLength={8} maxLength={72} required disabled={busy} />
      <button type="submit" disabled={busy}>Change password</button>
    </form>
    <h3>Delete account</h3>
    <p>Your account and notes will be deleted from the live app. Existing backups may still contain them.</p>
    <form onSubmit={deleteAccount}>
      <label htmlFor="delete-password">Current password for deletion</label>
      <input id="delete-password" type="password" autoComplete="current-password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} maxLength={72} required disabled={busy} />
      <button className="delete-button" type="submit" disabled={busy}>Delete account</button>
    </form>
    {message && <p className="message error" role="alert">{message}</p>}
  </section>;
}
