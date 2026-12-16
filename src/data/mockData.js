export const COUNTRY_CODES = [
  { code: 'BD', dial: '+880', label: 'Bangladesh', placeholder: '01712 345678' },
  { code: 'US', dial: '+1', label: 'United States', placeholder: '201 555 0123' },
  { code: 'GB', dial: '+44', label: 'United Kingdom', placeholder: '7700 900077' },
  { code: 'IN', dial: '+91', label: 'India', placeholder: '98765 43210' },
  { code: 'SG', dial: '+65', label: 'Singapore', placeholder: '8123 4567' },
  { code: 'AE', dial: '+971', label: 'UAE', placeholder: '50 123 4567' },
  { code: 'DE', dial: '+49', label: 'Germany', placeholder: '151 23456789' },
];

export const ROTATING_HEADLINES = [
  'cloud drive.',
  'photo gallery.',
  'private vault.',
  'backup hub.',
];

export const FOLDER_COLORS = [
  { id: 'blue', name: 'Telegram Blue', hex: '#3b82f6', pro: false },
  { id: 'amber', name: 'Amber', hex: '#f59e0b', pro: false },
  { id: 'emerald', name: 'Emerald', hex: '#10b981', pro: false },
  { id: 'rose', name: 'Rose', hex: '#f43f5e', pro: true },
  { id: 'violet', name: 'Violet', hex: '#8b5cf6', pro: true },
  { id: 'cyan', name: 'Cyan', hex: '#06b6d4', pro: true },
  { id: 'orange', name: 'Orange', hex: '#f97316', pro: true },
  { id: 'pink', name: 'Pink', hex: '#ec4899', pro: true },
  { id: 'lime', name: 'Lime', hex: '#84cc16', pro: true },
  { id: 'slate', name: 'Graphite', hex: '#64748b', pro: true },
];

export const FILE_TYPE_FILTERS = [
  { id: 'all', label: 'All', dot: null },
  { id: 'images', label: 'Images', dot: '#f97316' },
  { id: 'videos', label: 'Videos', dot: '#ec4899' },
  { id: 'documents', label: 'Documents', dot: '#3b82f6' },
  { id: 'audio', label: 'Audio', dot: '#8b5cf6' },
  { id: 'other', label: 'Other', dot: '#eab308' },
];

export const TAGS_LIST = [
  { id: 'Work', label: 'Work', dot: '#3b82f6' },
  { id: 'Personal', label: 'Personal', dot: '#f97316' },
  { id: 'Design', label: 'Design', dot: '#8b5cf6' },
  { id: 'Important', label: 'Important', dot: '#ec4899' },
];

export const MOCK_CONVERSATIONS = [
  { id: 'chat-1', name: 'Saved Messages', type: 'Private chat', count: 14, color: '#3b82f6' },
  { id: 'chat-2', name: 'Design Assets & UI', type: 'Private group', count: 38, color: '#8b5cf6' },
  { id: 'chat-3', name: 'Family Photos Archive', type: 'Private chat', count: 112, color: '#10b981' },
  { id: 'chat-4', name: 'Product Releases', type: 'Channel · Pro', count: 27, color: '#f59e0b', pro: true },
];

export const LANDING_FEATURES = [
  {
    title: 'Real folders',
    description:
      'Colour-coded cloud folders instead of one long chat. Each folder is a private Telegram group that only you are in.',
    badge: 'Private groups',
  },
  {
    title: 'File manager',
    description:
      'Grid or list view, sorting, type filters and instant search across everything you have stored in your cloud.',
    badge: 'Ctrl+K search',
  },
  {
    title: 'Photo gallery',
    description:
      'Photos and videos grouped by month, with on-device face grouping that runs completely inside your browser.',
    badge: 'On-device AI',
  },
  {
    title: 'Private Vault',
    description:
      'End-to-end encrypted in your browser before upload using a 6+ digit PIN or password. Neither Telegram nor Tale can read it.',
    badge: 'Zero-knowledge',
  },
  {
    title: 'Your chats as folders',
    description:
      'Link any Telegram chat, group or channel and browse the files inside it as a tidy, read-only folder.',
    badge: 'Read-only sync',
  },
  {
    title: 'Every device',
    description:
      'Android, iPhone, iPad, Windows and the web all show the exact same folders, stars and files in real time.',
    badge: 'Cross-platform',
  },
];

export const LANDING_STEPS = [
  {
    step: '01',
    title: 'Sign in with your Telegram account',
    desc: 'Enter your phone number. Telegram sends a login code directly to your Telegram app — type it in, plus your 2FA password if enabled.',
  },
  {
    step: '02',
    title: 'Create a cloud folder',
    desc: 'Create a folder and pick a colour. Each top-level folder becomes a private Telegram group that only you belong to.',
  },
  {
    step: '03',
    title: 'Drop in your files',
    desc: 'Drag files onto the page or choose from your device. Single files can be up to 2 GB (4 GB with Telegram Premium).',
  },
];

export const LANDING_FAQS = [
  {
    q: 'Where are my files actually stored?',
    a: 'In your own Telegram account — inside your Saved Messages and private groups that Tale Cloud creates for your folders. Tale never hosts or keeps copies on separate storage servers.',
  },
  {
    q: 'How much storage do I get?',
    a: "That's governed by Telegram's own limits for your account. Single files can be up to 2 GB each (or 4 GB with Telegram Premium) with no artificial cap from Tale.",
  },
  {
    q: 'Is Tale Cloud free?',
    a: 'Yes. The free plan includes the full file manager, up to 20 cloud folders, three folder colours, the photo gallery, Private Vault, and linking private chats. Tale Pro removes limits and ads.',
  },
  {
    q: 'Can anyone else see my Private Vault?',
    a: 'No. Files in Private Vault are encrypted locally in your browser with your PIN or password before leaving your device. Even Telegram and Tale only ever store scrambled bytes.',
  },
];

export const ACCOUNT_RESPONSIBILITY_POINTS = [
  'Files live inside your own Telegram account (Saved Messages & private groups) under Telegram’s Terms of Service.',
  'Tale Cloud never copies, mines, or stores your login credentials or unencrypted vault keys on third-party storage.',
  'Deleting a private Tale folder group directly inside the Telegram app will also remove its files from Tale.',
  'Enable Telegram Two-Step Verification for maximum account security across all your linked devices.',
];

export function formatBytes(bytes = 0) {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export function classifyFileType(mime = '', name = '') {
  const lower = name.toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|heic)$/.test(lower)) return 'images';
  if (mime.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi)$/.test(lower)) return 'videos';
  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/.test(lower)) return 'audio';
  if (
    mime.includes('pdf') ||
    mime.includes('word') ||
    mime.includes('text') ||
    /\.(pdf|docx?|xlsx?|pptx?|txt|md|csv)$/.test(lower)
  ) {
    return 'documents';
  }
  return 'other';
}
