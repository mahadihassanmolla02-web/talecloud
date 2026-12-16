import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CalendarDays,
  Check,
  ChevronDown,
  Folder,
  Image as ImageIcon,
  Images,
  Info,
  Loader2,
  Play,
  Search,
  Video,
  X,
} from 'lucide-react';

/**
 * Step 6 — Photo & Video Gallery.
 *
 * Photos and videos each get their own view (tabs), a month browser, a
 * folder-wise filter and search. Grid tiles use backend-generated WebP
 * thumbnails and load lazily; opening a tile shows the original in the
 * fullscreen viewer.
 */

const TABS = [
  { id: 'all', label: 'All media', icon: Images },
  { id: 'photos', label: 'Photos', icon: ImageIcon },
  { id: 'videos', label: 'Videos', icon: Video },
  { id: 'albums', label: 'Albums', icon: Images },
];

/**
 * Videos do not carry their duration in our metadata yet (that needs a DB
 * column we deliberately did not add — see STEP-6-REPORT). Instead we read it
 * from the media element once and remember it for the session, so the grid can
 * show a duration badge without touching the original file.
 */
const durationCache = new Map();

function useVideoDuration(item, enabled) {
  const [duration, setDuration] = useState(
    () => (item?.duration ? Number(item.duration) : durationCache.get(item?.id) || 0)
  );

  useEffect(() => {
    if (!enabled || !item?.id) return undefined;
    if (item.duration) { setDuration(Number(item.duration)); return undefined; }
    if (durationCache.has(item.id)) { setDuration(durationCache.get(item.id)); return undefined; }

    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.src = `/api/cloud/files/${encodeURIComponent(item.id)}/media`;
    const onMeta = () => {
      const value = Number(probe.duration);
      if (Number.isFinite(value) && value > 0) {
        durationCache.set(item.id, value);
        setDuration(value);
      }
      probe.removeAttribute('src');
      probe.load();
    };
    probe.addEventListener('loadedmetadata', onMeta, { once: true });
    return () => probe.removeEventListener('loadedmetadata', onMeta);
  }, [item?.id, item?.duration, enabled]);

  return duration;
}

function formatBytes(value) {
  const bytes = Math.max(0, Number(value) || 0);
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / (1024 ** index)).toFixed(index ? 1 : 0)} ${units[index]}`;
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (!total) return '';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function formatDate(ts) {
  const d = new Date(Number(ts) || Date.now());
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** One grid tile. Uses an <img loading="lazy"> so off-screen photos never download. */
function GalleryTile({ item, isDark, onOpen }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [videoPoster, setVideoPoster] = useState('');
  const isVideo = item.category === 'videos';
  const src = isVideo
    ? item.viewerUrl || item.previewUrl
    : item.thumbnailUrl || item.viewerUrl || item.previewUrl;
  const probedDuration = useVideoDuration(item, isVideo);
  const duration = item.duration ? Number(item.duration) : probedDuration;

  const captureVideoFrame = (video) => {
    if (!video || !video.videoWidth || !video.videoHeight) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(video.videoWidth, 480);
      canvas.height = Math.max(1, Math.round(canvas.width * video.videoHeight / video.videoWidth));
      const context = canvas.getContext('2d');
      if (!context) return;
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      setVideoPoster(canvas.toDataURL('image/jpeg', 0.72));
      setLoaded(true);
    } catch {
      // Some browser/codec combinations cannot expose a decoded frame.
      // Keep the video icon fallback instead of breaking the gallery tile.
      setFailed(true);
    }
  };

  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      data-testid={`gallery-tile-${item.id}`}
      title={`${item.name} · ${formatDate(item.createdAt)}`}
      className={`group relative aspect-square rounded-2xl overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
        isDark ? 'bg-[#151b2b]' : 'bg-black/[0.05]'
      }`}
    >
      {!loaded && !failed && (
        <div className={`absolute inset-0 animate-pulse ${isDark ? 'bg-[#1b2338]' : 'bg-black/[0.07]'}`} />
      )}

      {isVideo ? (
        <>
          {videoPoster ? (
            <img src={videoPoster} alt={item.name} className="absolute inset-0 w-full h-full object-cover" />
          ) : (
            <div className={`absolute inset-0 flex flex-col items-center justify-center gap-1.5 ${isDark ? 'text-[#5d6a85]' : 'text-[#9aa1ad]'}`}>
              <Video className="w-6 h-6" />
              <span className="text-[10px] px-2 truncate max-w-full">{item.name}</span>
            </div>
          )}
          {/* Decode only a frame for the tile; playback stays in the full viewer. */}
          {!videoPoster && !failed && src ? (
            <video
              src={src}
              muted
              playsInline
              preload="metadata"
              aria-hidden="true"
              tabIndex={-1}
              onLoadedMetadata={(event) => {
                const video = event.currentTarget;
                if (Number.isFinite(video.duration) && video.duration > 0) {
                  try { video.currentTime = Math.min(0.1, video.duration / 2); } catch { /* browser may reject seek */ }
                }
              }}
              onLoadedData={(event) => captureVideoFrame(event.currentTarget)}
              onSeeked={(event) => captureVideoFrame(event.currentTarget)}
              onError={() => setFailed(true)}
              className="absolute w-px h-px opacity-0 pointer-events-none"
            />
          ) : null}
        </>
      ) : failed ? (
        <div className={`absolute inset-0 flex flex-col items-center justify-center gap-1.5 ${isDark ? 'text-[#5d6a85]' : 'text-[#9aa1ad]'}`}>
          <ImageIcon className="w-6 h-6" />
          <span className="text-[10px] px-2 truncate max-w-full">{item.name}</span>
        </div>
      ) : (
        <img
          src={src}
          alt={item.name}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={`w-full h-full object-cover transition-all duration-300 group-hover:scale-[1.04] ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
      )}

      {isVideo && (
        <>
          <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <span className="w-11 h-11 rounded-full bg-black/55 backdrop-blur-sm text-white flex items-center justify-center group-hover:bg-black/70 transition-colors">
              <Play className="w-4 h-4 fill-white ml-0.5" />
            </span>
          </span>
          {duration ? (
            <span data-testid={`gallery-duration-${item.id}`} className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-medium tabular-nums">
              {formatDuration(duration)}
            </span>
          ) : null}
        </>
      )}

      <span className="absolute inset-x-0 bottom-0 px-2.5 py-2 bg-gradient-to-t from-black/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
        <span className="block text-[10.5px] text-white/95 truncate text-left">{item.name}</span>
      </span>
    </button>
  );
}

