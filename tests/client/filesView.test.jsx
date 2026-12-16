import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { FilesView } from '../../src/components/views/FilesView';

const FOLDERS = [
  { id: 'root-1', name: 'Projects', color: '#3b82f6', parentId: null },
  { id: 'child-1', name: '2026', color: '#10b981', parentId: 'root-1' },
  { id: 'grand-1', name: 'Q4', color: '#f59e0b', parentId: 'child-1' },
];

const FILES = [
  { id: 'f1', name: 'root.txt', size: 10, category: 'documents', folderId: null, createdAt: 1 },
  { id: 'f2', name: 'plan.pdf', size: 20, category: 'documents', folderId: 'root-1', createdAt: 2 },
  { id: 'f3', name: 'deep-plan.pdf', size: 30, category: 'documents', folderId: 'grand-1', createdAt: 3 },
];

function renderView(props = {}) {
  const handlers = {
    onSelectFolder: vi.fn(),
    onSync: vi.fn(),
    onUploadClick: vi.fn(),
    onUploadFolder: vi.fn(),
    onNewFolder: vi.fn(),
    onNavigate: vi.fn(),
    onPreviewFile: vi.fn(),
    onToggleStar: vi.fn(),
    onShareFile: vi.fn(),
    onTrashFile: vi.fn(),
    onDeleteFolder: vi.fn(),
    onBulkDownload: vi.fn(),
    onRenameFolder: vi.fn(),
    onRecolorFolder: vi.fn(),
    onMoveFolder: vi.fn(),
    ...props,
  };
  const utils = render(<FilesView files={FILES} folders={FOLDERS} isDark interfaceStyle="paper" {...handlers} />);
  return { ...utils, ...handlers };
}

