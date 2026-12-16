import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { GalleryView } from '../../src/components/views/GalleryView';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

const FOLDERS = [
  { id: 'f-trips', name: 'Trips', color: '#3b82f6', parentId: null },
  { id: 'f-work', name: 'Work', color: '#10b981', parentId: null },
];

const makeFile = (id, name, category, createdAt, extra = {}) => ({
  id,
  name,
  category,
  size: 2048,
  mime: category === 'images' ? 'image/jpeg' : 'video/mp4',
  folderId: null,
  createdAt,
  ...extra,
});

const FILES = [
  makeFile('i1', 'beach.jpg', 'images', now - 1000),
  makeFile('i2', 'sunset.jpg', 'images', now - 2 * DAY, { folderId: 'f-trips' }),
  makeFile('i3', 'report-photo.png', 'images', now - 200 * DAY, { folderId: 'f-work' }),
  makeFile('v1', 'clip.mp4', 'videos', now - 3000, { duration: 95 }),
  makeFile('v2', 'demo.mp4', 'videos', now - 40 * DAY, { duration: 3725 }),
  { id: 'd1', name: 'notes.pdf', category: 'documents', size: 100, mime: 'application/pdf', folderId: null, createdAt: now },
];

function renderGallery(props = {}) {
  const merged = { files: FILES, folders: FOLDERS, isDark: true, onUploadClick: vi.fn(), onNavigate: vi.fn(), ...props };
  render(<GalleryView {...merged} />);
  return merged;
}

describe('Gallery — tabs', () => {
  it('shows photos by default and hides videos from the grid', () => {
    renderGallery();
    expect(screen.getByTestId('gallery-view')).toBeInTheDocument();
    expect(screen.getByText('beach.jpg')).toBeInTheDocument();
    expect(screen.queryByText('clip.mp4')).not.toBeInTheDocument();
  });

  it('switches to the video tab and shows only videos', async () => {
    renderGallery();
    fireEvent.click(screen.getByTestId('gallery-tab-videos'));
    await waitFor(() => expect(screen.getByText('clip.mp4')).toBeInTheDocument());
    expect(screen.queryByText('beach.jpg')).not.toBeInTheDocument();
  });

  it('never shows non-media files in either tab', async () => {
    renderGallery();
    expect(screen.queryByText('notes.pdf')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('gallery-tab-videos'));
    await waitFor(() => expect(screen.queryByText('notes.pdf')).not.toBeInTheDocument());
  });

  it('shows duration badges for videos', async () => {
    renderGallery();
    fireEvent.click(screen.getByTestId('gallery-tab-videos'));
    await waitFor(() => expect(screen.getByText('1:35')).toBeInTheDocument());
    expect(screen.getByText('1:02:05')).toBeInTheDocument();
  });
});

describe('Gallery — thumbnails and lazy loading', () => {
  it('uses the thumbnail endpoint for photos, not the original', () => {
    renderGallery();
    const img = document.querySelector('img[alt="beach.jpg"]');
    expect(img).toBeTruthy();
    expect(img.getAttribute('src')).toBe('/api/cloud/files/i1/thumbnail');
  });

  it('marks grid images loading="lazy"', () => {
    renderGallery();
    const img = document.querySelector('img[alt="beach.jpg"]');
    expect(img.getAttribute('loading')).toBe('lazy');
  });

  it('falls back to a placeholder when a thumbnail fails', async () => {
    renderGallery();
    const img = document.querySelector('img[alt="beach.jpg"]');
    expect(img).not.toBeNull();
    fireEvent.error(img);
    // The broken <img> is swapped for an icon placeholder + the filename.
    await waitFor(() => expect(document.querySelector('img[alt="beach.jpg"]')).toBeNull());
    // The name also appears in the hover caption, hence getAllByText.
    expect(screen.getAllByText('beach.jpg').length).toBeGreaterThanOrEqual(1);
  });
});

