import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { TrashView } from '../../src/components/views/TrashView';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

const FOLDERS = [{ id: 'fld-a', name: 'Projects', color: '#3b82f6' }];

const makeItem = (id, name, daysAgo, extra = {}) => ({
  id,
  name,
  category: 'documents',
  size: 2048,
  mime: 'application/pdf',
  trashed: true,
  trashedAt: now - daysAgo * DAY,
  folderId: null,
  createdAt: now - (daysAgo + 5) * DAY,
  ...extra,
});

const base = {
  isDark: true,
  interfaceStyle: 'paper',
  retentionDays: 30,
  folders: FOLDERS,
  onNavigate: vi.fn(),
  onPreviewFile: vi.fn(),
  onRestoreFile: vi.fn().mockResolvedValue(true),
  onDeleteForever: vi.fn().mockResolvedValue(true),
  onEmptyTrash: vi.fn().mockResolvedValue({ succeeded: 2, failed: 0 }),
  onPurgeSelected: vi.fn().mockResolvedValue({ succeeded: 1, failed: 0 }),
  onBulkDownload: vi.fn(),
  onRefresh: vi.fn(),
};

const renderTrash = (trashedFiles, overrides = {}) => {
  const props = { ...base, trashedFiles, ...overrides };
  render(<TrashView {...props} />);
  return props;
};

describe('Recycle Bin — empty state', () => {
  it('shows a friendly empty state', () => {
    renderTrash([]);
    expect(screen.getByTestId('trash-empty-state')).toBeInTheDocument();
    expect(screen.getByText(/recycle bin is empty/i)).toBeInTheDocument();
  });

  it('offers a way back to files', () => {
    const props = renderTrash([]);
    fireEvent.click(screen.getByRole('button', { name: /back to files/i }));
    expect(props.onNavigate).toHaveBeenCalledWith('files');
  });

  it('hides the empty-bin button when there is nothing to empty', () => {
    renderTrash([]);
    expect(screen.queryByTestId('trash-empty-button')).not.toBeInTheDocument();
  });
});

describe('Recycle Bin — retention display', () => {
  it('shows the retention window in the header', () => {
    renderTrash([makeItem('a', 'report.pdf', 2)]);
    expect(screen.getByText(/30 days/i)).toBeInTheDocument();
  });

  it('shows days left per item', () => {
    renderTrash([makeItem('a', 'report.pdf', 25)]);
    expect(screen.getByTestId('trash-days-a')).toHaveTextContent('5d left');
  });

  it('marks items past the window as expired', () => {
    renderTrash([makeItem('a', 'old.pdf', 40)]);
    expect(screen.getByTestId('trash-days-a')).toHaveTextContent(/expired/i);
  });

  it('warns when something is about to expire', () => {
    renderTrash([makeItem('a', 'soon.pdf', 28)]);
    expect(screen.getByTestId('trash-retention-banner')).toHaveTextContent(/within 3 days/i);
  });

  it('says nothing is removed until the window passes', () => {
    renderTrash([makeItem('a', 'fresh.pdf', 1)]);
    expect(screen.getByTestId('trash-retention-banner')).toHaveTextContent(/nothing is removed/i);
  });

  it('shows the original folder so restore location is obvious', () => {
    renderTrash([makeItem('a', 'in-folder.pdf', 2, { folderId: 'fld-a' })]);
    expect(screen.getByTestId('trash-item-a')).toHaveTextContent('Projects');
  });
});

describe('Recycle Bin — selection and bulk actions', () => {
  it('selects and deselects everything', () => {
    renderTrash([makeItem('a', 'a.pdf', 1), makeItem('b', 'b.pdf', 2)]);
    fireEvent.click(screen.getByTestId('trash-select-all'));
    expect(screen.getByTestId('trash-selected-count')).toHaveTextContent('2 selected');
    fireEvent.click(screen.getByTestId('trash-select-all'));
    expect(screen.getByTestId('trash-selected-count')).toHaveTextContent('0 selected');
  });

  it('selects a single item', () => {
    renderTrash([makeItem('a', 'a.pdf', 1), makeItem('b', 'b.pdf', 2)]);
    fireEvent.click(screen.getByTestId('trash-select-a'));
    expect(screen.getByTestId('trash-selected-count')).toHaveTextContent('1 selected');
  });

  it('restores the selected items', async () => {
    const props = renderTrash([makeItem('a', 'a.pdf', 1), makeItem('b', 'b.pdf', 2)]);
    fireEvent.click(screen.getByTestId('trash-select-all'));
    fireEvent.click(screen.getByTestId('trash-restore'));
    await waitFor(() => expect(props.onRestoreFile).toHaveBeenCalledTimes(2));
  });

  it('disables bulk actions when nothing is selected', () => {
    renderTrash([makeItem('a', 'a.pdf', 1)]);
    expect(screen.getByTestId('trash-restore')).toBeDisabled();
    expect(screen.getByTestId('trash-delete-forever')).toBeDisabled();
    expect(screen.getByTestId('trash-download')).toBeDisabled();
  });
});

