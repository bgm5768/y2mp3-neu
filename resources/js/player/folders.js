/**
 * resources/js/player/folders.js
 * Pure helpers for the music folder view (no DOM, no Neutralino).
 *
 * Folder paths are always relative to the music root and use "\" as the
 * separator, e.g. "" (root), "Ballad", "Ballad\\2024".
 *
 * Scope values:
 *   ''        every track in the library
 *   '::root'  only files that sit directly in the music root
 *   'A\\B'    folder A\B and everything below it
 */

export const SCOPE_ALL = '';
export const SCOPE_ROOT = '::root';

export function toBackslash(path) {
  return String(path || '').replace(/\//g, '\\');
}

export function normalizeFolderPath(path) {
  return toBackslash(path)
    .replace(/[\\]+/g, '\\')
    .replace(/^\\+|\\+$/g, '')
    .trim();
}

export function folderKey(path) {
  return normalizeFolderPath(path).toLocaleLowerCase();
}

export function sameFolder(a, b) {
  return folderKey(a) === folderKey(b);
}

export function parentFolder(path) {
  const value = normalizeFolderPath(path);
  const index = value.lastIndexOf('\\');
  return index >= 0 ? value.slice(0, index) : '';
}

export function folderBaseName(path) {
  const value = normalizeFolderPath(path);
  const index = value.lastIndexOf('\\');
  return index >= 0 ? value.slice(index + 1) : value;
}

export function joinFolder(parent, name) {
  const a = normalizeFolderPath(parent);
  const b = normalizeFolderPath(name);
  if (!a) return b;
  if (!b) return a;
  return `${a}\\${b}`;
}

/** Absolute path of a relative folder under the music root. */
export function absoluteFolderPath(root, folder) {
  const base = toBackslash(root).replace(/[\\]+$/g, '');
  const rel = normalizeFolderPath(folder);
  return rel ? `${base}\\${rel}` : base;
}

function directoryOf(path) {
  const value = toBackslash(path);
  const index = value.lastIndexOf('\\');
  return index >= 0 ? value.slice(0, index) : '';
}

/** Relative folder of an absolute directory path ('' = root, null = outside root). */
export function relativeDirectory(dirPath, root) {
  const dir = toBackslash(dirPath).replace(/[\\]+$/g, '');
  const base = toBackslash(root).replace(/[\\]+$/g, '');
  if (!base) return normalizeFolderPath(dir);
  const dirLower = dir.toLocaleLowerCase();
  const baseLower = base.toLocaleLowerCase();
  if (dirLower === baseLower) return '';
  if (dirLower.startsWith(`${baseLower}\\`)) return normalizeFolderPath(dir.slice(base.length));
  return null;
}

/** Relative folder of a track ('' when it sits in the root). */
export function trackFolder(track, root) {
  const rel = relativeDirectory(directoryOf(track?.path), root);
  return rel === null ? normalizeFolderPath(directoryOf(track?.path)) : rel;
}

export function isInsideFolder(folder, ancestor) {
  const f = folderKey(folder);
  const a = folderKey(ancestor);
  if (!a) return true;
  return f === a || f.startsWith(`${a}\\`);
}

export function trackInScope(track, scope, root) {
  if (!scope) return true;
  const folder = trackFolder(track, root);
  if (scope === SCOPE_ROOT) return folder === '';
  return isInsideFolder(folder, scope);
}

export function scopeLabel(scope) {
  if (!scope) return '전체 음악';
  if (scope === SCOPE_ROOT) return '폴더 밖 음악';
  return folderBaseName(scope);
}

/** Breadcrumb parts for a scope: [{ label, scope }]. */
export function scopeCrumbs(scope) {
  const crumbs = [{ label: '내 음악', scope: SCOPE_ALL }];
  if (!scope) return crumbs;
  if (scope === SCOPE_ROOT) return [...crumbs, { label: '폴더 밖 음악', scope: SCOPE_ROOT }];
  const parts = normalizeFolderPath(scope).split('\\').filter(Boolean);
  const acc = [];
  parts.forEach(part => {
    acc.push(part);
    crumbs.push({ label: part, scope: acc.join('\\') });
  });
  return crumbs;
}

function createNode(name, path) {
  return { name, path, count: 0, direct: 0, children: [] };
}

/**
 * Build the folder tree from the scanned tracks plus the scanned (possibly empty)
 * directories. Returns { root, rootDirect, total, byKey }.
 */
export function buildFolderTree(tracks = [], dirs = [], root = '') {
  const top = createNode('내 음악', '');
  const byKey = new Map([['', top]]);

  function ensure(path) {
    const normalized = normalizeFolderPath(path);
    const key = normalized.toLocaleLowerCase();
    if (byKey.has(key)) return byKey.get(key);
    const parent = ensure(parentFolder(normalized));
    const node = createNode(folderBaseName(normalized), normalized);
    parent.children.push(node);
    byKey.set(key, node);
    return node;
  }

  dirs.forEach(dir => {
    const rel = normalizeFolderPath(dir);
    if (rel) ensure(rel);
  });

  tracks.forEach(track => {
    const folder = trackFolder(track, root);
    const node = ensure(folder);
    node.direct += 1;
  });

  function finalize(node) {
    node.children.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true, sensitivity: 'base' }));
    node.count = node.direct + node.children.reduce((sum, child) => sum + finalize(child), 0);
    return node.count;
  }
  finalize(top);

  return { root: top, rootDirect: top.direct, total: top.count, byKey };
}

