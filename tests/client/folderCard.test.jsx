import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { FolderCard } from '../../src/components/FileCards';

const baseFolder = { id: 'fld-a', name: 'Projects', color: '#3b82f6', parentId: null, linked: false };

describe('Folder card three-dot menu', () => {
  it('hides the menu by default and opens it on click', () => {
    render(<FolderCard folder={baseFolder} isDark fileCount={3} childFolderCount={2} onRename={vi.fn()} />);
    expect(screen.queryByTestId('folder-menu-panel-fld-a')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('folder-menu-fld-a'));
    expect(screen.getByTestId('folder-menu-panel-fld-a')).toBeInTheDocument();
  });

  it('offers rename, colour, move and delete actions', () => {
    const onRename = vi.fn();
    const onRecolor = vi.fn();
    const onMove = vi.fn();
    const onDelete = vi.fn();
    render(
      <FolderCard
        folder={baseFolder}
        isDark
        onRename={onRename}
        onRecolor={onRecolor}
        onMove={onMove}
        onDelete={onDelete}
      />
    );
    fireEvent.click(screen.getByTestId('folder-menu-fld-a'));
    const panel = screen.getByTestId('folder-menu-panel-fld-a');
    fireEvent.click(within(panel).getByRole('menuitem', { name: /rename/i }));
    expect(onRename).toHaveBeenCalledWith(baseFolder);
    fireEvent.click(screen.getByTestId('folder-menu-fld-a'));
    fireEvent.click(within(screen.getByTestId('folder-menu-panel-fld-a')).getByRole('menuitem', { name: /move/i }));
    expect(onMove).toHaveBeenCalledWith(baseFolder);
    fireEvent.click(screen.getByTestId('folder-menu-fld-a'));
    fireEvent.click(within(screen.getByTestId('folder-menu-panel-fld-a')).getByRole('menuitem', { name: /delete/i }));
    expect(onDelete).toHaveBeenCalledWith(baseFolder);
  });

  it('shows nested counts (folders and files), not just files', () => {
    render(<FolderCard folder={baseFolder} isDark fileCount={3} childFolderCount={2} />);
    expect(screen.getByText('2 folders · 3 files')).toBeInTheDocument();
  });

  it('shows "Empty folder" when nothing is inside', () => {
    render(<FolderCard folder={baseFolder} isDark fileCount={0} childFolderCount={0} />);
    expect(screen.getByText('Empty folder')).toBeInTheDocument();
  });

  it('accepts dropped files for upload into that folder', () => {
    const onDropFiles = vi.fn();
    render(<FolderCard folder={baseFolder} isDark onDropFiles={onDropFiles} />);
    const card = screen.getByTestId('folder-card-fld-a');
    const file = new File(['hello'], 'note.txt', { type: 'text/plain' });
    fireEvent.drop(card, { dataTransfer: { files: [file] } });
    expect(onDropFiles).toHaveBeenCalledTimes(1);
    expect(onDropFiles.mock.calls[0][0][0].name).toBe('note.txt');
    expect(onDropFiles.mock.calls[0][1].id).toBe('fld-a');
  });

  it('accepts existing TaleCloud file ids dropped onto a folder', () => {
    const onDropFileIds = vi.fn();
    render(<FolderCard folder={baseFolder} isDark onDropFileIds={onDropFileIds} />);
    const card = screen.getByTestId('folder-card-fld-a');
    fireEvent.drop(card, {
      dataTransfer: {
        files: [],
        getData: (type) => type === 'application/x-talecloud-file-ids' ? JSON.stringify(['f1', 'f2']) : '',
      },
    });
    expect(onDropFileIds).toHaveBeenCalledWith(['f1', 'f2'], baseFolder);
  });

  it('closes the menu when clicking outside', async () => {
    render(<FolderCard folder={baseFolder} isDark onRename={vi.fn()} />);
    fireEvent.click(screen.getByTestId('folder-menu-fld-a'));
    expect(screen.getByTestId('folder-menu-panel-fld-a')).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(screen.queryByTestId('folder-menu-panel-fld-a')).not.toBeInTheDocument());
  });
});