describe('Recycle Bin — confirmation before permanent delete', () => {
  it('asks before deleting the selection for good', async () => {
    const props = renderTrash([makeItem('a', 'a.pdf', 1)]);
    fireEvent.click(screen.getByTestId('trash-select-a'));
    fireEvent.click(screen.getByTestId('trash-delete-forever'));

    const dialog = await screen.findByTestId('trash-confirm-dialog');
    expect(within(dialog).getByText(/delete permanently/i)).toBeInTheDocument();
    expect(props.onPurgeSelected).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('trash-confirm-ok'));
    await waitFor(() => expect(props.onPurgeSelected).toHaveBeenCalledWith(['a']));
  });

  it('does nothing when the user cancels', async () => {
    const props = renderTrash([makeItem('a', 'a.pdf', 1)]);
    fireEvent.click(screen.getByTestId('trash-select-a'));
    fireEvent.click(screen.getByTestId('trash-delete-forever'));
    await screen.findByTestId('trash-confirm-dialog');
    fireEvent.click(screen.getByTestId('trash-confirm-cancel'));

    await waitFor(() => expect(screen.queryByTestId('trash-confirm-dialog')).not.toBeInTheDocument());
    expect(props.onPurgeSelected).not.toHaveBeenCalled();
  });

  it('asks before emptying the whole bin', async () => {
    const props = renderTrash([makeItem('a', 'a.pdf', 1), makeItem('b', 'b.pdf', 2)]);
    fireEvent.click(screen.getByTestId('trash-empty-button'));

    const dialog = await screen.findByTestId('trash-confirm-dialog');
    expect(within(dialog).getByText(/empty the recycle bin/i)).toBeInTheDocument();
    expect(dialog).toHaveTextContent('2 item');

    fireEvent.click(screen.getByTestId('trash-confirm-ok'));
    await waitFor(() => expect(props.onEmptyTrash).toHaveBeenCalled());
  });
});

describe('Recycle Bin — list view', () => {
  it('switches to list view and still shows days left', () => {
    renderTrash([makeItem('a', 'report.pdf', 4)]);
    fireEvent.click(screen.getByTestId('trash-view-toggle'));
    expect(screen.getByTestId('trash-row-a')).toBeInTheDocument();
    expect(screen.getByTestId('trash-row-a')).toHaveTextContent('26d left');
  });

  it('restores from a list row', async () => {
    const props = renderTrash([makeItem('a', 'report.pdf', 4)]);
    fireEvent.click(screen.getByTestId('trash-view-toggle'));
    fireEvent.click(screen.getByRole('button', { name: /restore report.pdf/i }));
    await waitFor(() => expect(props.onRestoreFile).toHaveBeenCalledWith('a'));
  });

  it('asks before deleting a single row forever', async () => {
    const props = renderTrash([makeItem('a', 'report.pdf', 4)]);
    fireEvent.click(screen.getByTestId('trash-view-toggle'));
    fireEvent.click(screen.getByRole('button', { name: /delete report.pdf forever/i }));
    await screen.findByTestId('trash-confirm-dialog');
    fireEvent.click(screen.getByTestId('trash-confirm-ok'));
    await waitFor(() => expect(props.onPurgeSelected).toHaveBeenCalledWith(['a']));
  });
});

describe('Recycle Bin — safety', () => {
  it('never permanently deletes without a confirmation step', async () => {
    const props = renderTrash([makeItem('a', 'a.pdf', 1)]);
    fireEvent.click(screen.getByTestId('trash-select-a'));
    fireEvent.click(screen.getByTestId('trash-delete-forever'));
    // Dialog is open but nothing has happened yet.
    expect(props.onPurgeSelected).not.toHaveBeenCalled();
    expect(props.onDeleteForever).not.toHaveBeenCalled();
  });

  it('drops selection for items that are no longer in the bin', () => {
    const { rerender } = render(<TrashView {...base} trashedFiles={[makeItem('a', 'a.pdf', 1)]} />);
    fireEvent.click(screen.getByTestId('trash-select-a'));
    expect(screen.getByTestId('trash-selected-count')).toHaveTextContent('1 selected');

    rerender(<TrashView {...base} trashedFiles={[]} />);
    expect(screen.getByTestId('trash-empty-state')).toBeInTheDocument();
  });
});
