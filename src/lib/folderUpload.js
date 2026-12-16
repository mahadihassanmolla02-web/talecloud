/**
 * Folder upload helpers.
 *
 * Netscape/Chrome/Safari expose a directory picker via
 * `<input type="file" webkitdirectory>`. Every selected file carries a
 * `webkitRelativePath` such as `Holiday/2026/Beach.jpg`. We mirror that
 * directory tree as nested TaleCloud folders, creating only the folders that do
 * not exist yet, then upload each file into its matching folder.
 */

export function normalizeRelativePath(value = '') {
  return String(value).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

/**
 * Build the set of directory paths that must exist, in creation order
 * (parents before children), from a list of relative file paths.
 */
export function collectFolderPaths(relativePaths = []) {
  const seen = new Set();
  const ordered = [];
  for (const raw of relativePaths) {
    const normalized = normalizeRelativePath(raw);
    if (!normalized.includes('/')) continue;
    const segments = normalized.split('/').slice(0, -1);
    let current = '';
    for (const segment of segments) {
      current = current ? `${current}/${segment}` : segment;
      if (!seen.has(current)) {
        seen.add(current);
        ordered.push(current);
      }
    }
  }
  // Sort so that "A" is created before "A/B" even if the files arrive unordered.
  return ordered.sort((left, right) => {
    const depthDiff = left.split('/').length - right.split('/').length;
    return depthDiff || left.localeCompare(right);
  });
}

export function folderNameFromPath(pathValue) {
  const normalized = normalizeRelativePath(pathValue);
  const segments = normalized.split('/');
  return segments[segments.length - 1] || normalized;
}

export function parentPathOf(pathValue) {
  const normalized = normalizeRelativePath(pathValue);
  const index = normalized.lastIndexOf('/');
  return index === -1 ? '' : normalized.slice(0, index);
}

/**
 * Create the missing folders for a set of relative paths.
 *
 * @param {object} options
 * @param {string[]} options.relativePaths  every selected file's relative path
 * @param {Array} options.existingFolders   folders already loaded in the UI
 * @param {string|null} options.rootParentId folder the upload started in
 * @param {(name: string, parentId: string|null) => Promise<{id: string}>} options.createFolder
 * @returns {Promise<{ created: Array, foldersByPath: Map<string,string>, skipped: string[] }>}
 */
export async function materializeFolderTree({
  relativePaths,
  existingFolders = [],
  rootParentId = null,
  createFolder,
}) {
  const foldersByPath = new Map();
  const created = [];
  const skipped = [];

  const childOf = (parentId, name) =>
    existingFolders.find(
      (folder) =>
        String(folder.parentId || '') === String(parentId || '') &&
        folder.name.trim().toLowerCase() === name.trim().toLowerCase()
    );

  for (const pathValue of collectFolderPaths(relativePaths)) {
    const parentPath = parentPathOf(pathValue);
    const name = folderNameFromPath(pathValue);
    const parentId = parentPath ? (foldersByPath.get(parentPath) || null) : (rootParentId || null);
    if (!name) continue;

    const existing = childOf(parentId, name);
    if (existing) {
      foldersByPath.set(pathValue, existing.id);
      skipped.push(pathValue);
      continue;
    }

    try {
      const folder = await createFolder(name, parentId);
      if (folder?.id) {
        foldersByPath.set(pathValue, folder.id);
        created.push({ path: pathValue, id: folder.id, name, parentId });
      }
    } catch (error) {
      skipped.push(`${pathValue} (${error?.message || 'failed'})`);
    }
  }

  return { created, foldersByPath, skipped };
}

/** Folder id (or the starting folder) that a file's relative path belongs in. */
export function resolveTargetFolderId(relativePath, foldersByPath, rootParentId = null) {
  const normalized = normalizeRelativePath(relativePath);
  if (!normalized.includes('/')) return rootParentId || null;
  const dir = normalized.split('/').slice(0, -1).join('/');
  return foldersByPath.get(dir) || rootParentId || null;
}

export function entriesFromFileList(fileList) {
  return Array.from(fileList || []).map((file) => ({
    file,
    relativePath: normalizeRelativePath(file.webkitRelativePath || ''),
  }));
}
