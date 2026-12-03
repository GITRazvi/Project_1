import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { adminDashboardUrl } from './admin-url';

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
  it('uses the admin HTTPS port in production and the same origin in development', () => {
    expect(adminDashboardUrl('https://192.168.68.52')).toBe('https://192.168.68.52:8443/admin');
    expect(adminDashboardUrl('http://localhost:5173')).toBe('http://localhost:5173/admin');
  });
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
    expect(screen.queryByRole('link', { name: 'Admin dashboard' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search notes and tags'), { target: { value: 'security' } });
    expect(screen.getByRole('heading', { name: 'Cloud practice' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search notes and tags'), { target: { value: 'no-match' } });
    expect(screen.getByText('No notes match your search.')).toBeInTheDocument();
  });

  it('lets an administrator open the dashboard from the app', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/auth/me') return apiResponse({ ...testUser, isAdmin: true });
      if (String(input) === '/api/notes') return apiResponse([]);
      throw new Error(`Unexpected request: ${String(input)}`);
    }));
    render(<App />);
    const link = await screen.findByRole('link', { name: 'Admin dashboard' });
    expect(link).toHaveAttribute('href', new URL('/admin', window.location.origin).toString());
  });

  it('shows the dashboard link immediately after an administrator signs in', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/auth/me') return apiResponse({}, 401);
      if (String(input) === '/api/auth/login') return apiResponse({ ...testUser, isAdmin: true });
      if (String(input) === '/api/notes') return apiResponse([]);
      throw new Error(`Unexpected request: ${String(input)}`);
    }));
    render(<App />);
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: testUser.email } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct-horse-battery-staple' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByRole('link', { name: 'Admin dashboard' })).toBeInTheDocument();
  });

  it('changes the password from account settings and returns to sign in', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/auth/me') return apiResponse(testUser);
      if (String(input) === '/api/notes') return apiResponse([]);
      if (String(input) === '/api/account/password') return apiResponse({ message: 'Changed' });
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Account settings' }));
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'old-password' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-password' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'different-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(screen.getByRole('alert')).toHaveTextContent('do not match');
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'new-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByText('Password changed. Please sign in again.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/account/password', expect.objectContaining({ body: JSON.stringify({ currentPassword: 'old-password', newPassword: 'new-password' }) }));
  });

  it('requires confirmation before deleting an account', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/auth/me') return apiResponse(testUser);
      if (String(input) === '/api/notes') return apiResponse([]);
      if (String(input) === '/api/account/delete') return apiResponse({ message: 'Deleted' });
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Account settings' }));
    fireEvent.change(screen.getByLabelText('Current password for deletion'), { target: { value: 'old-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    expect(fetchMock).not.toHaveBeenCalledWith('/api/account/delete', expect.anything());
    fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    expect(await screen.findByText('Your account was deleted.')).toBeInTheDocument();
    confirm.mockRestore();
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
