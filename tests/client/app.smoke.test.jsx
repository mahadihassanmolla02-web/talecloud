import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

/**
 * Mounts the real App with an already signed-in user (the same localStorage key
 * the landing page writes) and walks every main view. This is the closest thing
 * to an end-to-end browser run available in this sandbox — the Playwright
 * browser CDN is blocked — and it catches render-time crashes that a build
 * alone does not catch.
 */

const FOLDERS = [
  { id: 'a', name: 'Projects', color: '#3b82f6', parentId: null, createdAt: 1 },
  { id: 'b', name: '2026', color: '#10b981', parentId: 'a', createdAt: 2 },
];
const FILES = [
  { id: 'f1', name: 'photo.jpg', size: 1000, category: 'images', folderId: 'a', createdAt: 5, previewUrl: '/x.jpg', downloadUrl: '/d' },
  { id: 'f2', name: 'clip.mp4', size: 5000, category: 'videos', folderId: 'b', createdAt: 6, previewUrl: '/x.mp4', downloadUrl: '/d' },
  { id: 'f3', name: 'notes.txt', size: 100, category: 'documents', folderId: null, createdAt: 7, downloadUrl: '/d' },
];

function mockApi() {
  return vi.fn(async (url, options = {}) => {
    const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (url === '/api/config') {
      return json({ settings: { features: { freeFolderLimit: 20, freeColorLimit: 3, silverGlassProOnly: true } } });
    }
    if (url.startsWith('/api/auth/status')) return json({ configured: false, liveOtpEnabled: false, demoLoginEnabled: true });
    if (url.startsWith('/api/cloud/data')) return json({ folders: FOLDERS, files: FILES, trashedFiles: [], vaultFiles: [], pendingUploads: [] });
    if (url.startsWith('/api/pro/status')) return json({ isPro: false, isAdmin: false });
    if (url.startsWith('/api/people/groups')) return json({ groups: [] });
    if (url === '/api/activity') return json({ ok: true });
    return json({ ok: true });
  });
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('tale_user', JSON.stringify({
    id: 'u1', name: 'Test User', handle: '@test', phone: '+8801711111111', isPro: false, isAdmin: false,
  }));
  globalThis.fetch = mockApi();
});

describe('App renders every view signed in', () => {
  it('loads Home with the six-button toolbar and nested folders', async () => {
    const { default: App } = await import('../../src/App.jsx');
    render(<App />);

    await waitFor(() => expect(screen.getByTestId('home-toolbar')).toBeInTheDocument());
    const toolbar = screen.getByTestId('home-toolbar');
    expect(within(toolbar).getByTestId('toolbar-upload-folder')).toBeInTheDocument();
    expect(within(toolbar).getByTestId('toolbar-upload-file')).toBeInTheDocument();
    // Home lists top-level folders only
    const grid = screen.getByTestId('home-folders-grid');
    expect(within(grid).getByText('Projects')).toBeInTheDocument();
    expect(within(grid).queryByText('2026')).not.toBeInTheDocument();
  });

  it('navigates to Files, Photos, Starred, Vault, Trash, Settings and People', async () => {
    const { default: App } = await import('../../src/App.jsx');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('home-toolbar')).toBeInTheDocument());

    const sidebar = document.querySelector('aside');
    expect(sidebar).toBeTruthy();

    const clickNav = async (label) => {
      const button = within(sidebar).getByRole('button', { name: label });
      fireEvent.click(button);
      await waitFor(() => expect(document.body.textContent.length).toBeGreaterThan(50));
    };

    await clickNav('Files');
    await waitFor(() => expect(screen.getByTestId('file-toolbar')).toBeInTheDocument());
    expect(screen.getByText('notes.txt')).toBeInTheDocument();

    for (const label of ['Photos', 'Starred', 'Private Vault', 'Recent', 'Shared', 'Trash', 'Settings', 'People']) {
      await clickNav(label);
    }
    // App still alive, no error boundary text
    expect(document.body.textContent).not.toMatch(/Something went wrong/i);
  });

  it('opens a folder, shows its breadcrumb, and returns to Cloud', async () => {
    const { default: App } = await import('../../src/App.jsx');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('home-folders-grid')).toBeInTheDocument());

    // Clicks on a folder card land on its overlay button (the label/text is
    // intentionally pointer-events-none), so target that like a real user.
    fireEvent.click(screen.getByRole('button', { name: 'Open folder Projects' }));
    await waitFor(() => expect(screen.getByTestId('files-breadcrumb')).toBeInTheDocument());
    expect(within(screen.getByTestId('files-breadcrumb')).getByText('Projects')).toBeInTheDocument();
    // 2026 is a child of Projects and must be visible inside it
    expect(within(screen.getByTestId('files-folders-section')).getByText('2026')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('breadcrumb-up'));
    await waitFor(() => expect(screen.getByText('Cloud', { selector: 'button' })).toBeInTheDocument());
  });

  it('opens the New Folder dialog from the toolbar', async () => {
    const { default: App } = await import('../../src/App.jsx');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('home-toolbar')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('toolbar-new-folder'));
    await waitFor(() => expect(screen.getByPlaceholderText(/Folder name/i)).toBeInTheDocument());
    expect(screen.getAllByText('New folder').length).toBeGreaterThan(0);
  });

  it('opens the folder three-dot menu and the rename dialog', async () => {
    const { default: App } = await import('../../src/App.jsx');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('home-folders-grid')).toBeInTheDocument());

    fireEvent.click(screen.getByTestId('folder-menu-a'));
    const panel = screen.getByTestId('folder-menu-panel-a');
    fireEvent.click(within(panel).getByRole('menuitem', { name: /rename/i }));
    await waitFor(() => expect(screen.getByTestId('rename-folder-dialog')).toBeInTheDocument());
    expect(screen.getByTestId('rename-folder-input')).toHaveValue('Projects');

    fireEvent.change(screen.getByTestId('rename-folder-input'), { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByTestId('rename-folder-submit'));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(
      '/api/cloud/folders/a',
      expect.objectContaining({ method: 'PATCH' })
    ));
  });

  it('opens the move dialog and hides the folder’s own subtree from targets', async () => {
    const { default: App } = await import('../../src/App.jsx');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('home-folders-grid')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('folder-menu-a'));
    fireEvent.click(within(screen.getByTestId('folder-menu-panel-a')).getByRole('menuitem', { name: /move/i }));
    await waitFor(() => expect(screen.getByTestId('move-folder-dialog')).toBeInTheDocument());
    // "Projects" cannot be moved into itself or its child "2026"
    expect(screen.queryByTestId('move-target-a')).not.toBeInTheDocument();
    expect(screen.queryByTestId('move-target-b')).not.toBeInTheDocument();
    expect(screen.getByTestId('move-target-root')).toBeInTheDocument();
  });

  it('has no bottom-right Folder Update widget', async () => {
    const { default: App } = await import('../../src/App.jsx');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('home-toolbar')).toBeInTheDocument());
    expect(document.body.textContent.toLowerCase()).not.toContain('folder update');
  });

  it('has no "Upload Folder" entry in the sidebar or mobile drawer', async () => {
    const { default: App } = await import('../../src/App.jsx');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('home-toolbar')).toBeInTheDocument());
    // Upload Folder must live only in the toolbar.
    const sidebar = document.querySelector('aside');
    expect(sidebar.textContent).not.toMatch(/upload folder/i);
    const toolbar = screen.getByTestId('home-toolbar');
    expect(within(toolbar).getByTestId('toolbar-upload-folder')).toBeInTheDocument();
  });
});

