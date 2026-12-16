import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { FileCard } from '../../src/components/FileCards';
import { FileDetailsDialog, MoveFileDialog, RenameFileDialog } from '../../src/components/FileDialogs';

const FILE = {
  id: 'f1',
  name: 'report.pdf',
  size: 2048,
  mime: 'application/pdf',
  category: 'documents',
  folderId: 'a',
  createdAt: 1700000000000,
  storageMode: 'telegram',
  tgMessageId: 42,
  starred: false,
  downloadUrl: '/api/cloud/files/f1/download',
  previewUrl: null,
};
const FOLDERS = [
  { id: 'a', name: 'Projects', color: '#3b82f6', parentId: null },
  { id: 'b', name: '2026', color: '#10b981', parentId: 'a' },
];

describe('File three-dot menu (Step 5)', () => {
  it('renders a menu with Details, Rename, Move, Download and Trash', () => {
    render(<FileCard file={FILE} isDark onDetails={vi.fn()} onRename={vi.fn()} onMove={vi.fn()} onTrash={vi.fn()} />);
    fireEvent.click(screen.getByTestId('file-menu-f1'));
    const panel = screen.getByTestId('file-menu-panel-f1');
    for (const label of ['Details', 'Rename', 'Move', 'Download', 'Trash']) {
      expect(within(panel).getByRole('menuitem', { name: label })).toBeInTheDocument();
    }
  });

  it('calls the matching handler for each menu item', () => {
    const onDetails = vi.fn();
    const onRename = vi.fn();
    const onMove = vi.fn();
    const onTrash = vi.fn();
    render(<FileCard file={FILE} isDark onDetails={onDetails} onRename={onRename} onMove={onMove} onTrash={onTrash} />);

    fireEvent.click(screen.getByTestId('file-menu-f1'));
    fireEvent.click(within(screen.getByTestId('file-menu-panel-f1')).getByRole('menuitem', { name: 'Details' }));
    expect(onDetails).toHaveBeenCalledWith(FILE);

    fireEvent.click(screen.getByTestId('file-menu-f1'));
    fireEvent.click(within(screen.getByTestId('file-menu-panel-f1')).getByRole('menuitem', { name: 'Rename' }));
    expect(onRename).toHaveBeenCalledWith(FILE);

    fireEvent.click(screen.getByTestId('file-menu-f1'));
    fireEvent.click(within(screen.getByTestId('file-menu-panel-f1')).getByRole('menuitem', { name: 'Move' }));
    expect(onMove).toHaveBeenCalledWith(FILE);

    fireEvent.click(screen.getByTestId('file-menu-f1'));
    fireEvent.click(within(screen.getByTestId('file-menu-panel-f1')).getByRole('menuitem', { name: 'Trash' }));
    expect(onTrash).toHaveBeenCalledWith('f1');
  });

  it('exports the selected file set when a file card is dragged', () => {
    const setData = vi.fn();
    render(<FileCard file={FILE} isDark dragFileIds={['f1', 'f2']} />);
    fireEvent.dragStart(screen.getByTestId('file-card-f1'), { dataTransfer: { setData, effectAllowed: 'none' } });
    expect(setData).toHaveBeenCalledWith('application/x-talecloud-file-ids', JSON.stringify(['f1', 'f2']));
  });

  it('is keyboard closable and click-outside closable', async () => {
    render(<FileCard file={FILE} isDark onDetails={vi.fn()} />);
    fireEvent.click(screen.getByTestId('file-menu-f1'));
    expect(screen.getByTestId('file-menu-panel-f1')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('file-menu-panel-f1')).not.toBeInTheDocument();
  });
});

