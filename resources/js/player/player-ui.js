/**
 * resources/js/player/player-ui.js
 * DOM helpers and rendering for the music player.
 */

import { playerState as state } from './player-state.js';
import { el, setText } from '../core/dom.js';
import { icon } from '../ui/icons.js';
import {
  SCOPE_ALL,
  SCOPE_ROOT,
  buildFolderTree,
  findFolderNode,
  folderKey,
  isInsideFolder,
  relativeDirectory,
  scopeCrumbs,
  scopeLabel,
  trackFolder,
  trackInScope
} from './folders.js';

export { el, setText };

let currentTrack = () => null;
let displayDuration = () => 0;
let displayCurrentTime = () => 0;
let formatTime = seconds => String(seconds || 0);
let formatBytes = size => String(size || '');
let metadataLine = () => '';
let metadataPairs = () => [];
let ensureTrackMetadata = async track => track;
let savePlayerSettings = () => {};
let rebuildQueue = () => {};
let sortTracksForView = list => list;
let activePlaylist = () => null;
let activePlaylistName = () => 'All music';
let playlistSourceTracks = () => state.tracks;
let renderPlaylistDropdown = () => {};
let sortLabel = () => 'Title';
let sortDirectionLabel = () => 'Ascending';

export function configurePlayerUi(deps = {}) {
  currentTrack = deps.currentTrack || currentTrack;
  displayDuration = deps.displayDuration || displayDuration;
  displayCurrentTime = deps.displayCurrentTime || displayCurrentTime;
  formatTime = deps.formatTime || formatTime;
  formatBytes = deps.formatBytes || formatBytes;
  metadataLine = deps.metadataLine || metadataLine;
  metadataPairs = deps.metadataPairs || metadataPairs;
  ensureTrackMetadata = deps.ensureTrackMetadata || ensureTrackMetadata;
  savePlayerSettings = deps.savePlayerSettings || savePlayerSettings;
  rebuildQueue = deps.rebuildQueue || rebuildQueue;
  sortTracksForView = deps.sortTracksForView || sortTracksForView;
  activePlaylist = deps.activePlaylist || activePlaylist;
  activePlaylistName = deps.activePlaylistName || activePlaylistName;
  playlistSourceTracks = deps.playlistSourceTracks || playlistSourceTracks;
  renderPlaylistDropdown = deps.renderPlaylistDropdown || renderPlaylistDropdown;
  sortLabel = deps.sortLabel || sortLabel;
  sortDirectionLabel = deps.sortDirectionLabel || sortDirectionLabel;
}

export function setPlayerLoading(isLoading) {
  document.querySelector('.player-card')?.classList.toggle('is-loading', !!isLoading);
}

export function ensureListDom() {
  return {
    list: el('player-list'),
    empty: el('player-empty'),
    summary: el('player-summary')
  };
}

function ensureSelectionSet() {
  if (state.selectedTrackIds instanceof Set) return state.selectedTrackIds;
  state.selectedTrackIds = new Set(Array.isArray(state.selectedTrackIds) ? state.selectedTrackIds : []);
  return state.selectedTrackIds;
}

function updateSelectionBar(canSelect, visibleEntries) {
  const selectionBar = el('player-selection-bar');
  if (!selectionBar) return;

  const selectedIds = ensureSelectionSet();
  if (!canSelect) selectedIds.clear();

  const visibleIds = visibleEntries.map(({ track }) => track.id);
  const selectedCount = selectedIds.size;
  const selectedVisibleCount = visibleIds.filter(id => selectedIds.has(id)).length;
  selectionBar.classList.toggle('has-selection', selectedCount > 0);
  selectionBar.classList.toggle('hidden', !canSelect || visibleIds.length === 0);

  const selectAll = el('player-select-all');
  if (selectAll) {
    selectAll.disabled = visibleIds.length === 0;
    selectAll.checked = visibleIds.length > 0 && selectedVisibleCount === visibleIds.length;
    selectAll.indeterminate = selectedVisibleCount > 0 && selectedVisibleCount < visibleIds.length;
  }
  setText('player-selection-status', selectedCount ? `${selectedCount}곡 선택됨` : '여러 곡을 골라 한 번에 옮기거나 지울 수 있어요');
  ['player-selection-move-btn', 'player-selection-delete-btn', 'player-selection-clear-btn'].forEach(id => {
    const button = el(id);
    if (button) button.disabled = selectedCount === 0;
  });
}

