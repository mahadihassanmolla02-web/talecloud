import { describe, expect, it, vi } from 'vitest';
import {
  collectFolderPaths,
  materializeFolderTree,
  normalizeRelativePath,
  parentPathOf,
  resolveTargetFolderId,
} from '../../src/lib/folderUpload';
import {
  buildFolderBreadcrumb,
  childFoldersOf,
  descendantFolderIds,
  folderFileTotals,
  folderPathLabel,
} from '../../src/lib/folderTree';

describe('folder upload path handling', () => {
  it('normalises Windows-style paths', () => {
    expect(normalizeRelativePath('Holiday\\2026\\Beach.jpg')).toBe('Holiday/2026/Beach.jpg');
    expect(normalizeRelativePath('/a/b/')).toBe('a/b');
  });

  it('collects every directory, parents before children, without duplicates', () => {
    const paths = [
      'Trip/2026/Day1/a.jpg',
      'Trip/2026/Day1/b.jpg',
      'Trip/2026/Day2/c.jpg',
      'Trip/readme.txt',
      'Loose.txt',
    ];
    expect(collectFolderPaths(paths)).toEqual([
      'Trip',
      'Trip/2026',
      'Trip/2026/Day1',
      'Trip/2026/Day2',
    ]);
  });

  it('creates only the missing folders and reuses existing ones', async () => {
    const createFolder = vi.fn(async (name, parentId) => ({ id: `new-${name}-${parentId || 'root'}` }));
    const existingFolders = [{ id: 'existing-trip', name: 'Trip', parentId: null }];

    const result = await materializeFolderTree({
      relativePaths: ['Trip/2026/a.jpg', 'Trip/2026/b.jpg', 'Trip/2027/c.jpg'],
      existingFolders,
      rootParentId: null,
      createFolder,
    });

    // "Trip" already existed, so only 2026 and 2027 are created.
    expect(createFolder).toHaveBeenCalledTimes(2);
    expect(createFolder).toHaveBeenNthCalledWith(1, '2026', 'existing-trip');
    expect(createFolder).toHaveBeenNthCalledWith(2, '2027', 'existing-trip');
    expect(result.created.map((folder) => folder.path)).toEqual(['Trip/2026', 'Trip/2027']);
    expect(result.foldersByPath.get('Trip')).toBe('existing-trip');
  });

  it('creates nested folders under a root that is itself being created', async () => {
    const order = [];
    const result = await materializeFolderTree({
      relativePaths: ['Album/Sub/deep.jpg'],
      existingFolders: [],
      rootParentId: null,
      createFolder: async (name, parentId) => {
        order.push(`${name}<-${parentId || 'root'}`);
        return { id: `id-${name}` };
      },
    });
    expect(order).toEqual(['Album<-root', 'Sub<-id-Album']);
    expect(result.foldersByPath.get('Album/Sub')).toBe('id-Sub');
  });

  it('resolves which folder each file belongs in', () => {
    const map = new Map([
      ['Trip', 'f-trip'],
      ['Trip/2026', 'f-2026'],
    ]);
    expect(resolveTargetFolderId('Trip/a.jpg', map, null)).toBe('f-trip');
    expect(resolveTargetFolderId('Trip/2026/b.jpg', map, null)).toBe('f-2026');
    expect(resolveTargetFolderId('root.txt', map, 'f-start')).toBe('f-start');
  });

  it('parentPathOf returns "" for top-level entries', () => {
    expect(parentPathOf('Trip')).toBe('');
    expect(parentPathOf('Trip/2026')).toBe('Trip');
  });
});

describe('nested folder tree helpers', () => {
  const folders = [
    { id: 'a', name: 'Projects', parentId: null },
    { id: 'b', name: '2026', parentId: 'a' },
    { id: 'c', name: 'Q4', parentId: 'b' },
    { id: 'd', name: 'Personal', parentId: null },
  ];
  const files = [
    { id: '1', folderId: 'a' },
    { id: '2', folderId: 'c' },
    { id: '3', folderId: 'c' },
    { id: '4', folderId: 'd' },
    { id: '5', folderId: null },
  ];

  it('builds a breadcrumb from root to leaf', () => {
    expect(buildFolderBreadcrumb(folders, 'c').map((folder) => folder.name)).toEqual(['Projects', '2026', 'Q4']);
    expect(buildFolderBreadcrumb(folders, null)).toEqual([]);
  });

  it('is cycle-safe for corrupted parent links', () => {
    const cyclic = [
      { id: 'x', name: 'X', parentId: 'y' },
      { id: 'y', name: 'Y', parentId: 'x' },
    ];
    expect(buildFolderBreadcrumb(cyclic, 'x').length).toBeLessThanOrEqual(2);
  });

  it('returns direct children only', () => {
    expect(childFoldersOf(folders, null).map((f) => f.id)).toEqual(['a', 'd']);
    expect(childFoldersOf(folders, 'a').map((f) => f.id)).toEqual(['b']);
  });

  it('counts files directly and in nested descendants', () => {
    expect(descendantFolderIds(folders, 'a')).toEqual(new Set(['a', 'b', 'c']));
    expect(folderFileTotals(folders, files, 'a')).toEqual({ direct: 1, nested: 2, total: 3 });
    expect(folderFileTotals(folders, files, 'd')).toEqual({ direct: 1, nested: 0, total: 1 });
  });

  it('produces a human location label for search results', () => {
    expect(folderPathLabel(folders, 'c')).toBe('Cloud / Projects / 2026 / Q4');
    expect(folderPathLabel(folders, null)).toBe('Cloud');
  });
});
