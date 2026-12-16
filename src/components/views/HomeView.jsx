import React from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Link2,
  Plus,
  Search,
  UploadCloud,
} from 'lucide-react';

import { FolderCard, FileCard } from '../FileCards';
import { FileToolbar } from '../FileToolbar';

const formatStorageSize = (bytes) => {
  const value = Number(bytes || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  return `${(value / 1024 ** 3).toFixed(2)} GB`;
};

export function HomeView({
  user,
  files,
  vaultFiles = [],
  folders,
  isDark,
  interfaceStyle,
  isSyncing,
  onUploadClick,
  onUploadFolder,
  onNewFolder,
  onSync,
  onLinkChat,
  onOpenCommandSearch,
  onNavigate,
  onSelectFolder,
  onPreviewFile,
  onToggleStar,
  onShareFile,
  onTrashFile,
  onDeleteFolder,
  onRenameFolder,
  onRecolorFolder,
  onMoveFolder,
  onDropFilesIntoFolder,
  onRenameFile,
  onFileDetails,
  onMoveFiles,
  viewMode = 'grid',
  onToggleView,
}) {
  const isSilverGlass = interfaceStyle === 'silver-glass';
  const storageFiles = [...files, ...vaultFiles];
  const storageBytes = storageFiles.reduce((sum, file) => sum + Math.max(0, Number(file.size || 0)), 0);
  const storageByType = [
    { label: 'Photos', key: 'images', color: '#4f7df3' },
    { label: 'Videos', key: 'videos', color: '#9b7bf5' },
    { label: 'Documents', key: 'documents', color: '#20a67a' },
    { label: 'Audio', key: 'audio', color: '#e59b35' },
    { label: 'Archives', key: 'archives', color: '#d16c8a' },
    { label: 'Other', key: 'other', color: '#a1a1aa' },
  ].map((type) => ({
    ...type,
    bytes: storageFiles.filter((file) => (file.category || 'other') === type.key).reduce((sum, file) => sum + Math.max(0, Number(file.size || 0)), 0),
  }));

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8"
    >
      {/* Greeting */}
      <div className="mb-6">
        <h1 className="text-[32px] sm:text-[36px] font-bold tracking-[-0.03em] leading-[1.08]">
          <span className="block">Good afternoon,</span>
          <span className={isDark ? 'text-[#73747c]' : 'text-[#878b96]'}>
            {(user?.name || 'Mahadi').split(' ')[0]}.
          </span>
        </h1>
      </div>

      {/* Search Bar */}
      <button
        type="button"
        onClick={onOpenCommandSearch}
        className={`w-full h-11 px-4 rounded-2xl flex items-center justify-between text-left transition-colors mb-5 cursor-pointer ${
          isDark
            ? 'bg-[#17171a] hover:bg-[#1c1c20] border border-white/[0.06] text-[#7b7c84]'
            : 'bg-white hover:bg-[#fafbfc] border border-black/[0.06] text-[#7b7f8a] shadow-xs'
        }`}
      >
        <span className="flex items-center gap-2.5 text-[13px]">
          <Search className="w-4 h-4 opacity-75" />
          <span>Search your files and folders</span>
        </span>
        <kbd
          className={`text-[10.5px] font-medium px-2 py-0.5 rounded-md ${
            isDark ? 'bg-white/[0.06] text-[#7b7c84]' : 'bg-black/[0.05] text-[#6e727c]'
          }`}
        >
          Ctrl K
        </kbd>
      </button>

      {/* Hero Summary Card (Paper vs Silver Glass) */}
      <div
        className={`relative overflow-hidden rounded-[24px] p-6 sm:p-7 mb-8 transition-all ${
          isSilverGlass
            ? isDark
              ? 'silver-glass-card text-white'
              : 'silver-glass-card-light text-[#111113]'
            : isDark
              ? 'bg-[#f4f4f1] text-[#111113]'
              : 'bg-white text-[#111113] border border-black/[0.06] shadow-sm'
        }`}
      >
        {/* Giant Blue Circle + Paper Plane Corner Accent */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-12 w-56 h-56 rounded-full bg-[#4f7df3] flex items-end justify-start p-14"
        >
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            className="translate-y-2 -translate-x-2"
          >
            <path
              d="M20.665 3.717l-17.73 6.837c-1.21.486-1.203 1.161-.222 1.462l4.552 1.42 10.532-6.645c.498-.303.953-.14.579.192l-8.533 7.701-.314 4.692c.46 0 .663-.211.921-.46l2.211-2.15 4.599 3.397c.848.467 1.457.227 1.668-.785l3.019-14.228c.309-1.239-.473-1.8-1.282-1.434z"
              fill="#FFFFFF"
            />
          </svg>
        </div>

        <div className="relative z-10">
          <div
            className={`text-[11.5px] font-medium ${
              isSilverGlass && isDark ? 'text-white/70' : 'text-[#6a6d75]'
            }`}
          >
            In your Telegram cloud
          </div>
          <div className="text-[42px] font-bold tracking-[-0.03em] leading-none mt-2 mb-2">
            {files.length}
          </div>
          <div
            className={`text-[12.5px] ${
              isSilverGlass && isDark ? 'text-white/70' : 'text-[#6a6d75]'
            }`}
          >
            {files.length === 1 ? 'file' : 'files'} in {folders.length}{' '}
            {folders.length === 1 ? 'folder' : 'folders'} · safe in your Telegram
          </div>

          <div className="mt-6" data-testid="home-toolbar">
            <FileToolbar
              isDark={isDark}
              viewMode={viewMode}
              onToggleView={onToggleView}
              onRefresh={onSync}
              isRefreshing={isSyncing}
              onNewFolder={onNewFolder}
              onUploadFolder={onUploadFolder}
              onUploadFile={onUploadClick}
            />
          </div>
        </div>
      </div>

      {/* Storage Preview */}
      <section className={`rounded-2xl border p-5 sm:p-6 mb-8 ${isDark ? 'bg-[#17171a] border-white/[0.07]' : 'bg-white border-black/[0.07] shadow-sm'}`}>
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h2 className="text-[15px] font-bold">Storage overview</h2>
            <p className={`text-[11.5px] mt-1 ${isDark ? 'text-[#858690]' : 'text-[#777b85]'}`}>Cloud library and Private Vault combined</p>
          </div>
          <div className="text-right">
            <div className="text-[22px] leading-none font-bold tracking-tight">{formatStorageSize(storageBytes)}</div>
            <div className={`text-[10.5px] mt-1 ${isDark ? 'text-[#858690]' : 'text-[#777b85]'}`}>Used storage · {storageFiles.length} files</div>
          </div>
        </div>
        <div className={`h-2.5 rounded-full overflow-hidden flex ${isDark ? 'bg-white/[0.08]' : 'bg-black/[0.06]'}`}>
          {storageByType.filter((type) => type.bytes > 0).map((type) => (
            <div key={type.key} style={{ width: `${storageBytes ? (type.bytes / storageBytes) * 100 : 0}%`, backgroundColor: type.color }} title={`${type.label}: ${formatStorageSize(type.bytes)}`} />
          ))}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-4">
          {storageByType.map((type) => (
            <div key={type.key} className="min-w-0 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: type.color }} />
              <div className="min-w-0">
                <div className={`text-[10.5px] ${isDark ? 'text-[#858690]' : 'text-[#777b85]'}`}>{type.label}</div>
                <div className="text-[12px] font-semibold truncate">{formatStorageSize(type.bytes)}</div>
              </div>
            </div>
          ))}
        </div>
        <div className={`text-[10px] mt-4 ${isDark ? 'text-[#686a73]' : 'text-[#999da5]'}`}>
          Storage totals are calculated from TaleCloud file records, including Private Vault; Telegram account quota is not represented here.
        </div>
      </section>

      {/* Folders Section */}
      <section className="mb-9">
        <div className="flex items-center justify-between mb-3.5">
          <div className="flex items-baseline gap-2">
            <h2 className="text-[15.5px] font-bold">Folders</h2>
            <span className={`text-[12.5px] ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
              {folders.length}
            </span>
          </div>
          <div className="flex items-center gap-4 text-[12px]">
            <button
              type="button"
              onClick={onLinkChat}
              className={`inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                isDark ? 'text-[#868790] hover:text-white' : 'text-[#6e727c] hover:text-[#111]'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              Link chat
            </button>
            <button
              type="button"
              onClick={() => onNavigate('files')}
              className={`inline-flex items-center gap-1 font-medium transition-colors cursor-pointer ${
                isDark ? 'text-[#d1d1d6] hover:text-white' : 'text-[#111113] hover:text-blue-600'
              }`}
            >
              See all
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3" data-testid="home-folders-grid">
          {folders.filter((folder) => !folder.parentId).map((folder) => (
            <FolderCard
              key={folder.id}
              folder={folder}
              fileCount={files.filter((f) => f.folderId === folder.id).length}
              childFolderCount={folders.filter((child) => child.parentId === folder.id).length}
              isDark={isDark}
              interfaceStyle={interfaceStyle}
              onClick={() => {
                onSelectFolder(folder.id);
                onNavigate('files');
              }}
              onDelete={() => onDeleteFolder?.(folder)}
              onRename={onRenameFolder}
              onRecolor={onRecolorFolder}
              onMove={onMoveFolder}
              onDropFiles={onDropFilesIntoFolder ? (fileList, target) => onDropFilesIntoFolder(fileList, target) : undefined}
            />
          ))}

          {/* Dashed New Folder Card */}
          <button
            type="button"
            onClick={onNewFolder}
            className={`rounded-2xl p-4 min-h-[118px] border border-dashed text-left flex flex-col justify-between transition-colors cursor-pointer ${
              isDark
                ? 'border-white/[0.12] hover:border-white/[0.25] hover:bg-white/[0.02]'
                : 'border-black/[0.14] hover:border-black/[0.3] hover:bg-black/[0.02]'
            }`}
          >
            <span
              className={`w-7 h-7 rounded-full flex items-center justify-center ${
                isDark ? 'bg-white/[0.07] text-[#a1a1aa]' : 'bg-black/[0.06] text-[#555]'
              }`}
            >
              <Plus className="w-4 h-4" />
            </span>
            <div className="mt-3">
              <div className="text-[12.5px] font-semibold">New folder</div>
              <div className={`text-[10.5px] mt-0.5 ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
                A private Telegram group
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* Recent Section */}
      <section>
        <h2 className="text-[15.5px] font-bold mb-4">Recent</h2>

        {files.length === 0 ? (
          <div className="py-12 text-center">
            <div
              className={`w-11 h-11 rounded-full mx-auto mb-3.5 flex items-center justify-center ${
                isDark ? 'bg-[#1a1a1d] text-[#a1a1aa]' : 'bg-black/[0.05] text-[#555]'
              }`}
            >
              <UploadCloud className="w-5 h-5" />
            </div>
            <div className="text-[14px] font-semibold">Your cloud is ready</div>
            <p className={`text-[12px] mt-1 ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
              Upload your first file — drag it anywhere on this page,
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5">
            {files.slice(0, 5).map((file) => (
              <FileCard
                key={file.id}
                file={file}
                isDark={isDark}
                interfaceStyle={interfaceStyle}
                onPreview={onPreviewFile}
                onToggleStar={onToggleStar}
                onShare={onShareFile}
                onTrash={onTrashFile}
                onDetails={onFileDetails}
                onRename={onRenameFile}
                onMove={(target) => onMoveFiles?.([target])}
              />
            ))}
          </div>
        )}
      </section>
    </motion.div>
  );
}