function ensureThumbnailCache() {
  if (state.listCoverObjectUrls instanceof Map) return state.listCoverObjectUrls;
  state.listCoverObjectUrls = new Map();
  return state.listCoverObjectUrls;
}

function ensureThumbnailHydrationSet() {
  if (state.thumbnailHydrationTrackIds instanceof Set) return state.thumbnailHydrationTrackIds;
  state.thumbnailHydrationTrackIds = new Set(Array.isArray(state.thumbnailHydrationTrackIds) ? state.thumbnailHydrationTrackIds : []);
  return state.thumbnailHydrationTrackIds;
}

function trackThumbnailUrl(track) {
  if (!track?.cover?.data?.length) return '';

  const cache = ensureThumbnailCache();
  const key = `${track.id}:${track.cover.mime || 'image/jpeg'}:${track.cover.data.length}`;
  const cached = cache.get(track.id);
  if (cached?.key === key) return cached.url;

  if (cached?.url) URL.revokeObjectURL(cached.url);
  const url = URL.createObjectURL(new Blob([track.cover.data], { type: track.cover.mime || 'image/jpeg' }));
  cache.set(track.id, { key, url });
  return url;
}

function purgeUnusedThumbnailUrls(visibleTrackIds) {
  const cache = ensureThumbnailCache();
  for (const [trackId, cached] of cache.entries()) {
    if (visibleTrackIds.has(trackId)) continue;
    if (cached?.url) URL.revokeObjectURL(cached.url);
    cache.delete(trackId);
  }
}

function hydrateVisibleThumbnails(filteredTracks) {
  const hydrating = ensureThumbnailHydrationSet();
  const targets = filteredTracks
    .map(({ track }) => track)
    .filter(track => track && !track.metadataLoaded && !hydrating.has(track.id))
    .slice(0, 30);

  if (!targets.length) return;
  targets.forEach(track => hydrating.add(track.id));

  void Promise.all(targets.map(async track => {
    try {
      await ensureTrackMetadata(track);
    } catch {
      track.metadataLoaded = true;
    } finally {
      hydrating.delete(track.id);
    }
  })).then(() => {
    renderList();
  });
}


/* ── Folder view ────────────────────────────────────────── */

function relativeLibraryDirs() {
  return (state.libraryDirs || [])
    .map(dir => relativeDirectory(dir, state.loadedPath))
    .filter(Boolean);
}

export function libraryTree() {
  return buildFolderTree(state.tracks, relativeLibraryDirs(), state.loadedPath);
}

function ensureExpandedSet() {
  if (state.folderExpandedPaths instanceof Set) return state.folderExpandedPaths;
  state.folderExpandedPaths = new Set(Array.isArray(state.folderExpandedPaths) ? state.folderExpandedPaths : []);
  return state.folderExpandedPaths;
}

export function viewSourceTracks() {
  if (!state.folderScope) return state.tracks;
  return state.tracks.filter(track => trackInScope(track, state.folderScope, state.loadedPath));
}

export function viewIsPlayScope() {
  const a = state.folderScope === SCOPE_ROOT ? SCOPE_ROOT : folderKey(state.folderScope);
  const b = state.playScope === SCOPE_ROOT ? SCOPE_ROOT : folderKey(state.playScope);
  return a === b;
}

function isAudioPlaying() {
  const audio = el('audio-player');
  return !!(audio && !audio.paused && audio.src);
}

function scopeMatches(a, b) {
  if (a === SCOPE_ROOT || b === SCOPE_ROOT) return a === b;
  return folderKey(a) === folderKey(b);
}

