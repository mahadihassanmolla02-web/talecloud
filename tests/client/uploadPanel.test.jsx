import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { UploadPanel } from '../../src/components/UploadPanel';
import { UPLOAD_STATUS } from '../../src/lib/uploadManager';

const baseStats = {
  activeCount: 1,
  completedCount: 0,
  failedCount: 0,
  pausedCount: 0,
  queuedCount: 0,
  totalBytes: 100,
  uploadedBytes: 40,
  bytesPerSecond: 2 * 1024 * 1024,
  etaSeconds: 30,
  isPaused: false,
};

function renderPanel(overrides = {}) {
  const handlers = {
    onToggleCollapse: vi.fn(),
    onPauseAll: vi.fn(),
    onResumeAll: vi.fn(),
    onRetryTask: vi.fn(),
    onRetryAllFailed: vi.fn(),
    onCancelTask: vi.fn(),
    onClearCompleted: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  return {
    ...render(
      <UploadPanel
        isDark
        collapsed={false}
        tasks={overrides.tasks || []}
        stats={{ ...baseStats, ...(overrides.stats || {}) }}
        {...handlers}
      />
    ),
    ...handlers,
  };
}

const activeTask = {
  id: 't1',
  name: 'video.mp4',
  size: 100 * 1024 * 1024,
  uploadedBytes: 40 * 1024 * 1024,
  percent: 40,
  status: UPLOAD_STATUS.UPLOADING,
  bytesPerSecond: 2 * 1024 * 1024,
  etaSeconds: 30,
  relativePath: '',
};

describe('Upload panel (Step 2/3 upload controls)', () => {
  it('renders nothing when there are no tasks', () => {
    const { container } = renderPanel();
    expect(container).toBeEmptyDOMElement();
  });

  it('shows progress, speed and ETA for an active upload', () => {
    renderPanel({ tasks: [activeTask] });
    const summary = screen.getByTestId('upload-summary');
    expect(summary.textContent).toMatch(/MB\/s/);
    expect(summary.textContent).toMatch(/ETA/);
    expect(screen.getByText(/40%/)).toBeInTheDocument();
  });

  it('offers Pause all while active and Resume all when paused', () => {
    const { onPauseAll, unmount } = renderPanel({ tasks: [activeTask] });
    fireEvent.click(screen.getByTestId('upload-pause-all'));
    expect(onPauseAll).toHaveBeenCalledTimes(1);
    unmount();

    const paused = { ...activeTask, status: UPLOAD_STATUS.PAUSED };
    const resumeProps = renderPanel({ tasks: [paused], stats: { activeCount: 0, pausedCount: 1 } });
    fireEvent.click(screen.getByTestId('upload-resume-all'));
    expect(resumeProps.onResumeAll).toHaveBeenCalledTimes(1);
  });

  it('retries a single failed task and all failed tasks', () => {
    const failed = { ...activeTask, status: UPLOAD_STATUS.FAILED, error: 'Network error' };
    const props = renderPanel({ tasks: [failed], stats: { activeCount: 0, failedCount: 1 } });
    expect(screen.getByText('Network error')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry video.mp4' }));
    expect(props.onRetryTask).toHaveBeenCalledWith('t1');
    fireEvent.click(screen.getByTestId('upload-retry-all'));
    expect(props.onRetryAllFailed).toHaveBeenCalledTimes(1);
  });

  it('cancels a queued task and clears finished tasks', () => {
    const queued = { ...activeTask, status: UPLOAD_STATUS.QUEUED, percent: 0 };
    const completed = { ...activeTask, id: 't2', name: 'done.txt', status: UPLOAD_STATUS.COMPLETED, percent: 100 };
    const props = renderPanel({
      tasks: [queued, completed],
      stats: { activeCount: 0, queuedCount: 1, completedCount: 1 },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Remove video.mp4' }));
    expect(props.onCancelTask).toHaveBeenCalledWith('t1');
    fireEvent.click(screen.getByText('Clear finished'));
    expect(props.onClearCompleted).toHaveBeenCalledTimes(1);
  });

  it('collapses and closes', () => {
    const props = renderPanel({ tasks: [activeTask] });
    fireEvent.click(screen.getByRole('button', { name: 'Collapse upload panel' }));
    expect(props.onToggleCollapse).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Hide upload panel' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the retry/state hint text, not a fake Telegram byte progress', () => {
    renderPanel({ tasks: [activeTask] });
    expect(document.body.textContent).toMatch(/8 MB chunks with automatic retry/i);
    expect(document.body.textContent).toMatch(/continues from the last saved chunk/i);
  });
});
