import React, { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Image as ImageIcon, Play, Upload, Users } from 'lucide-react';

export function PhotosView({
  files,
  isDark,
  onUploadClick,
  onNavigate,
  onPreviewFile,
}) {
  const mediaFiles = useMemo(
    () => files.filter((f) => f.category === 'images' || f.category === 'videos'),
    [files]
  );

  const photoCount = mediaFiles.filter((f) => f.category === 'images').length;
  const videoCount = mediaFiles.filter((f) => f.category === 'videos').length;

  const groupedByMonth = useMemo(() => {
    const map = {};
    mediaFiles.forEach((f) => {
      const label = new Date(f.createdAt).toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
      });
      if (!map[label]) map[label] = [];
      map[label].push(f);
    });
    return Object.entries(map);
  }, [mediaFiles]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-10">
        <div>
          <h1 className="text-[32px] font-bold tracking-[-0.03em] leading-tight">Photos</h1>
          <p className={`text-[12.5px] mt-1 ${isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]'}`}>
            {photoCount} {photoCount === 1 ? 'photo' : 'photos'} · {videoCount}{' '}
            {videoCount === 1 ? 'video' : 'videos'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('people')}
            className={`h-9 px-3.5 rounded-full text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              isDark
                ? 'bg-[#1a1a1d] hover:bg-[#232328] border border-white/[0.06]'
                : 'bg-white hover:bg-[#f2f3f5] border border-black/[0.06]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            People
          </button>

          <button
            type="button"
            onClick={onUploadClick}
            className={`h-9 px-4 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer ${
              isDark
                ? 'bg-white text-[#111113] hover:bg-white/90'
                : 'bg-[#141416] text-white hover:bg-[#27272b]'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            Upload
          </button>
        </div>
      </div>

      {/* Empty State or Month Grid */}
      {mediaFiles.length === 0 ? (
        <div className="py-16 text-center">
          <div
            className={`w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center ${
              isDark ? 'bg-[#1a1a1d] text-[#a1a1aa]' : 'bg-black/[0.05] text-[#555]'
            }`}
          >
            <ImageIcon className="w-5 h-5" />
          </div>
          <div className="text-[14.5px] font-semibold">No photos yet</div>
          <p className={`text-[12px] mt-1.5 max-w-[260px] mx-auto leading-relaxed ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
            Photos and videos you upload show up here, grouped by month.
          </p>
          <button
            type="button"
            onClick={onUploadClick}
            className={`mt-5 h-9 px-4 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-2 transition-all active:scale-[0.98] cursor-pointer ${
              isDark
                ? 'bg-white text-[#111113] hover:bg-white/90'
                : 'bg-[#141416] text-white hover:bg-[#27272b]'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            Upload photos
          </button>
        </div>
      ) : (
        <div className="space-y-8">
          {groupedByMonth.map(([month, items]) => (
            <div key={month}>
              <h2 className="text-[14px] font-semibold mb-3">{month}</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
                {items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onPreviewFile(item)}
                    className={`aspect-square rounded-2xl overflow-hidden relative group cursor-pointer ${
                      isDark ? 'bg-[#1a1a1d]' : 'bg-black/5'
                    }`}
                  >
                    {item.previewUrl && item.category === 'images' ? (
                      <img
                        src={item.previewUrl}
                        alt={item.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : item.previewUrl && item.category === 'videos' ? (
                      <div className="relative w-full h-full">
                        <video
                          src={item.previewUrl}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                        <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                          <span className="w-10 h-10 rounded-full bg-black/60 text-white flex items-center justify-center backdrop-blur-xs">
                            <Play className="w-4 h-4 fill-white ml-0.5" />
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Play className="w-7 h-7 opacity-70" />
                      </div>
                    )}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </motion.div>
  );
}