function folderRow({ scope, name, depth = 0, count = 0, hasChildren = false, expanded = false, kind = 'folder', droppable = true }) {
  const row = document.createElement('div');
  row.className = 'folder-item';
  row.classList.toggle('active', scopeMatches(state.folderScope, scope));
  row.classList.toggle('is-play-scope', scopeMatches(state.playScope, scope) && isAudioPlaying());
  row.classList.toggle('is-empty', count === 0 && kind === 'folder');
  row.style.setProperty('--depth', String(depth));
  row.setAttribute('role', 'treeitem');
  if (hasChildren) row.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  if (droppable) row.dataset.dropFolder = scope === SCOPE_ROOT ? '' : scope;

  const main = document.createElement('button');
  main.type = 'button';
  main.className = 'folder-item-main';
  main.dataset.folderScope = scope;
  main.title = scope && scope !== SCOPE_ROOT ? scope : name;

  const toggle = document.createElement('span');
  toggle.className = `folder-toggle ${hasChildren ? '' : 'is-leaf'}`;
  if (hasChildren) {
    toggle.dataset.folderToggle = scope;
    toggle.innerHTML = icon('chevron', { size: 14 });
  }

  const glyph = document.createElement('span');
  glyph.className = `folder-glyph folder-glyph-${kind}`;
  glyph.innerHTML = icon(kind === 'all' ? 'library' : (kind === 'root' ? 'music' : 'folder'), { size: 16 });

  const label = document.createElement('span');
  label.className = 'folder-name';
  label.textContent = name;

  const badge = document.createElement('span');
  badge.className = 'folder-count';
  badge.textContent = String(count);

  const eq = document.createElement('span');
  eq.className = 'folder-eq';
  eq.innerHTML = '<i></i><i></i><i></i>';

  main.append(toggle, glyph, label, eq, badge);
  row.appendChild(main);

  if (kind === 'folder') {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'folder-item-more';
    more.dataset.folderMenu = scope;
    more.title = `${name} 폴더 메뉴`;
    more.setAttribute('aria-label', `${name} 폴더 메뉴`);
    more.innerHTML = icon('more', { size: 16 });
    row.appendChild(more);
  }
  return row;
}

export function renderFolderPanel(tree = libraryTree()) {
  const container = el('player-folder-tree');
  if (!container) return;
  container.innerHTML = '';

  const expanded = ensureExpandedSet();
  container.appendChild(folderRow({ scope: SCOPE_ALL, name: '전체 음악', count: tree.total, kind: 'all' }));

  const folders = [];
  (function walk(node, depth) {
    node.children.forEach(child => {
      const isOpen = expanded.has(folderKey(child.path));
      folders.push({ node: child, depth, isOpen });
      if (isOpen) walk(child, depth + 1);
    });
  })(tree.root, 0);

  if (tree.root.children.length) {
    const heading = document.createElement('div');
    heading.className = 'folder-section-label';
    heading.textContent = `폴더 ${tree.byKey.size - 1}개`;
    container.appendChild(heading);
  }

  folders.forEach(({ node, depth, isOpen }) => {
    container.appendChild(folderRow({
      scope: node.path,
      name: node.name,
      depth,
      count: node.count,
      hasChildren: node.children.length > 0,
      expanded: isOpen
    }));
  });

  if (tree.root.children.length && tree.rootDirect > 0) {
    container.appendChild(folderRow({ scope: SCOPE_ROOT, name: '폴더 밖 음악', count: tree.rootDirect, kind: 'root' }));
  }

  if (!tree.root.children.length) {
    const hint = document.createElement('p');
    hint.className = 'folder-empty-hint';
    hint.textContent = '아직 폴더가 없어요. 새 폴더를 만들고 곡을 끌어다 놓으면 나눠서 정리할 수 있어요.';
    container.appendChild(hint);
  }
}

function renderBreadcrumb() {
  const crumbsEl = el('player-breadcrumb');
  if (!crumbsEl) return;
  crumbsEl.innerHTML = '';
  const crumbs = scopeCrumbs(state.folderScope);
  crumbs.forEach((crumb, index) => {
    if (index > 0) {
      const sep = document.createElement('span');
      sep.className = 'crumb-sep';
      sep.innerHTML = icon('chevron', { size: 12 });
      crumbsEl.appendChild(sep);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'crumb';
    button.dataset.folderScope = crumb.scope;
    button.textContent = crumb.label;
    button.disabled = index === crumbs.length - 1;
    crumbsEl.appendChild(button);
  });
}

function renderSubfolders(tree, query) {
  const holder = el('player-subfolders');
  if (!holder) return;
  holder.innerHTML = '';
  const scope = state.folderScope;
  const node = scope === SCOPE_ROOT ? null : (scope ? findFolderNode(tree, scope) : tree.root);
  const children = !query && node ? node.children : [];
  holder.classList.toggle('hidden', children.length === 0);

  children.forEach(child => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'subfolder-chip';
    chip.dataset.folderScope = child.path;
    chip.dataset.dropFolder = child.path;
    chip.title = child.path;
    chip.innerHTML = icon('folder', { size: 16 });
    const name = document.createElement('span');
    name.className = 'subfolder-name';
    name.textContent = child.name;
    const count = document.createElement('span');
    count.className = 'subfolder-count';
    count.textContent = `${child.count}곡`;
    chip.append(name, count);
    holder.appendChild(chip);
  });
}

