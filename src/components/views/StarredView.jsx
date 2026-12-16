import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { LayoutGrid, List, Star } from 'lucide-react';
import { FileCard } from '../FileCards';

export function StarredView({
  files,
  isDark,
  interfaceStyle,
  onNavigate,
  onPreviewFile,
  onToggleStar,
  onShareFile,
  onTrashFile,
}) {
  const [viewMode, setViewMode] = useState('grid');
  const starredFiles = files.filter((f) => f.starred);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-10">
        <div>
          <h1 className="text-[32px] font-bold tracking-[-0.03em] leading-tight">Starred</h1>
          <p className={`text-[12.5px] mt-1 ${isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]'}`}>
            {starredFiles.length} {starredFiles.length === 1 ? 'file' : 'files'} · Stars sync with
            the Tale Android app through your Telegram.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
          title="Toggle Grid / List"
          className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
            isDark
              ? 'bg-[#1a1a1d] hover:bg-[#232328] border border-white/[0.06]'
              : 'bg-white hover:bg-[#f2f3f5] border border-black/[0.06]'
          }`}
        >
          {viewMode === 'grid' ? <LayoutGrid className="w-4 h-4" /> : <List className="w-4 h-4" />}
        </button>
      </div>

      {starredFiles.length === 0 ? (
        <div className="py-16 text-center">
          <div
            className={`w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center ${
              isDark ? 'bg-[#1a1a1d] text-[#a1a1aa]' : 'bg-black/[0.05] text-[#555]'
            }`}
          >
            <Star className="w-5 h-5" />
          </div>
          <div className="text-[14.5px] font-semibold">No starred files</div>
          <p className={`text-[12px] mt-1.5 ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
            Tap the star on any file to keep it close.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('files')}
            className={`mt-5 h-9 px-4 rounded-full text-[12.5px] font-semibold inline-flex items-center justify-center transition-all active:scale-[0.98] cursor-pointer ${
              isDark
                ? 'bg-white text-[#111113] hover:bg-white/90'
                : 'bg-[#141416] text-white hover:bg-[#27272b]'
            }`}
          >
            Browse files
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
          {starredFiles.map((file) => (
            <FileCard
              key={file.id}
              file={file}
              viewMode="grid"
              isDark={isDark}
              interfaceStyle={interfaceStyle}
              onPreview={onPreviewFile}
              onToggleStar={onToggleStar}
              onShare={onShareFile}
              onTrash={onTrashFile}
            />
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {starredFiles.map((file) => (
            <FileCard
              key={file.id}
              file={file}
              viewMode="list"
              isDark={isDark}
              interfaceStyle={interfaceStyle}
              onPreview={onPreviewFile}
              onToggleStar={onToggleStar}
              onShare={onShareFile}
              onTrash={onTrashFile}
            />
          ))}
        </div>
      )}
    </motion.div>
  );
}