describe('Refresh recovery banner', () => {
  it('offers to continue unfinished chunk uploads after a reload', async () => {
    globalThis.fetch = vi.fn(async (url) => {
      const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
      if (url === '/api/config') return json({ settings: { features: {} } });
      if (url.startsWith('/api/cloud/data')) {
        return json({
          folders: [], files: [], trashedFiles: [], vaultFiles: [],
          pendingUploads: [{ uploadId: 'up-123', name: 'holiday.mp4', size: 20971520, chunkSize: 8388608, receivedChunks: [0], uploadedBytes: 8388608, target: 'cloud', folderId: null }],
        });
      }
      if (url.startsWith('/api/pro/status')) return json({ isPro: false, isAdmin: false });
      return json({ ok: true });
    });
    const { default: App } = await import('../../src/App.jsx');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('resume-uploads-banner')).toBeInTheDocument());
    expect(screen.getByTestId('resume-uploads-banner').textContent).toContain('holiday.mp4');

    fireEvent.click(screen.getByTestId('resume-uploads-button'));
    await waitFor(() => expect(screen.queryByTestId('resume-uploads-banner')).not.toBeInTheDocument());
    // The session id is remembered so re-selecting the file resumes it.
    const resumeMap = JSON.parse(localStorage.getItem('talecloud_resume_uploads_v1') || '{}');
    expect(Object.values(resumeMap).some((entry) => entry.uploadId === 'up-123')).toBe(true);
  });

  it('discards unfinished uploads on request', async () => {
    const calls = [];
    globalThis.fetch = vi.fn(async (url, options = {}) => {
      calls.push(`${options.method || 'GET'} ${url}`);
      const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
      if (url === '/api/config') return json({ settings: { features: {} } });
      if (url.startsWith('/api/cloud/data')) {
        return json({ folders: [], files: [], trashedFiles: [], vaultFiles: [], pendingUploads: [{ uploadId: 'up-9', name: 'x.bin', size: 10, chunkSize: 8, receivedChunks: [0], target: 'cloud', folderId: null }] });
      }
      if (url.startsWith('/api/pro/status')) return json({ isPro: false, isAdmin: false });
      return json({ ok: true });
    });
    const { default: App } = await import('../../src/App.jsx');
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('discard-uploads-button')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('discard-uploads-button'));
    await waitFor(() => expect(calls).toContain('DELETE /api/cloud/uploads/up-9'));
  });
});