function folderChipText(track) {
  const folder = trackFolder(track, state.loadedPath);
  if (!folder) return '';
  const scope = state.folderScope && state.folderScope !== SCOPE_ROOT ? state.folderScope : '';
  if (scope && isInsideFolder(folder, scope)) {
    if (folderKey(folder) === folderKey(scope)) return '';
    return folder.slice(scope.length + 1);
  }
  return folder;
}


function createTrackItem({ track, index }, selectedIds, number) {
  const current = currentTrack();
  const isCurrent = !!current && current.id === track.id;
  const item = document.createElement('div');
  item.className = 'player-track';
  item.classList.toggle('active', isCurrent);
  item.classList.toggle('is-playing', isCurrent && isAudioPlaying());
  const isSelected = selectedIds.has(track.id);
  item.classList.toggle('is-selectable', true);
  item.classList.toggle('is-selected', isSelected);
  item.dataset.index = String(index);
  item.dataset.trackId = track.id;
  item.draggable = true;
  item.setAttribute('role', 'button');
  item.setAttribute('aria-selected', isSelected ? 'true' : 'false');
  item.tabIndex = 0;

  const selectLabel = document.createElement('label');
  selectLabel.className = 'player-track-select';
  selectLabel.title = `${track.title || track.fileName} 선택`;
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = isSelected;
  checkbox.dataset.playerAction = 'select-track';
  checkbox.dataset.trackId = track.id;
  checkbox.setAttribute('aria-label', `${track.title || track.fileName} 선택`);
  selectLabel.appendChild(checkbox);

  const order = document.createElement('span');
  order.className = 'player-track-number';
  order.innerHTML = `<span class="num">${number}</span><span class="eq"><i></i><i></i><i></i></span><span class="play">${icon('play', { size: 14 })}</span>`;

  const thumbnail = document.createElement('span');
  thumbnail.className = 'player-track-thumbnail';
  const thumbnailUrl = trackThumbnailUrl(track);
  if (thumbnailUrl) {
    const img = document.createElement('img');
    img.src = thumbnailUrl;
    img.alt = '';
    img.draggable = false;
    thumbnail.appendChild(img);
    thumbnail.classList.add('has-image');
  } else {
    thumbnail.innerHTML = icon('music', { size: 16 });
  }

  const info = document.createElement('span');
  info.className = 'player-track-info';
  const title = document.createElement('span');
  title.className = 'player-track-title';
  title.textContent = track.title;
  const meta = document.createElement('span');
  meta.className = 'player-track-meta';
  const metaText = document.createElement('span');
  metaText.className = 'player-track-meta-text';
  metaText.textContent = [metadataLine(track), formatBytes(track.size)].filter(Boolean).join(' · ') || track.fileName;
  meta.title = track.fileName;
  const chipText = folderChipText(track);
  if (chipText) {
    const chip = document.createElement('span');
    chip.className = 'player-track-folder';
    chip.innerHTML = icon('folder', { size: 12 });
    chip.append(document.createTextNode(chipText));
    meta.appendChild(chip);
  }
  meta.appendChild(metaText);
  info.append(title, meta);

  const duration = document.createElement('span');
  duration.className = 'player-track-duration';
  duration.textContent = displayDuration(track) ? formatTime(displayDuration(track)) : '';

  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'player-track-more';
  more.dataset.playerAction = 'menu';
  more.dataset.trackId = track.id;
  more.title = '더보기';
  more.setAttribute('aria-label', `${track.title || track.fileName} 더보기`);
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-expanded', state.openMenuTrackId === track.id ? 'true' : 'false');
  more.innerHTML = icon('more', { size: 18 });

  item.append(selectLabel, order, thumbnail, info, duration, more);
  return item;
}