/** Fullscreen viewer with zoom, prev/next and keyboard control. */
function GalleryViewer({ items, index, isDark, onClose, onIndexChange }) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [showInfo, setShowInfo] = useState(false);
  const [metadata, setMetadata] = useState(null);
  const [metadataLoading, setMetadataLoading] = useState(false);
  const [metadataError, setMetadataError] = useState('');
  const videoRef = useRef(null);

  const raw = items[index] || null;
  // `viewerUrl` is the untouched original; fall back to previewUrl for callers
  // that hand us undecorated files.
  const item = raw ? { ...raw, viewerUrl: raw.viewerUrl || raw.previewUrl } : null;
  const isVideo = item?.category === 'videos';
  const hasPrev = index > 0;
  const hasNext = index < items.length - 1;

  const goPrev = useCallback(() => {
    if (hasPrev) onIndexChange(index - 1);
  }, [hasPrev, index, onIndexChange]);

  const goNext = useCallback(() => {
    if (hasNext) onIndexChange(index + 1);
  }, [hasNext, index, onIndexChange]);

  // Reset per-item state whenever the viewer moves.
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setShowInfo(false);
    setMetadata(null);
    setMetadataError('');
  }, [item?.id]);

  useEffect(() => {
    if (!item) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); goPrev(); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); goNext(); }
      else if (event.key === '+' || event.key === '=') { event.preventDefault(); setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2))); }
      else if (event.key === '-') { event.preventDefault(); setZoom((z) => Math.max(1, +(z - 0.25).toFixed(2))); }
      else if (event.key === '0') { event.preventDefault(); setZoom(1); setPan({ x: 0, y: 0 }); }
      else if (event.key === ' ' && isVideo && videoRef.current) {
        event.preventDefault();
        if (videoRef.current.paused) videoRef.current.play(); else videoRef.current.pause();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, goPrev, goNext, onClose, isVideo]);

  // Wheel zoom for photos.
  const onWheel = (event) => {
    if (isVideo) return;
    event.preventDefault();
    const delta = event.deltaY > 0 ? -0.15 : 0.15;
    setZoom((z) => Math.max(1, Math.min(4, +(z + delta).toFixed(2))));
  };

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) el.play(); else el.pause();
  };

  const seek = (event) => {
    const el = videoRef.current;
    if (!el) return;
    const pct = Number(event.target.value) / 100;
    el.currentTime = pct * (el.duration || 0);
  };

  const toggleInfo = async () => {
    if (showInfo) { setShowInfo(false); return; }
    setShowInfo(true);
    if (metadata || metadataLoading) return;
    setMetadataLoading(true);
    setMetadataError('');
    try {
      const response = await fetch(`/api/cloud/files/${encodeURIComponent(item.id)}/metadata`, { credentials: 'same-origin' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Could not load media details.');
      setMetadata(payload.metadata || null);
    } catch (error) {
      setMetadataError(error?.message || 'Could not load media details.');
    } finally {
      setMetadataLoading(false);
    }
  };

  if (!item) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/94 backdrop-blur-sm flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="Media viewer"
      data-testid="gallery-viewer"
    >
      {/* Top bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 text-white shrink-0">
        <div className="min-w-0">
          <div className="text-[13px] font-semibold truncate">{item.name}</div>
          <div className="text-[11px] text-white/55">
            {index + 1} / {items.length} · {formatDate(item.createdAt)} · {item.folderName}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {!isVideo && (
            <>
              <button type="button" onClick={() => setZoom((z) => Math.max(1, +(z - 0.25).toFixed(2)))} aria-label="Zoom out"
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-lg cursor-pointer">−</button>
              <span data-testid="gallery-zoom" className="text-[11px] tabular-nums w-12 text-center text-white/75">
                {Math.round(zoom * 100)}%
              </span>
              <button type="button" onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))} aria-label="Zoom in"
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-lg cursor-pointer">+</button>
              <button type="button" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} aria-label="Reset zoom"
                className="h-9 px-3 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-medium cursor-pointer">Reset</button>
            </>
          )}
          <button type="button" onClick={toggleInfo} aria-label="Media information" data-testid="gallery-info-toggle"
            className={`h-9 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${showInfo ? 'bg-blue-500 text-white' : 'bg-white/10 hover:bg-white/20'}`}>
            <Info className="w-3.5 h-3.5" /> Info
          </button>
          <a href={item.downloadUrl} download={item.name}
            className="h-9 px-3 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-semibold inline-flex items-center cursor-pointer">
            Download
          </a>
          <button type="button" onClick={onClose} aria-label="Close viewer"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer">
            <X className="w-4.5 h-4.5" />
          </button>
        </div>
      </div>

      {/* Stage */}
      <div className="flex-1 relative flex items-center justify-center overflow-hidden" onWheel={onWheel}>
        {isVideo ? (
          <video
            ref={videoRef}
            src={item.viewerUrl}
            data-testid="gallery-video"
            playsInline
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => setCurrentTime(e.target.currentTime)}
            onLoadedMetadata={(e) => setDuration(e.target.duration || 0)}
            className="max-w-full max-h-full"
            onClick={togglePlay}
          />
        ) : (
          <img
            src={item.viewerUrl}
            alt={item.name}
            data-testid="gallery-image"
            draggable={false}
            onDoubleClick={() => (zoom > 1 ? (setZoom(1), setPan({ x: 0, y: 0 })) : setZoom(2))}
            style={{
              transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)`,
              transition: 'transform 120ms ease-out',
              cursor: zoom > 1 ? 'grab' : 'zoom-in',
            }}
            className="max-w-full max-h-full object-contain select-none"
          />
        )}

        {/* Prev / next */}
        <button type="button" onClick={goPrev} disabled={!hasPrev} aria-label="Previous"
          className="absolute left-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center disabled:opacity-15 disabled:cursor-not-allowed cursor-pointer">
          <ChevronDown className="w-5 h-5 rotate-90" />
        </button>
        <button type="button" onClick={goNext} disabled={!hasNext} aria-label="Next"
          className="absolute right-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center disabled:opacity-15 disabled:cursor-not-allowed cursor-pointer">
          <ChevronDown className="w-5 h-5 -rotate-90" />
        </button>
      </div>

      {showInfo && (
        <aside className="absolute right-3 top-16 z-[75] w-[min(320px,calc(100vw-24px))] max-h-[65vh] overflow-y-auto rounded-2xl border border-white/10 bg-[#111827]/95 p-4 text-white shadow-2xl backdrop-blur-xl" data-testid="gallery-metadata-panel">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h3 className="text-[13px] font-semibold">Media information</h3>
            <button type="button" onClick={() => setShowInfo(false)} aria-label="Close media information" className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center"><X className="w-3.5 h-3.5" /></button>
          </div>
          {metadataLoading ? <div className="py-5 text-center text-[12px] text-white/60"><Loader2 className="w-4 h-4 animate-spin inline mr-2" />Loading details…</div> : null}
          {metadataError ? <p role="alert" className="text-[11px] text-rose-300">{metadataError}</p> : null}
          {metadata && <dl className="grid grid-cols-[100px_1fr] gap-x-3 gap-y-2 text-[11px]">
            {[
              ['File name', metadata.name], ['Type', metadata.mime], ['Size', formatBytes(metadata.size)],
              ['Dimensions', metadata.width && metadata.height ? `${metadata.width} × ${metadata.height}` : null],
              ['Format', metadata.format], ['Color space', metadata.colorSpace], ['Orientation', metadata.orientation],
              ['Duration', metadata.duration ? formatDuration(metadata.duration) : null], ['Album', metadata.folderName],
              ['Added', metadata.createdAt ? formatDate(metadata.createdAt) : null],
            ].filter(([, value]) => value !== null && value !== undefined && value !== '').map(([label, value]) => <React.Fragment key={label}><dt className="text-white/45">{label}</dt><dd className="min-w-0 break-words text-white/90">{value}</dd></React.Fragment>)}
          </dl>}
          {metadata && !metadata.metadataAvailable && item.category === 'images' && <p className="mt-3 text-[10px] text-white/45">Technical image metadata is unavailable on this server. Basic file details are shown.</p>}
          <p className="mt-3 text-[10px] text-white/35">Location data is intentionally hidden for privacy.</p>
        </aside>
      )}

      {/* Video controls */}
      {isVideo && (
        <div className="px-5 pb-4 pt-2 shrink-0" data-testid="gallery-video-controls">
          <div className="flex items-center gap-3">
            <button type="button" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}
              data-testid="gallery-play-toggle"
              className="w-10 h-10 rounded-full bg-white text-black flex items-center justify-center cursor-pointer shrink-0">
              {playing ? <span className="flex gap-[3px]"><span className="w-[3px] h-3.5 bg-black rounded-sm" /><span className="w-[3px] h-3.5 bg-black rounded-sm" /></span>
                      : <Play className="w-4 h-4 fill-black ml-0.5" />}
            </button>
            <span className="text-[11px] tabular-nums text-white/70 w-11 text-right">{formatDuration(currentTime) || '0:00'}</span>
            <input
              type="range" min="0" max="100" step="0.1"
              value={duration ? (currentTime / duration) * 100 : 0}
              onChange={seek}
              aria-label="Seek"
              data-testid="gallery-seek"
              className="flex-1 h-1 accent-white cursor-pointer"
            />
            <span className="text-[11px] tabular-nums text-white/70 w-11">{formatDuration(duration) || '0:00'}</span>
          </div>
        </div>
      )}

      {/* Filmstrip */}
      {items.length > 1 && (
        <div className="px-4 pb-3 shrink-0 overflow-x-auto">
          <div className="flex gap-1.5">
            {items.map((entry, i) => (
              <button key={entry.id} type="button" onClick={() => onIndexChange(i)}
                aria-label={`Go to ${entry.name}`}
                className={`w-12 h-12 rounded-lg overflow-hidden shrink-0 border-2 cursor-pointer transition-opacity ${
                  i === index ? 'border-white opacity-100' : 'border-transparent opacity-45 hover:opacity-80'
                }`}>
                {entry.category === 'videos' ? (
                  <video
                    src={entry.previewUrl}
                    muted
                    playsInline
                    preload="metadata"
                    aria-hidden="true"
                    onLoadedMetadata={(event) => {
                      const video = event.currentTarget;
                      if (Number.isFinite(video.duration) && video.duration > 0) {
                        try { video.currentTime = Math.min(0.1, video.duration / 2); } catch { /* metadata seek may be deferred */ }
                      }
                    }}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <img src={entry.thumbnailUrl || entry.previewUrl} alt="" loading="lazy"
                    className="w-full h-full object-cover" />
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function GalleryView({ files = [], folders = [], isDark, onUploadClick, onPreviewFile, onNavigate }) {
  const [tab, setTab] = useState('photos');
  const [search, setSearch] = useState('');
  const [activeMonth, setActiveMonth] = useState('all');
  const [activeFolder, setActiveFolder] = useState('all');
  const [monthMenuOpen, setMonthMenuOpen] = useState(false);
  const [folderMenuOpen, setFolderMenuOpen] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(null);

  const media = useMemo(
    () => (files || []).filter((f) => f.category === 'images' || f.category === 'videos'),
    [files]
  );

  const photos = useMemo(() => media.filter((f) => f.category === 'images'), [media]);
  const videos = useMemo(() => media.filter((f) => f.category === 'videos'), [media]);

  const folderNameById = useMemo(() => new Map((folders || []).map((f) => [f.id, f.name])), [folders]);

  const decorate = (f) => ({
    ...f,
    folderName: f.folderId ? folderNameById.get(f.folderId) || 'Folder' : 'Cloud',
    // The grid wants thumbnails; the viewer wants the untouched original.
    thumbnailUrl: f.category === 'images' ? `/api/cloud/files/${encodeURIComponent(f.id)}/thumbnail` : null,
    viewerUrl: `/api/cloud/files/${encodeURIComponent(f.id)}/media`,
    downloadUrl: `/api/cloud/files/${encodeURIComponent(f.id)}/download`,
  });

  const scoped = useMemo(() => {
    const base = tab === 'photos' ? photos : tab === 'videos' ? videos : media;
    let list = base.map(decorate);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((f) => f.name.toLowerCase().includes(q));
    }
    if (activeFolder !== 'all') {
      list = list.filter((f) => (activeFolder === 'root' ? !f.folderId : f.folderId === activeFolder));
    }
    if (activeMonth !== 'all') {
      list = list.filter((f) => {
        const d = new Date(Number(f.createdAt) || 0);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` === activeMonth;
      });
    }
    return list.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  }, [tab, photos, videos, media, search, activeFolder, activeMonth, folderNameById]);

  // Month buckets for the browser + date grouping inside the grid.
  const monthOptions = useMemo(() => {
    const base = tab === 'photos' ? photos : tab === 'videos' ? videos : media;
    const map = new Map();
    base.forEach((f) => {
      const d = new Date(Number(f.createdAt) || 0);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          label: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
          count: 0,
        });
      }
      map.get(key).count += 1;
    });
    return Array.from(map.values()).sort((a, b) => b.key.localeCompare(a.key));
  }, [tab, photos, videos, media]);

  const folderOptions = useMemo(() => {
    const base = tab === 'photos' ? photos : tab === 'videos' ? videos : media;
    const map = new Map();
    let rootCount = 0;
    base.forEach((f) => {
      if (!f.folderId) { rootCount += 1; return; }
      if (!map.has(f.folderId)) map.set(f.folderId, { id: f.folderId, name: folderNameById.get(f.folderId) || 'Folder', count: 0 });
      map.get(f.folderId).count += 1;
    });
    const list = Array.from(map.values()).sort((a, b) => b.count - a.count);
    return { list, rootCount };
  }, [tab, photos, videos, media, folderNameById]);

  const albums = useMemo(() => {
    const byFolder = new Map();
    media.forEach((file) => {
      const key = file.folderId || 'root';
      if (!byFolder.has(key)) byFolder.set(key, []);
      byFolder.get(key).push(file);
    });
    return Array.from(byFolder.entries()).map(([id, entries]) => ({
      id,
      name: id === 'root' ? 'Unsorted' : folderNameById.get(id) || 'Album',
      items: entries,
      cover: entries.slice().sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))[0],
    })).sort((a, b) => Number(b.items[0]?.createdAt || 0) - Number(a.items[0]?.createdAt || 0));
  }, [media, folderNameById]);

  // Group the visible items by day for the date-grouped layout.
  const grouped = useMemo(() => {
    const map = new Map();
    scoped.forEach((f) => {
      const d = new Date(Number(f.createdAt) || Date.now());
      const key = d.toDateString();
      if (!map.has(key)) {
        map.set(key, {
          key,
          label: d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }),
          items: [],
        });
      }
      map.get(key).items.push(f);
    });
    return Array.from(map.values());
  }, [scoped]);

  const openViewer = (item) => {
    const idx = scoped.findIndex((f) => f.id === item.id);
    setViewerIndex(idx >= 0 ? idx : 0);
  };

  const counts = { all: media.length, photos: photos.length, videos: videos.length, albums: albums.length };
  const activeMonthLabel = activeMonth === 'all'
    ? 'All months'
    : monthOptions.find((m) => m.key === activeMonth)?.label || 'All months';
  const activeFolderLabel = activeFolder === 'all'
    ? 'All folders'
    : activeFolder === 'root'
      ? 'Cloud root'
      : folderOptions.list.find((f) => f.id === activeFolder)?.name || 'All folders';

  const empty = scoped.length === 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8"
      data-testid="gallery-view"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-7">
        <div>
          <h1 className="text-[32px] font-bold tracking-[-0.03em] leading-tight">Gallery</h1>
          <p className={`text-[12.5px] mt-1 ${isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]'}`}>
            {counts.photos} {counts.photos === 1 ? 'photo' : 'photos'} · {counts.videos}{' '}
            {counts.videos === 1 ? 'video' : 'videos'}
            {tab === 'photos' ? ' · photos only' : tab === 'videos' ? ' · videos only' : tab === 'albums' ? ' · folder albums' : ' · all media'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={() => onNavigate?.('people')}
            className={`h-9 px-3.5 rounded-full text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              isDark ? 'bg-[#1a1a1d] hover:bg-[#232328] border border-white/[0.06]' : 'bg-white hover:bg-[#f2f3f5] border border-black/[0.06]'
            }`}>
            <Images className="w-3.5 h-3.5" /> People
          </button>
          <button type="button" onClick={onUploadClick}
            className={`h-9 px-4 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              isDark ? 'bg-white text-[#111113] hover:bg-white/90' : 'bg-[#141416] text-white hover:bg-[#27272b]'
            }`}>
            Upload
          </button>
        </div>
      </div>

      {/* All media / Photos / Videos / Albums tabs */}
      <div className="flex items-center gap-2 mb-5" data-testid="gallery-tabs">
        {TABS.map((entry) => {
          const active = tab === entry.id;
          const Icon = entry.icon;
          return (
            <button key={entry.id} type="button" onClick={() => { setTab(entry.id); setActiveMonth('all'); }}
              data-testid={`gallery-tab-${entry.id}`}
              className={`h-9 px-4 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                active
                  ? isDark ? 'bg-blue-500 text-white' : 'bg-[#2563eb] text-white'
                  : isDark ? 'bg-[#0f1728] border border-white/[0.07] text-[#93a4c3] hover:bg-[#152340]'
                           : 'bg-white border border-black/[0.06] text-[#5e636e] hover:bg-[#f2f3f5]'
              }`}>
              <Icon className="w-3.5 h-3.5" />
              {entry.label}
              <span className={`text-[10.5px] px-1.5 rounded-full ${active ? 'bg-white/20' : isDark ? 'bg-white/[0.07]' : 'bg-black/[0.06]'}`}>
                {counts[entry.id]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search + month + folder */}
      <div className="flex flex-wrap items-center gap-2 mb-6">
        <div className={`relative flex-1 min-w-[180px] max-w-[320px]`}>
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-45" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${tab}…`}
            data-testid="gallery-search"
            className={`w-full h-9 pl-9 pr-8 rounded-full text-[12.5px] outline-none border transition-colors focus:border-blue-400 ${
              isDark ? 'bg-[#0f1728] border-white/[0.07] text-white placeholder:text-[#5d6a85]'
                     : 'bg-white border-black/[0.06] text-[#111113] placeholder:text-[#9aa1ad]'
            }`}
          />
          {search && (
            <button type="button" onClick={() => setSearch('')} aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-50 hover:opacity-100 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Month browser */}
        <div className="relative">
          <button type="button" onClick={() => { setMonthMenuOpen((o) => !o); setFolderMenuOpen(false); }}
            data-testid="gallery-month-button"
            className={`h-9 px-3.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer border ${
              activeMonth === 'all'
                ? isDark ? 'bg-[#0f1728] border-white/[0.07] text-[#d1d1d6]' : 'bg-white border-black/[0.06] text-[#111113]'
                : isDark ? 'bg-blue-500/20 border-blue-400/40 text-blue-300' : 'bg-blue-50 border-blue-200 text-[#1d4ed8]'
            }`}>
            <CalendarDays className="w-3.5 h-3.5 opacity-70" />
            {activeMonthLabel}
            <ChevronDown className="w-3.5 h-3.5 opacity-60" />
          </button>
          {monthMenuOpen && (
            <div className={`absolute left-0 top-11 z-40 w-56 max-h-72 overflow-y-auto rounded-xl py-1 shadow-xl border ${
              isDark ? 'bg-[#0d1524] border-white/[0.08] text-white' : 'bg-white border-black/[0.08] text-[#111113]'
            }`}>
              <button type="button" onClick={() => { setActiveMonth('all'); setMonthMenuOpen(false); }}
                data-testid="gallery-month-all"
                className={`w-full px-3.5 py-2 text-left text-[12px] hover:bg-blue-500/10 cursor-pointer inline-flex items-center justify-between ${
                  activeMonth === 'all' ? 'font-semibold text-blue-400' : ''
                }`}>
                All months
                {activeMonth === 'all' && <Check className="w-3.5 h-3.5" />}
              </button>
              {monthOptions.map((m) => (
                <button key={m.key} type="button" onClick={() => { setActiveMonth(m.key); setMonthMenuOpen(false); }}
                  data-testid={`gallery-month-${m.key}`}
                  className={`w-full px-3.5 py-2 text-left text-[12px] hover:bg-blue-500/10 cursor-pointer inline-flex items-center justify-between ${
                    activeMonth === m.key ? 'font-semibold text-blue-400' : ''
                  }`}>
                  <span>{m.label}</span>
                  <span className="text-[10.5px] opacity-55">{m.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Folder-wise */}
        <div className="relative">
          <button type="button" onClick={() => { setFolderMenuOpen((o) => !o); setMonthMenuOpen(false); }}
            data-testid="gallery-folder-button"
            className={`h-9 px-3.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer border ${
              activeFolder === 'all'
                ? isDark ? 'bg-[#0f1728] border-white/[0.07] text-[#d1d1d6]' : 'bg-white border-black/[0.06] text-[#111113]'
                : isDark ? 'bg-blue-500/20 border-blue-400/40 text-blue-300' : 'bg-blue-50 border-blue-200 text-[#1d4ed8]'
            }`}>
            <Folder className="w-3.5 h-3.5 opacity-70" />
            {activeFolderLabel}
            <ChevronDown className="w-3.5 h-3.5 opacity-60" />
          </button>
          {folderMenuOpen && (
            <div className={`absolute left-0 top-11 z-40 w-56 max-h-72 overflow-y-auto rounded-xl py-1 shadow-xl border ${
              isDark ? 'bg-[#0d1524] border-white/[0.08] text-white' : 'bg-white border-black/[0.08] text-[#111113]'
            }`}>
              <button type="button" onClick={() => { setActiveFolder('all'); setFolderMenuOpen(false); }}
                data-testid="gallery-folder-all"
                className={`w-full px-3.5 py-2 text-left text-[12px] hover:bg-blue-500/10 cursor-pointer inline-flex items-center justify-between ${
                  activeFolder === 'all' ? 'font-semibold text-blue-400' : ''
                }`}>
                All folders
              </button>
              {folderOptions.rootCount > 0 && (
                <button type="button" onClick={() => { setActiveFolder('root'); setFolderMenuOpen(false); }}
                  data-testid="gallery-folder-root"
                  className={`w-full px-3.5 py-2 text-left text-[12px] hover:bg-blue-500/10 cursor-pointer inline-flex items-center justify-between ${
                    activeFolder === 'root' ? 'font-semibold text-blue-400' : ''
                  }`}>
                  <span>Cloud root</span>
                  <span className="text-[10.5px] opacity-55">{folderOptions.rootCount}</span>
                </button>
              )}
              {folderOptions.list.map((f) => (
                <button key={f.id} type="button" onClick={() => { setActiveFolder(f.id); setFolderMenuOpen(false); }}
                  data-testid={`gallery-folder-${f.id}`}
                  className={`w-full px-3.5 py-2 text-left text-[12px] hover:bg-blue-500/10 cursor-pointer inline-flex items-center justify-between ${
                    activeFolder === f.id ? 'font-semibold text-blue-400' : ''
                  }`}>
                  <span className="truncate">{f.name}</span>
                  <span className="text-[10.5px] opacity-55">{f.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {(activeMonth !== 'all' || activeFolder !== 'all' || search) && (
          <button type="button" data-testid="gallery-clear-filters"
            onClick={() => { setActiveMonth('all'); setActiveFolder('all'); setSearch(''); }}
            className={`h-9 px-3 rounded-full text-[11.5px] font-medium cursor-pointer border ${
              isDark ? 'border-white/[0.07] text-[#93a4c3] hover:bg-white/[0.05]' : 'border-black/[0.06] text-[#5e636e] hover:bg-[#f2f3f5]'
            }`}>
            Clear
          </button>
        )}
      </div>

      {/* Folder-backed albums */}
      {tab === 'albums' ? (
        albums.length ? <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3" data-testid="gallery-albums">
          {albums.map((album) => <button key={album.id} type="button" data-testid={`gallery-album-${album.id}`} onClick={() => { setActiveFolder(album.id); setActiveMonth('all'); setSearch(''); setTab('all'); }} className={`text-left rounded-2xl overflow-hidden border transition hover:-translate-y-0.5 ${isDark ? 'bg-[#111827] border-white/[0.07]' : 'bg-white border-black/[0.07] shadow-sm'}`}>
            <div className="aspect-[4/3] relative overflow-hidden bg-black/10">
              {album.cover?.category === 'images' ? <img src={`/api/cloud/files/${encodeURIComponent(album.cover.id)}/thumbnail`} alt="" loading="lazy" className="w-full h-full object-cover" /> : album.cover ? <div className="w-full h-full flex items-center justify-center"><Video className="w-9 h-9 opacity-50" /></div> : <div className="w-full h-full flex items-center justify-center"><Folder className="w-9 h-9 opacity-50" /></div>}
              <span className="absolute bottom-2 right-2 rounded-full bg-black/65 px-2 py-1 text-[10px] text-white">{album.items.length} items</span>
            </div>
            <div className="p-3"><div className="text-[13px] font-semibold truncate">{album.name}</div><div className={`text-[10.5px] mt-1 ${isDark ? 'text-[#8894ad]' : 'text-[#777]'}`}>{album.items.filter((f) => f.category === 'images').length} photos · {album.items.filter((f) => f.category === 'videos').length} videos</div></div>
          </button>)}
        </div> : <div className="py-16 text-center" data-testid="gallery-albums-empty"><Folder className="w-8 h-8 mx-auto mb-3 opacity-40"/><div className="text-[14px] font-semibold">No albums yet</div><p className={`text-[12px] mt-1 ${isDark ? 'text-[#8894ad]' : 'text-[#777]'}`}>Create folders and move photos or videos into them to build albums.</p><button type="button" onClick={() => onNavigate?.('files')} className="mt-4 h-9 px-4 rounded-full bg-blue-600 text-white text-[12px] font-semibold">Open files</button></div>
      ) : (
      <>
      {/* Grid, grouped by day */}
      {empty ? (
        <div className="py-16 text-center" data-testid="gallery-empty">
          <div className={`w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center ${
            isDark ? 'bg-[#1a1a1d] text-[#a1a1aa]' : 'bg-black/[0.05] text-[#555]'
          }`}>
            {tab === 'videos' ? <Video className="w-5 h-5" /> : <ImageIcon className="w-5 h-5" />}
          </div>
          <div className="text-[14.5px] font-semibold">
            {media.length === 0 ? `No ${tab === 'all' ? 'media' : tab} yet` : `No media match these filters`}
          </div>
          <p className={`text-[12px] mt-1.5 max-w-[280px] mx-auto leading-relaxed ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
            {media.length === 0
              ? `${tab === 'videos' ? 'Videos' : tab === 'photos' ? 'Photos' : 'Photos and videos'} you upload show up here, grouped by date.`
              : 'Try another month, folder or search term.'}
          </p>
          {media.length === 0 && (
            <button type="button" onClick={onUploadClick}
              className={`mt-5 h-9 px-4 rounded-full text-[12.5px] font-semibold cursor-pointer ${
                isDark ? 'bg-white text-[#111113] hover:bg-white/90' : 'bg-[#141416] text-white hover:bg-[#27272b]'
              }`}>
              Upload {tab === 'all' ? 'media' : tab}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-7">
          {grouped.map((day) => (
            <section key={day.key} data-testid={`gallery-day-${day.key}`}>
              <h2 className={`text-[13px] font-semibold mb-3 ${isDark ? 'text-[#c7d2fe]' : 'text-[#334155]'}`}>
                {day.label}
                <span className="ml-2 text-[11px] font-normal opacity-50">{day.items.length}</span>
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-2.5">
                {day.items.map((item) => (
                  <GalleryTile key={item.id} item={item} isDark={isDark} onOpen={openViewer} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      </>
      )}

      {viewerIndex !== null && scoped[viewerIndex] && (
        <GalleryViewer
          items={scoped}
          index={viewerIndex}
          isDark={isDark}
          onClose={() => setViewerIndex(null)}
          onIndexChange={setViewerIndex}
        />
      )}
    </motion.div>
  );
}
