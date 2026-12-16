/**
 * Nested-folder helpers shared by the Files and Home views.
 */

/** Root → leaf chain for a folder id. Cycle-safe for corrupted data. */
export function buildFolderBreadcrumb(folders, folderId) {
  const trail = [];
  if (!folderId) return trail;
  const byId = new Map(folders.map((folder) => [String(folder.id), folder]));
  let current = byId.get(String(folderId)) || null;
  const seen = new Set();
  while (current && !seen.has(String(current.id))) {
    seen.add(String(current.id));
    trail.unshift(current);
    const parentId = current.parentId ? String(current.parentId) : '';
    current = parentId ? byId.get(parentId) || null : null;
  }
  return trail;
}

/** Direct children of a folder (null = top level). */
export function childFoldersOf(folders, parentId) {
  return folders.filter((folder) => String(folder.parentId || '') === String(parentId || ''));
}

/** Files whose folder is exactly `folderId` (null = top level). */
export function filesInFolder(files, folderId) {
  return files.filter((file) => String(file.folderId || '') === String(folderId || ''));
}

/**
 * Every descendant folder id of `folderId` including itself.
 * Used for "delete folder" previews and file counts.
 */
export function descendantFolderIds(folders, folderId) {
  const ids = new Set([String(folderId)]);
  const queue = [String(folderId)];
  while (queue.length) {
    const current = queue.shift();
    folders.forEach((folder) => {
      if (String(folder.parentId || '') === current && !ids.has(String(folder.id))) {
        ids.add(String(folder.id));
        queue.push(String(folder.id));
      }
    });
  }
  return ids;
}

/** How many files live directly in a folder and in all of its sub-folders. */
export function folderFileTotals(folders, files, folderId) {
  const ids = descendantFolderIds(folders, folderId);
  let direct = 0;
  let nested = 0;
  files.forEach((file) => {
    if (String(file.folderId || '') === String(folderId)) direct += 1;
    else if (ids.has(String(file.folderId || ''))) nested += 1;
  });
  return { direct, nested, total: direct + nested };
}

/**
 * Folder path label such as "Projects / 2026 / Q4" for search results, so a
 * file found by global search also tells the user where it lives.
 */
export function folderPathLabel(folders, folderId, separator = ' / ') {
  const trail = buildFolderBreadcrumb(folders, folderId);
  if (!trail.length) return 'Cloud';
  return ['Cloud', ...trail.map((folder) => folder.name)].join(separator);
}