function emptyMessage(sourceTracks) {
  if (!state.tracks.length) {
    return state.loadedPath
      ? '이 저장 위치에서 재생할 수 있는 음악을 찾지 못했어요. 변환 탭에서 음악을 받아 보세요.'
      : '설정에서 음악 저장 폴더를 먼저 골라 주세요.';
  }
  if (!sourceTracks.length) {
    return `"${scopeLabel(state.folderScope)}" 폴더는 비어 있어요. 다른 곡을 끌어다 놓거나 "폴더로 이동"으로 옮겨 보세요.`;
  }
  return '검색 결과가 없어요.';
}

export function setCurrentArtwork(track) {
  const art = el('player-art');
  if (!art) return;
  const coverKey = `${track?.id || ''}:${track?.cover?.data?.length || 0}`;
  if (state.coverTrackId === coverKey) return;

  if (state.coverObjectUrl) {
    URL.revokeObjectURL(state.coverObjectUrl);
    state.coverObjectUrl = '';
  }
  state.coverTrackId = coverKey;
  art.innerHTML = '';
  art.classList.remove('has-cover');

  if (track?.cover?.data?.length) {
    state.coverObjectUrl = URL.createObjectURL(new Blob([track.cover.data], { type: track.cover.mime || 'image/jpeg' }));
    const img = document.createElement('img');
    img.src = state.coverObjectUrl;
    img.alt = '';
    art.appendChild(img);
    art.classList.add('has-cover');
  } else {
    art.innerHTML = icon('music', { size: 46 });
  }
}

export function setCurrentText(track) {
  setCurrentArtwork(track);
  setText('player-title', track ? track.title : '재생할 음악을 선택하세요');
  setText(
    'player-subtitle',
    track
      ? [metadataLine(track), track.fileName, formatBytes(track.size)].filter(Boolean).join(' · ')
      : '저장 폴더의 음악 파일이 이곳에 표시됩니다.'
  );

  const metadata = el('player-metadata');
  if (!metadata) return;
  metadata.innerHTML = '';
  const pairs = track ? metadataPairs(track) : [];
  metadata.classList.toggle('hidden', pairs.length === 0);
  pairs.forEach(([label, value]) => {
    const item = document.createElement('span');
    item.className = 'player-metadata-item';
    const key = document.createElement('strong');
    key.textContent = label;
    const text = document.createElement('span');
    text.textContent = value;
    item.append(key, text);
    metadata.appendChild(item);
  });
}

export function updateProgress() {
  const audio = el('audio-player');
  if (!audio) return;
  const track = currentTrack();
  const duration = displayDuration(track);
  const current = Math.min(displayCurrentTime(), duration || Number.MAX_SAFE_INTEGER);
  const seek = el('player-seek');
  if (!state.isSeeking && seek) {
    seek.value = duration ? String((current / duration) * 100) : '0';
  }
  if (seek) seek.style.setProperty('--fill', `${Number(seek.value) || 0}%`);
  setText('player-current-time', formatTime(current));
  setText('player-duration', formatTime(duration));

  const now = Date.now();
  if (track && !state.isSeeking && !state.isStreamSeeking && now - state.lastSavedPositionAt > 3000) {
    state.lastSavedPositionAt = now;
    savePlayerSettings({
      playerLastTrackId: track.id,
      playerLastTrackPath: track.path,
      playerLastPosition: Math.floor(current),
      playerLastDuration: duration || Number(track.streamInfo?.duration) || 0
    });
  }
}