/** Depth-first flat list of folders: [{ path, name, depth, count, hasChildren }]. */
export function flattenFolders(tree) {
  const out = [];
  function walk(node, depth) {
    node.children.forEach(child => {
      out.push({ path: child.path, name: child.name, depth, count: child.count, hasChildren: child.children.length > 0 });
      walk(child, depth + 1);
    });
  }
  walk(tree.root, 0);
  return out;
}

export function findFolderNode(tree, path) {
  return tree?.byKey?.get(folderKey(path)) || null;
}

/** Folder name rules (Windows). Returns '' when valid, otherwise a message. */
export function validateFolderName(name) {
  const value = String(name ?? '');
  const trimmed = value.trim();
  if (!trimmed) return '폴더 이름을 입력해 주세요.';
  if (/[<>:"/\\|?*\x00-\x1f]/.test(trimmed)) return '폴더 이름에 \\ / : * ? " < > | 문자는 쓸 수 없습니다.';
  if (/[. ]$/.test(trimmed)) return '폴더 이름은 공백이나 점으로 끝날 수 없습니다.';
  if (trimmed === '.' || trimmed === '..') return '사용할 수 없는 폴더 이름입니다.';
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(trimmed)) return 'Windows 예약어는 폴더 이름으로 쓸 수 없습니다.';
  if (trimmed.length > 120) return '폴더 이름이 너무 깁니다.';
  return '';
}

/** Turn free text (an artist name, say) into a safe folder name. */
export function safeFolderName(value, fallback = '기타') {
  let name = String(value || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
  if (name.length > 80) name = name.slice(0, 80).trim();
  if (!name || validateFolderName(name)) return fallback;
  return name;
}

/** "song.mp3" -> "song (2).mp3" until the lower-cased name is not taken. */
export function uniqueFileName(name, takenLower) {
  const value = String(name || '');
  if (!takenLower.has(value.toLocaleLowerCase())) return value;
  const dot = value.lastIndexOf('.');
  const base = dot > 0 ? value.slice(0, dot) : value;
  const ext = dot > 0 ? value.slice(dot) : '';
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${base} (${i})${ext}`;
    if (!takenLower.has(candidate.toLocaleLowerCase())) return candidate;
  }
  return `${base} (${Date.now()})${ext}`;
}

/** After renaming/moving folder `from` to `to`, remap a scope or folder path. */
export function remapFolderPath(path, from, to) {
  if (!path || path === SCOPE_ROOT) return path;
  const value = normalizeFolderPath(path);
  const src = normalizeFolderPath(from);
  if (!src) return value;
  if (folderKey(value) === folderKey(src)) return normalizeFolderPath(to);
  if (folderKey(value).startsWith(`${folderKey(src)}\\`)) {
    return joinFolder(to, value.slice(src.length + 1));
  }
  return value;
}

/**
 * Plan for "split by artist": tracks that sit directly in `folder` and have an
 * artist tag go to folder\<artist>. Returns [{ folder, name, tracks }] sorted by size.
 */
export function planSplitByArtist(tracks, folder, root, { minTracks = 1 } = {}) {
  const groups = new Map();
  tracks.forEach(track => {
    if (!sameFolder(trackFolder(track, root), folder)) return;
    const artist = String(track.artist || '').split(/[;,/]|\s&\s|\sfeat\.?\s/i)[0].trim();
    if (!artist) return;
    const name = safeFolderName(artist, '');
    if (!name) return;
    const key = name.toLocaleLowerCase();
    if (!groups.has(key)) groups.set(key, { name, folder: joinFolder(folder, name), tracks: [] });
    groups.get(key).tracks.push(track);
  });
  return [...groups.values()]
    .filter(group => group.tracks.length >= minTracks)
    .sort((a, b) => (b.tracks.length - a.tracks.length) || a.name.localeCompare(b.name, 'ko'));
}