describe('Gallery — date grouping and month browser', () => {
  it('groups items by day with readable headings', () => {
    renderGallery();
    const headings = screen.getAllByRole('heading', { level: 2 });
    expect(headings.length).toBeGreaterThanOrEqual(2);
  });

  it('lists months in the month menu', () => {
    renderGallery();
    fireEvent.click(screen.getByTestId('gallery-month-button'));
    expect(screen.getByTestId('gallery-month-all')).toBeInTheDocument();
    // December 2026 and April 2026 should both appear
    const menu = screen.getByTestId('gallery-month-button').parentElement;
    expect(within(menu).getByText(/December 2026/)).toBeInTheDocument();
  });

  it('filters to a single month', async () => {
    renderGallery();
    fireEvent.click(screen.getByTestId('gallery-month-button'));
    const thisMonth = screen.getByTestId('gallery-month-all').parentElement.querySelectorAll('[data-testid^="gallery-month-2"]')[0];
    fireEvent.click(screen.getByTestId('gallery-month-' + thisMonth.getAttribute('data-testid').replace('gallery-month-', '')));
    await waitFor(() => expect(screen.queryByText('report-photo.png')).not.toBeInTheDocument());
  });
});

describe('Gallery — folder-wise browsing', () => {
  it('lists folders that contain media', () => {
    renderGallery();
    fireEvent.click(screen.getByTestId('gallery-folder-button'));
    expect(screen.getByTestId('gallery-folder-all')).toBeInTheDocument();
    expect(screen.getByTestId('gallery-folder-f-trips')).toBeInTheDocument();
    expect(screen.getByTestId('gallery-folder-f-work')).toBeInTheDocument();
  });

  it('filters to one folder', async () => {
    renderGallery();
    fireEvent.click(screen.getByTestId('gallery-folder-button'));
    fireEvent.click(screen.getByTestId('gallery-folder-f-trips'));
    await waitFor(() => expect(screen.getByText('sunset.jpg')).toBeInTheDocument());
    expect(screen.queryByText('beach.jpg')).not.toBeInTheDocument();
  });

  it('filters to the cloud root', async () => {
    renderGallery();
    fireEvent.click(screen.getByTestId('gallery-folder-button'));
    fireEvent.click(screen.getByTestId('gallery-folder-root'));
    await waitFor(() => expect(screen.getByText('beach.jpg')).toBeInTheDocument());
    expect(screen.queryByText('sunset.jpg')).not.toBeInTheDocument();
  });
});

