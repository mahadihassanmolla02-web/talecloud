import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ScanFace, Users, Loader2, Image as ImageIcon } from 'lucide-react';

export function PeopleView({ files, isDark, interfaceStyle, onNavigate }) {
  const [scanning, setScanning] = useState(false);
  const [scanMsg, setScanMsg] = useState('Loading saved people…');
  const [groups, setGroups] = useState([]);
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [error, setError] = useState('');
  const photoFiles = useMemo(() => files.filter((f) => f.category === 'images'), [files]);
  const selectedGroup = groups.find((g) => g.id === selectedGroupId);
  const selectedPhotos = selectedGroup ? photoFiles.filter((f) => selectedGroup.photoIds.includes(f.id)) : [];

  const loadGroups = async () => {
    const response = await fetch('/api/people/groups');
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Could not load People groups.');
    setGroups(data.groups || []);
  };

  useEffect(() => {
    loadGroups().then(() => setScanMsg('Saved face groups are ready.')).catch((err) => setError(err.message));
  }, []);

  const handleScan = async () => {
    setScanning(true); setError(''); setScanMsg('Scanning photos on this computer…');
    try {
      const response = await fetch('/api/people/scan', { method: 'POST' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Face scan failed.');
      setGroups(data.groups || []);
      setSelectedGroupId(null);
      setScanMsg(`Scanned ${data.scanned || 0} photo(s), found ${data.faces || 0} face(s), grouped into ${(data.groups || []).length} people.` + (data.unavailable ? ` ${data.unavailable} photo(s) unavailable locally.` : ''));
    } catch (err) {
      setError(err.message || 'Face scan failed.');
      setScanMsg('Face scan could not be completed.');
    } finally { setScanning(false); }
  };

  const bannerClass = interfaceStyle === 'silver-glass'
    ? (isDark ? 'silver-glass-card' : 'silver-glass-card-light')
    : (isDark ? 'bg-[#151518] border border-white/[0.06]' : 'bg-white border border-black/[0.06] shadow-xs');
  const muted = isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]';

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }} className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8">
      <div className="mb-6">
        {selectedGroup && <button onClick={() => setSelectedGroupId(null)} className={`mb-3 inline-flex items-center gap-2 text-xs ${muted}`}><ArrowLeft className="w-4 h-4"/> All people</button>}
        <h1 className="text-[32px] font-bold tracking-[-0.03em] leading-tight">{selectedGroup ? 'Person photos' : 'People'}</h1>
        <p className={`text-[12.5px] mt-1 ${muted}`}>Face analysis runs on your local computer. Face groups are private to your account.</p>
      </div>

      {!selectedGroup && <div className={`rounded-2xl p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8 ${bannerClass}`}>
        <div className="flex items-center gap-3.5">
          <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${isDark ? 'bg-[#222226] text-[#d1d1d6]' : 'bg-black/[0.05] text-[#444]'}`}><ScanFace className={`w-5 h-5 ${scanning ? 'animate-pulse text-blue-400' : ''}`} /></div>
          <div><div className="text-[13.5px] font-semibold">{scanning ? 'Scanning photos on this computer…' : 'Face Recognition'}</div><div className={`text-[11.5px] mt-0.5 ${muted}`}>{scanMsg || `${photoFiles.length} photos available`}</div></div>
        </div>
        <button type="button" onClick={handleScan} disabled={scanning} className={`self-start sm:self-auto h-9 px-4 rounded-full text-[12px] font-medium inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 ${isDark ? 'bg-[#28282d] hover:bg-[#323238] text-[#b4b5bd]' : 'bg-[#eceef2] hover:bg-[#e1e4ea] text-[#3b3e46]'}`}>
          {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin"/> : <ScanFace className="w-3.5 h-3.5"/>} {scanning ? 'Scanning…' : 'Scan Photos'}
        </button>
      </div>}
      {error && <div className="mb-5 rounded-xl border border-red-500/30 bg-red-500/10 text-red-500 text-xs p-3">{error}</div>}

      {selectedGroup ? (
        selectedPhotos.length ? <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">{selectedPhotos.map((file) => <div key={file.id} className={`rounded-xl overflow-hidden ${isDark ? 'bg-[#17171b]' : 'bg-white border border-black/[0.06]'}`}><img src={file.previewUrl || `/api/cloud/files/${encodeURIComponent(file.id)}/media`} alt={file.name} loading="lazy" className="w-full aspect-square object-cover"/><div className="p-2 text-[11px] truncate">{file.name}</div></div>)}</div>
        : <div className={`py-12 text-center ${muted}`}><ImageIcon className="w-8 h-8 mx-auto mb-3"/>These photos are not currently in the gallery. They may have been deleted or moved.</div>
      ) : groups.length ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4">{groups.map((group, index) => { const rep = photoFiles.find((f) => f.id === group.representativeFileId) || photoFiles.find((f) => group.photoIds.includes(f.id)); return <button key={group.id} onClick={() => setSelectedGroupId(group.id)} className={`text-left rounded-2xl overflow-hidden transition hover:scale-[1.01] ${isDark ? 'bg-[#17171b] border border-white/[0.06]' : 'bg-white border border-black/[0.06] shadow-xs'}`}>{rep ? <img src={rep.previewUrl || `/api/cloud/files/${encodeURIComponent(rep.id)}/media`} alt={`Person ${index + 1}`} loading="lazy" className="w-full aspect-square object-cover"/> : <div className="aspect-square flex items-center justify-center"><Users className="w-10 h-10 opacity-40"/></div>}<div className="p-3"><div className="text-[13px] font-semibold">Person {index + 1}</div><div className={`text-[11px] mt-1 ${muted}`}>{group.photoIds.length} photo(s)</div></div></button>; })}</div>
      ) : (
        <div className="py-12 text-center"><div className={`w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center ${isDark ? 'bg-[#1a1a1d] text-[#a1a1aa]' : 'bg-black/[0.05] text-[#555]'}`}><Users className="w-5 h-5"/></div><div className="text-[14.5px] font-semibold">No people found yet</div><p className={`text-[12px] mt-1.5 ${muted}`}>Upload photos, install the local Face Recognition model, then scan here.</p><button type="button" onClick={() => onNavigate('photos')} className={`mt-5 h-9 px-4 rounded-full text-[12.5px] font-semibold ${isDark ? 'bg-white text-[#111113]' : 'bg-[#141416] text-white'}`}>Go to Photos</button></div>
      )}
    </motion.div>
  );
}
