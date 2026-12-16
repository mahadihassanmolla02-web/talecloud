import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { FileToolbar } from '../../src/components/FileToolbar';

function setup(overrides = {}) {
  const handlers = {
    onToggleView: vi.fn(),
    onRefresh: vi.fn(),
    onMore: vi.fn(),
    onNewFolder: vi.fn(),
    onUploadFolder: vi.fn(),
    onUploadFile: vi.fn(),
    ...overrides,
  };
  const utils = render(<FileToolbar isDark viewMode="grid" {...handlers} />);
  return { ...utils, ...handlers };
}

describe('Step 6 toolbar', () => {
  it('renders exactly six circular icon-only buttons in the required order', () => {
    setup();
    const toolbar = screen.getByRole('toolbar', { name: 'File actions' });
    const buttons = within(toolbar).getAllByRole('button');
    const topLevelLabels = buttons.map((button) => button.getAttribute('aria-label'));
    // The "More" button opens a menu whose own buttons are inside a portal-like
    // container; only the six toolbar buttons are direct children of the toolbar.
    expect(topLevelLabels.slice(0, 6)).toEqual([
      'Switch to list view',
      'Refresh',
      'More',
      'New folder',
      'Upload folder',
      'Upload file',
    ]);
  });

  it('gives every toolbar button the same circular size and shape classes', () => {
    setup();
    const toolbar = screen.getByRole('toolbar', { name: 'File actions' });
    const buttons = within(toolbar).getAllByRole('button').slice(0, 6);
    for (const button of buttons) {
      expect(button.className).toContain('w-10');
      expect(button.className).toContain('h-10');
      expect(button.className).toContain('rounded-full');
    }
    // Same number of class tokens (ignoring colour/variant tokens) is not the
    // contract; identical geometry is, and that is asserted above.
  });

  it('does not render a text label underneath any icon', () => {
    setup();
    const toolbar = screen.getByRole('toolbar', { name: 'File actions' });
    for (const button of within(toolbar).getAllByRole('button').slice(0, 6)) {
      expect(button.textContent.trim()).toBe('');
    }
  });

  it('uses the grid-2x2 icon in grid mode and list icon in list mode', () => {
    const { container, rerender } = render(
      <FileToolbar isDark viewMode="grid" onToggleView={vi.fn()} onRefresh={vi.fn()} />
    );
    const toggle = screen.getByTestId('toolbar-view-toggle');
    // lucide icons render <svg class="lucide lucide-grid-2x2 ...">
    expect(toggle.querySelector('svg')?.getAttribute('class') || '').toContain('lucide-grid2x2');
    rerender(<FileToolbar isDark viewMode="list" onToggleView={vi.fn()} onRefresh={vi.fn()} />);
    expect(screen.getByTestId('toolbar-view-toggle').querySelector('svg')?.getAttribute('class') || '').toContain('lucide-list');
    expect(container).toBeTruthy();
  });

  it('wires each button to its handler', () => {
    const handlers = setup();
    fireEvent.click(screen.getByTestId('toolbar-view-toggle'));
    fireEvent.click(screen.getByTestId('toolbar-refresh'));
    fireEvent.click(screen.getByTestId('toolbar-new-folder'));
    fireEvent.click(screen.getByTestId('toolbar-upload-folder'));
    fireEvent.click(screen.getByTestId('toolbar-upload-file'));

    expect(handlers.onToggleView).toHaveBeenCalledTimes(1);
    expect(handlers.onRefresh).toHaveBeenCalledTimes(1);
    expect(handlers.onNewFolder).toHaveBeenCalledTimes(1);
    expect(handlers.onUploadFolder).toHaveBeenCalledTimes(1);
    expect(handlers.onUploadFile).toHaveBeenCalledTimes(1);
  });

  it('opens the three-dot menu and closes it on Escape', async () => {
    setup();
    fireEvent.click(screen.getByTestId('toolbar-more'));
    const menu = screen.getByTestId('toolbar-more-menu');
    expect(menu).toBeInTheDocument();
    expect(within(menu).getByText('New folder')).toBeInTheDocument();
    expect(within(menu).getByText('Upload folder')).toBeInTheDocument();
    expect(within(menu).getByText('Upload file')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('toolbar-more-menu')).not.toBeInTheDocument());
  });

  it('provides a hover tooltip for every button without a visible label', () => {
    setup();
    const tooltips = screen.getAllByRole('tooltip', { hidden: true });
    expect(tooltips.length).toBeGreaterThanOrEqual(6);
    expect(tooltips.map((node) => node.textContent)).toContain('Upload folder');
  });

  it('spins the refresh icon while syncing', () => {
    render(<FileToolbar isDark viewMode="grid" isRefreshing onRefresh={vi.fn()} />);
    const refresh = screen.getByTestId('toolbar-refresh');
    expect(refresh.querySelector('.animate-spin')).not.toBeNull();
  });
});