describe('Gallery — search', () => {
  it('filters photos by name', async () => {
    renderGallery();
    fireEvent.change(screen.getByTestId('gallery-search'), { target: { value: 'sunset' } });
    await waitFor(() => expect(screen.queryByText('beach.jpg')).not.toBeInTheDocument());
    expect(screen.getByText('sunset.jpg')).toBeInTheDocument();
  });

  it('shows an empty state with a clear button', async () => {
    renderGallery();
    fireEvent.change(screen.getByTestId('gallery-search'), { target: { value: 'zzzz-no-match' } });
    await waitFor(() => expect(screen.getByTestId('gallery-empty')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('gallery-clear-filters'));
    await waitFor(() => expect(screen.getByText('beach.jpg')).toBeInTheDocument());
  });
});

describe('Gallery — fullscreen viewer', () => {
  it('opens on tile click and shows the original, not the thumbnail', async () => {
    renderGallery();
    fireEvent.click(screen.getByTestId('gallery-tile-i1'));
    await waitFor(() => expect(screen.getByTestId('gallery-viewer')).toBeInTheDocument());
    const img = screen.getByTestId('gallery-image');
    expect(img.getAttribute('src')).toBe('/api/cloud/files/i1/media');
  });

  it('zooms in, out and resets', async () => {
    renderGallery();
    fireEvent.click(screen.getByTestId('gallery-tile-i1'));
    await waitFor(() => expect(screen.getByTestId('gallery-viewer')).toBeInTheDocument());

    expect(screen.getByTestId('gallery-zoom')).toHaveTextContent('100%');
    fireEvent.click(screen.getByRole('button', { name: /zoom in/i }));
    expect(screen.getByTestId('gallery-zoom')).toHaveTextContent('125%');
    fireEvent.click(screen.getByRole('button', { name: /zoom in/i }));
    expect(screen.getByTestId('gallery-zoom')).toHaveTextContent('150%');
    fireEvent.click(screen.getByRole('button', { name: /zoom out/i }));
    expect(screen.getByTestId('gallery-zoom')).toHaveTextContent('125%');
    fireEvent.click(screen.getByRole('button', { name: /reset zoom/i }));
    expect(screen.getByTestId('gallery-zoom')).toHaveTextContent('100%');
  });

  it('navigates with prev/next and arrow keys', async () => {
    renderGallery();
    fireEvent.click(screen.getByTestId('gallery-tile-i1'));
    await waitFor(() => expect(screen.getByTestId('gallery-viewer')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /^next$/i }));
    await waitFor(() => expect(screen.getByTestId('gallery-image').getAttribute('src')).toContain('i2'));

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    await waitFor(() => expect(screen.getByTestId('gallery-image').getAttribute('src')).toContain('i1'));
  });

  it('closes on Escape and on the close button', async () => {
    renderGallery();
    fireEvent.click(screen.getByTestId('gallery-tile-i1'));
    await waitFor(() => expect(screen.getByTestId('gallery-viewer')).toBeInTheDocument());

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('gallery-viewer')).not.toBeInTheDocument());

    fireEvent.click(screen.getByTestId('gallery-tile-i1'));
    await waitFor(() => expect(screen.getByTestId('gallery-viewer')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /close viewer/i }));
    await waitFor(() => expect(screen.queryByTestId('gallery-viewer')).not.toBeInTheDocument());
  });

  it('shows video player controls for videos', async () => {
    renderGallery();
    fireEvent.click(screen.getByTestId('gallery-tab-videos'));
    await waitFor(() => expect(screen.getByTestId('gallery-tile-v1')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('gallery-tile-v1'));
    await waitFor(() => expect(screen.getByTestId('gallery-video')).toBeInTheDocument());
    expect(screen.getByTestId('gallery-video-controls')).toBeInTheDocument();
    expect(screen.getByTestId('gallery-seek')).toBeInTheDocument();
    expect(screen.getByTestId('gallery-play-toggle')).toBeInTheDocument();
  });

  it('does not show zoom controls for videos', async () => {
    renderGallery();
    fireEvent.click(screen.getByTestId('gallery-tab-videos'));
    await waitFor(() => expect(screen.getByTestId('gallery-tile-v1')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('gallery-tile-v1'));
    await waitFor(() => expect(screen.getByTestId('gallery-video')).toBeInTheDocument());
    expect(screen.queryByTestId('gallery-zoom')).not.toBeInTheDocument();
  });
});


describe('Gallery — albums and media information', () => {
  it('shows folder-backed albums and opens an album as a mixed media timeline', async () => {
    renderGallery();
    fireEvent.click(screen.getByTestId('gallery-tab-albums'));
    expect(screen.getByTestId('gallery-albums')).toBeInTheDocument();
    expect(screen.getByTestId('gallery-album-f-trips')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('gallery-album-f-trips'));
    await waitFor(() => expect(screen.getByTestId('gallery-tab-all')).toBeInTheDocument());
    expect(screen.getByText('sunset.jpg')).toBeInTheDocument();
    expect(screen.queryByText('beach.jpg')).not.toBeInTheDocument();
  });

  it('loads technical media information on demand', async () => {
    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ metadata: {
      id: 'i1', name: 'beach.jpg', mime: 'image/jpeg', size: 2048, width: 1600, height: 1200,
      format: 'jpeg', colorSpace: 'srgb', folderName: 'Cloud', metadataAvailable: true,
    } }) });
    try {
      renderGallery();
      fireEvent.click(screen.getByTestId('gallery-tile-i1'));
      await waitFor(() => expect(screen.getByTestId('gallery-viewer')).toBeInTheDocument());
      fireEvent.click(screen.getByTestId('gallery-info-toggle'));
      await waitFor(() => expect(screen.getByTestId('gallery-metadata-panel')).toBeInTheDocument());
      expect(screen.getByText('1600 × 1200')).toBeInTheDocument();
      expect(global.fetch).toHaveBeenCalledWith('/api/cloud/files/i1/metadata', { credentials: 'same-origin' });
    } finally {
      global.fetch = originalFetch;
    }
  });
});
