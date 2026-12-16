import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FilesView } from '../../src/components/views/FilesView';

const now = Date.now();
const DAY = 24 * 60 * 60 * 1000;

const FOLDERS = [
  { id: 'fld-1', name: 'Documents', color: '#3b82f6', parentId: null },
];

const FILES = [
  { id: 'f-today', name: 'today-photo.png', size: 1024, mime: 'image/png', category: 'images', folderId: null, createdAt: now - 1000, storageMode: 'telegram' },
  { id: 'f-old', name: 'old-report.pdf', size: 4096, mime: 'application/pdf', category: 'documents', folderId: null, createdAt: now - 400 * DAY, storageMode: 'telegram' },
  { id: 'f-week', name: 'week-note.txt', size: 512, mime: 'text/plain', category: 'documents', folderId: null, createdAt: now - 3 * DAY, storageMode: 'telegram' },
];

function renderView(extra = {}) {
  const props = {
    files: FILES,
    folders: FOLDERS,
    activeFolderId: null,
    isDark: true,
    onSelectFolder: vi.fn(),
    onPreviewFile: vi.fn(),
    onTrashFile: vi.fn().mockResolvedValue(true),
    onToggleStar: vi.fn(),
    onShareFile: vi.fn(),
    onRenameFile: vi.fn(),
    onFileDetails: vi.fn(),
    onMoveFiles: vi.fn(),
    onBulkAction: vi.fn().mockResolvedValue({}),
    onBulkDownload: vi.fn(),
    ...extra,
  };
  render(<FilesView {...props} />);
  return props;
}

describe('FilesView date filter (Step 5)', () => {
  it('shows all files by default', () => {
    renderView();
    expect(screen.getByText('today-photo.png')).toBeInTheDocument();
    expect(screen.getByText('week-note.txt')).toBeInTheDocument();
  });

  it('filters to today only', async () => {
    renderView();
    fireEvent.click(screen.getByTestId('date-filter-button'));
    fireEvent.click(screen.getByTestId('date-filter-today'));
    await waitFor(() => expect(screen.queryByText('week-note.txt')).not.toBeInTheDocument());
    expect(screen.getByText('today-photo.png')).toBeInTheDocument();
  });

  it('filters to the last 7 days but not older items', async () => {
    renderView();
    fireEvent.click(screen.getByTestId('date-filter-button'));
    fireEvent.click(screen.getByTestId('date-filter-week'));
    await waitFor(() => expect(screen.queryByText('old-report.pdf')).not.toBeInTheDocument());
    expect(screen.getByText('week-note.txt')).toBeInTheDocument();
    expect(screen.getByText('today-photo.png')).toBeInTheDocument();
  });

  it('supports a custom range and clears it again', async () => {
    renderView();
    fireEvent.click(screen.getByTestId('date-filter-button'));
    fireEvent.click(screen.getByTestId('date-filter-custom'));

    const iso = (d) => new Date(d).toISOString().slice(0, 10);
    fireEvent.change(screen.getByTestId('date-filter-from'), { target: { value: iso(now - 5 * DAY) } });
    fireEvent.change(screen.getByTestId('date-filter-to'), { target: { value: iso(now) } });
    fireEvent.click(screen.getByTestId('date-filter-apply'));

    await waitFor(() => expect(screen.queryByText('old-report.pdf')).not.toBeInTheDocument());
    expect(screen.getByText('week-note.txt')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('date-filter-button'));
    fireEvent.click(screen.getByTestId('date-filter-all'));
    await waitFor(() => expect(screen.getByText('old-report.pdf')).toBeInTheDocument());
  });
});

describe('FilesView bulk file actions (Step 5)', () => {
  it('selects all files and exposes the bulk bar', async () => {
    renderView();
    fireEvent.click(screen.getByRole('button', { name: /select all/i }));
    await waitFor(() => expect(screen.getByTestId('bulk-move')).toBeInTheDocument());
    expect(screen.getByTestId('bulk-trash')).toBeInTheDocument();
  });

  it('routes bulk trash through the batch endpoint', async () => {
    const props = renderView();
    fireEvent.click(screen.getByRole('button', { name: /select all/i }));
    fireEvent.click(screen.getByTestId('bulk-trash'));
    fireEvent.click(screen.getByTestId('bulk-trash-confirm'));
    await waitFor(() =>
      expect(props.onBulkAction).toHaveBeenCalledWith('trash', expect.arrayContaining(['f-today', 'f-week']))
    );
  });

  it('opens the move dialog for the selected files', async () => {
    const props = renderView();
    fireEvent.click(screen.getByRole('button', { name: /select all/i }));
    fireEvent.click(screen.getByTestId('bulk-move'));
    await waitFor(() => expect(props.onMoveFiles).toHaveBeenCalled());
    expect(props.onMoveFiles.mock.calls[0][0]).toHaveLength(3);
  });
});

describe('FilesView search and organization (Step 6)', () => {
  it('searches MIME type, tags and folder path as well as file names', async () => {
    const files = [
      { id: 'f-photo', name: 'holiday.bin', size: 2048, mime: 'image/jpeg', category: 'images', folderId: 'fld-1', createdAt: now, tags: ['Travel'] },
      { id: 'f-doc', name: 'notes.txt', size: 2048, mime: 'text/plain', category: 'documents', folderId: null, createdAt: now },
    ];
    renderView({ files });
    const input = screen.getByTestId('files-search-input');
    fireEvent.change(input, { target: { value: 'image/jpeg' } });
    expect(screen.getByText('holiday.bin')).toBeInTheDocument();
    expect(screen.queryByText('notes.txt')).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'travel' } });
    expect(screen.getByText('holiday.bin')).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'cloud / documents' } });
    expect(screen.getByText('holiday.bin')).toBeInTheDocument();
    expect(screen.queryByText('notes.txt')).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'documents' } });
    expect(screen.getByText('notes.txt')).toBeInTheDocument();
  });

  it('filters by file size and starred status, then clears all filters', async () => {
    const files = [
      { id: 'f-small', name: 'small.txt', size: 512, category: 'documents', folderId: null, createdAt: now, starred: true },
      { id: 'f-large', name: 'large.zip', size: 150 * 1024 * 1024, category: 'other', folderId: null, createdAt: now, starred: false },
    ];
    renderView({ files });
    fireEvent.change(screen.getByTestId('size-filter'), { target: { value: 'large' } });
    expect(screen.getByText('large.zip')).toBeInTheDocument();
    expect(screen.queryByText('small.txt')).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId('size-filter'), { target: { value: 'all' } });
    fireEvent.click(screen.getByTestId('starred-only-filter'));
    expect(screen.getByText('small.txt')).toBeInTheDocument();
    expect(screen.queryByText('large.zip')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('clear-all-file-filters'));
    expect(screen.getByText('large.zip')).toBeInTheDocument();
  });
});