export function updateControls() {
  const audio = el('audio-player');
  if (!audio) return;
  const hasTracks = state.queue.length > 0;
  const playBtn = el('player-play-btn');
  const prevBtn = el('player-prev-btn');
  const nextBtn = el('player-next-btn');
  const playerCard = document.querySelector('.player-card');
  const isPlaying = !audio.paused && hasTracks;
  if (playBtn) {
    const nextIcon = isPlaying ? 'pause' : 'play';
    if (playBtn.dataset.icon !== nextIcon) {
      playBtn.dataset.icon = nextIcon;
      playBtn.innerHTML = icon(nextIcon, { size: 26 });
    }
    playBtn.setAttribute('aria-label', isPlaying ? '일시정지' : '재생');
    playBtn.disabled = !hasTracks || state.isLoadingTrack;
  }
  if (prevBtn) prevBtn.disabled = !hasTracks || state.isLoadingTrack;
  if (nextBtn) nextBtn.disabled = !hasTracks || state.isLoadingTrack;
  if (playerCard) playerCard.classList.toggle('is-playing', isPlaying);
  document.querySelectorAll('#player-list .player-track').forEach(node => {
    node.classList.toggle('is-playing', isPlaying && node.classList.contains('active'));
  });
  document.querySelectorAll('#player-folder-tree .folder-item').forEach(row => {
    const scope = row.querySelector('[data-folder-scope]')?.dataset.folderScope ?? '';
    row.classList.toggle('is-play-scope', isPlaying && scopeMatches(state.playScope, scope));
  });
  if (!state.isStreamSeeking) {
    setText('player-status-pill', isPlaying ? '지금 재생 중' : (hasTracks ? '대기 중' : '목록 없음'));
  }
}


export function renderList() {
  const { list, empty, summary } = ensureListDom();
  if (!list) return;
  list.innerHTML = '';

  const tree = libraryTree();
  if (state.folderScope && state.folderScope !== SCOPE_ROOT && !findFolderNode(tree, state.folderScope)) {
    state.folderScope = SCOPE_ALL;
  }
  if (state.playScope && state.playScope !== SCOPE_ROOT && !findFolderNode(tree, state.playScope)) {
    state.playScope = SCOPE_ALL;
    rebuildQueue();
  }
  if (state.tracks.length && !state.queue.length) {
    rebuildQueue();
  }

  const sameScope = viewIsPlayScope();
  const sourceTracks = viewSourceTracks();
  const ordered = sameScope && state.queue.length ? state.queue : sortTracksForView(sourceTracks);
  const query = state.searchQuery.trim().toLowerCase();
  const entries = ordered
    .map(track => ({ track, index: sameScope ? state.queue.indexOf(track) : -1 }))
    .filter(({ track }) => {
      if (!query) return true;
      return [track.title, track.fileName, track.artist, track.album, trackFolder(track, state.loadedPath)]
        .some(value => String(value || '').toLowerCase().includes(query));
    });

  const selectedIds = ensureSelectionSet();
  const sourceIds = new Set(state.tracks.map(track => track.id));
  [...selectedIds].forEach(trackId => {
    if (!sourceIds.has(trackId)) selectedIds.delete(trackId);
  });

  renderFolderPanel(tree);
  renderBreadcrumb();
  renderSubfolders(tree, query);
  setText('player-scope-title', scopeLabel(state.folderScope));

  const playScopeBtn = el('player-play-scope-btn');
  if (playScopeBtn) {
    playScopeBtn.disabled = sourceTracks.length === 0;
    const label = playScopeBtn.querySelector('.label');
    if (label) label.textContent = state.folderScope ? '이 폴더 재생' : '전체 재생';
  }

  if (empty) {
    empty.classList.toggle('hidden', entries.length > 0);
    empty.textContent = emptyMessage(sourceTracks);
  }
  if (summary) {
    const sortText = `${sortLabel()} · ${sortDirectionLabel()}`;
    summary.textContent = state.tracks.length
      ? (query
        ? `검색 결과 ${entries.length}곡 · ${sortText}`
        : `${sourceTracks.length}곡 · ${sortText}${sameScope ? '' : ' · 재생 중인 목록과 다른 폴더'}`)
      : '음악 0곡';
  }

  const fragment = document.createDocumentFragment();
  entries.forEach((entry, position) => {
    fragment.appendChild(createTrackItem(entry, selectedIds, position + 1));
  });
  list.appendChild(fragment);

  updateSelectionBar(state.tracks.length > 0, entries);
  purgeUnusedThumbnailUrls(new Set(entries.map(({ track }) => track.id)));
  hydrateVisibleThumbnails(entries);
}

export function render() {
  renderPlaylistDropdown();
  renderList();
  try { setCurrentText(currentTrack()); } catch {}
  try { updateProgress(); } catch {}
  try { updateControls(); } catch {}
}