describe('Files view — Step 6 verification', () => {
  it('renders the six-button toolbar', () => {
    renderView();
    expect(screen.getByTestId('file-toolbar')).toBeInTheDocument();
    expect(screen.getByTestId('toolbar-upload-folder')).toBeInTheDocument();
    expect(screen.getByTestId('toolbar-upload-file')).toBeInTheDocument();
    expect(screen.getByTestId('toolbar-new-folder')).toBeInTheDocument();
    expect(screen.getByTestId('toolbar-view-toggle')).toBeInTheDocument();
    expect(screen.getByTestId('toolbar-refresh')).toBeInTheDocument();
    expect(screen.getByTestId('toolbar-more')).toBeInTheDocument();
  });

  it('shows only top-level folders and files at the cloud root', () => {
    renderView();
    const section = screen.getByTestId('files-folders-section');
    expect(within(section).getByText('Projects')).toBeInTheDocument();
    expect(within(section).queryByText('2026')).not.toBeInTheDocument();
    expect(screen.getByText('root.txt')).toBeInTheDocument();
    expect(screen.queryByText('plan.pdf')).not.toBeInTheDocument();
  });

  it('navigates into a nested folder and back up via breadcrumb', () => {
    const { onSelectFolder } = renderView({ activeFolderId: 'child-1' });
    // 2026 is open: its child Q4 is the only folder shown
    const section = screen.getByTestId('files-folders-section');
    expect(within(section).getByText('Q4')).toBeInTheDocument();
    expect(within(section).queryByText('Projects')).not.toBeInTheDocument();

    // breadcrumb: Cloud > Projects > 2026
    expect(screen.getByTestId('breadcrumb-root-1')).toHaveTextContent('Projects');
    expect(screen.getByText('2026', { selector: 'h1' })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('breadcrumb-root-1'));
    expect(onSelectFolder).toHaveBeenCalledWith('root-1');

    fireEvent.click(screen.getByTestId('breadcrumb-up'));
    expect(onSelectFolder).toHaveBeenCalledWith('root-1');
  });

  it('global search finds files in nested folders and shows their location', () => {
    const { onSelectFolder } = renderView({ activeFolderId: null });
    const input = screen.getByTestId('files-search-input');
    fireEvent.change(input, { target: { value: 'plan' } });

    expect(screen.getByText('plan.pdf')).toBeInTheDocument();
    expect(screen.getByText('deep-plan.pdf')).toBeInTheDocument();
    expect(screen.queryByText('root.txt')).not.toBeInTheDocument();

    // location labels: "Cloud / Projects" and "Cloud / Projects / 2026 / Q4"
    expect(screen.getByText('Cloud / Projects')).toBeInTheDocument();
    expect(screen.getByText('Cloud / Projects / 2026 / Q4')).toBeInTheDocument();

    // clicking a location chip opens that folder
    fireEvent.click(screen.getByText('Cloud / Projects'));
    expect(onSelectFolder).toHaveBeenCalledWith('root-1');
  });

  it('search also returns matching folders with their path', () => {
    renderView();
    fireEvent.change(screen.getByTestId('files-search-input'), { target: { value: 'q4' } });
    const folderResults = screen.getByTestId('search-folder-results');
    expect(within(folderResults).getByText('Q4')).toBeInTheDocument();
    expect(within(folderResults).getByText('Cloud / Projects / 2026')).toBeInTheDocument();
  });

  it('toggles between grid and list view and remembers the choice', () => {
    const { onToggleView } = renderView();
    expect(screen.getByTestId('files-grid')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('toolbar-view-toggle'));
    expect(screen.getByTestId('files-list')).toBeInTheDocument();
    expect(localStorage.getItem('talecloud_view_mode')).toBe('list');
  });

  it('sorts by name and size', () => {
    // Two extra root files so ordering can actually differ.
    const files = [
      ...FILES,
      { id: 'f4', name: 'aaa.txt', size: 99, category: 'documents', folderId: null, createdAt: 4 },
    ];
    render(<FilesView files={files} folders={FOLDERS} isDark interfaceStyle="paper" />);
    const gridNames = () =>
      Array.from(screen.getByTestId('files-grid').querySelectorAll('[data-file-name]')).map((n) =>
        n.getAttribute('data-file-name')
      );

    // Newest first (default): aaa.txt (createdAt 4), root.txt (1)
    expect(gridNames()).toEqual(['aaa.txt', 'root.txt']);

    fireEvent.click(screen.getByText('Newest first'));
    fireEvent.click(screen.getByText('Name A–Z'));
    expect(gridNames()).toEqual(['aaa.txt', 'root.txt']);

    fireEvent.click(screen.getByText('Name A–Z'));
    fireEvent.click(screen.getByText('Largest first'));
    expect(gridNames()).toEqual(['aaa.txt', 'root.txt']);

    fireEvent.click(screen.getByText('Largest first'));
    fireEvent.click(screen.getByText('Oldest first'));
    expect(gridNames()).toEqual(['root.txt', 'aaa.txt']);
  });

  it('supports bulk selection with Select all', () => {
    renderView();
    fireEvent.click(screen.getByRole('button', { name: /select all/i }));
    expect(screen.getByText('1 selected')).toBeInTheDocument();
  });

  it('calls upload handlers from the toolbar', () => {
    const { onUploadClick, onUploadFolder, onNewFolder, onSync } = renderView();
    fireEvent.click(screen.getByTestId('toolbar-upload-file'));
    fireEvent.click(screen.getByTestId('toolbar-upload-folder'));
    fireEvent.click(screen.getByTestId('toolbar-new-folder'));
    fireEvent.click(screen.getByTestId('toolbar-refresh'));
    expect(onUploadClick).toHaveBeenCalled();
    expect(onUploadFolder).toHaveBeenCalled();
    expect(onNewFolder).toHaveBeenCalled();
    expect(onSync).toHaveBeenCalled();
  });

  it('never renders a "Folder Update" bottom-right widget', () => {
    renderView();
    expect(screen.queryByText(/folder update/i)).not.toBeInTheDocument();
    expect(document.body.textContent.toLowerCase()).not.toContain('folder update');
  });
});
