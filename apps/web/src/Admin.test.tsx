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

it('reveals older archives and confirms a selected backup deletion', async () => {
  const data = { archives: Array.from({ length: 6 }, (_, i) => ({ name: `cloud-notes-${i}.dump`, size: 1024, modifiedAt: '2026-11-30T10:00:00Z' })), jobs: [], restores: [], cleanups: [] };
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => init?.method === 'POST'
    ? { status: 202, ok: true, json: async () => ({ message: 'Queued' }) }
    : { status: 200, ok: true, json: async () => data });
  vi.stubGlobal('fetch', fetchMock);
  const confirmMock = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    render(<Admin />);
    fireEvent.click(await screen.findByRole('button', { name: 'Show all backups' }));
    fireEvent.click(screen.getByRole('radio', { name: /cloud-notes-5.dump/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete selected backup' }));
    expect(fetchMock).not.toHaveBeenCalledWith('/api/admin/backup-cleanup', expect.anything());
    fireEvent.click(screen.getByRole('button', { name: 'Delete selected backup' }));
    expect(await screen.findByText(/Backup deletion queued/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/backup-cleanup', expect.objectContaining({ method: 'POST', body: JSON.stringify({ archiveName: 'cloud-notes-5.dump' }) }));
  } finally { confirmMock.mockRestore(); }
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