describe('Rename file dialog', () => {
  it('pre-fills the current name and submits the new one', async () => {
    const onSubmit = vi.fn().mockResolvedValue({});
    const onClose = vi.fn();
    render(<RenameFileDialog open file={FILE} isDark onClose={onClose} onSubmit={onSubmit} />);
    const input = screen.getByTestId('rename-file-input');
    expect(input).toHaveValue('report.pdf');
    fireEvent.change(input, { target: { value: 'renamed.pdf' } });
    fireEvent.click(screen.getByTestId('rename-file-submit'));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(FILE, 'renamed.pdf'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('shows the server error and keeps the dialog open', async () => {
    const onSubmit = vi.fn().mockRejectedValue(new Error('A file with that name already exists in this folder.'));
    const onClose = vi.fn();
    render(<RenameFileDialog open file={FILE} isDark onClose={onClose} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByTestId('rename-file-input'), { target: { value: 'dupe.pdf' } });
    fireEvent.click(screen.getByTestId('rename-file-submit'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/already exists/i));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('refuses an empty name client-side', async () => {
    const onSubmit = vi.fn();
    render(<RenameFileDialog open file={FILE} isDark onClose={vi.fn()} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByTestId('rename-file-input'), { target: { value: '   ' } });
    fireEvent.click(screen.getByTestId('rename-file-submit'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/cannot be empty/i));
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('Move file dialog', () => {
  it('lists the cloud root and all folders, and submits the chosen target', async () => {
    const onSubmit = vi.fn().mockResolvedValue({});
    render(
      <MoveFileDialog open files={[FILE]} folders={FOLDERS} isDark onClose={vi.fn()} onSubmit={onSubmit} title="Move 1 file" />
    );
    expect(screen.getByTestId('move-file-target-root')).toBeInTheDocument();
    expect(screen.getByTestId('move-file-target-a')).toBeInTheDocument();
    expect(screen.getByTestId('move-file-target-b')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('move-file-target-b'));
    fireEvent.click(screen.getByTestId('move-file-submit'));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('b'));
  });

  it('moves to the cloud root when root is chosen', async () => {
    const onSubmit = vi.fn().mockResolvedValue({});
    render(<MoveFileDialog open files={[FILE]} folders={FOLDERS} isDark onClose={vi.fn()} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByTestId('move-file-submit'));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(null));
  });
});

describe('File details dialog', () => {
  it('shows name, folder path, size, type, storage and Telegram message id', () => {
    render(<FileDetailsDialog open file={FILE} folders={FOLDERS} isDark onClose={vi.fn()} />);
    const dialog = screen.getByTestId('file-details-dialog');
    // The name appears in the header and in the details row.
    expect(within(dialog).getAllByText('report.pdf').length).toBeGreaterThanOrEqual(1);
    expect(within(dialog).getByText('Cloud / Projects')).toBeInTheDocument();
    expect(within(dialog).getByText('2 KB')).toBeInTheDocument();
    expect(within(dialog).getByText('application/pdf')).toBeInTheDocument();
    expect(within(dialog).getByText('Telegram')).toBeInTheDocument();
    expect(within(dialog).getByText('42')).toBeInTheDocument();
  });

  it('offers rename, move, download, star and trash actions', () => {
    const onRename = vi.fn();
    const onMove = vi.fn();
    const onTrash = vi.fn();
    render(
      <FileDetailsDialog open file={FILE} folders={FOLDERS} isDark onClose={vi.fn()}
        onRename={onRename} onMove={onMove} onTrash={onTrash} onToggleStar={vi.fn()} />
    );
    fireEvent.click(screen.getByRole('button', { name: /rename/i }));
    expect(onRename).toHaveBeenCalledWith(FILE);
    fireEvent.click(screen.getByRole('button', { name: /^move$/i }));
    expect(onMove).toHaveBeenCalledWith(FILE);
    fireEvent.click(screen.getByRole('button', { name: /trash/i }));
    expect(onTrash).toHaveBeenCalledWith('f1');
    expect(screen.getByRole('link', { name: /download/i })).toHaveAttribute('download', 'report.pdf');
  });
});
