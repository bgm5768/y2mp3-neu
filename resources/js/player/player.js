/**
 * resources/js/player/player.js
 * Music player orchestration.
 */

import { playerState as state } from './player-state.js';
import {
  configurePlayerUi,
  el,
  setText,
  setPlayerLoading,
  ensureListDom,
  setCurrentText,
  updateProgress,
  updateControls,
  renderList,
  render,
  libraryTree,
  viewIsPlayScope
} from './player-ui.js';
import {
  SCOPE_ALL,
  SCOPE_ROOT,
  absoluteFolderPath,
  findFolderNode,
  flattenFolders,
  folderBaseName,
  folderKey,
  isInsideFolder,
  joinFolder,
  normalizeFolderPath,
  parentFolder,
  planSplitByArtist,
  relativeDirectory,
  remapFolderPath,
  sameFolder,
  trackFolder,
  uniqueFileName,
  validateFolderName
} from './folders.js';
import { icon } from '../ui/icons.js';
import {
  configurePlaylist,
  sanitizePlaylists,
  activePlaylist,
  activePlaylistName,
  playlistSourceTracks,
  savePlaylists,
  reconcilePlaylistsWithFolders,
  trimMissingPlaylistTracks,
  closePlaylistMenu,
  togglePlaylistMenu,
  renderPlaylistDropdown,
  togglePlaylistActionMenu,
  renamePlaylist,
  deletePlaylist,
  setActivePlaylist,
  createPlaylist,
  addTrackToPlaylist,
  addTracksToPlaylist,
  addKnownTrackIdsToPlaylist,
  removeTrackFromActivePlaylist
} from './playlist.js';
import { createTrackList } from './track-list.js';
import { createMetadata } from './metadata.js';
import { createAudioStream } from './audio-stream.js';
import { Dialog } from '../ui/dialog.js';

let Settings = null;
let Neutralino = null;
let Toast = { show() {} };
let joinPath = null;
let fileTime = null;
let fileName = null;
let normalizeTrackId = null;
let trackTitle = null;
let directoryName = null;
let normalizeRenameFileName = null;
let validateFileName = null;
let pathExists = null;
let formatBytes = null;
let sortTracks = null;
let sortTracksForView = null;
let rebuildQueue = null;
let mergeKnownTrackData = null;
let currentTrack = null;
let queueIndexByTrackId = null;
let scanAudioFiles = null;
let getMp3StreamInfo = null;
let findFrameOffsetNear = null;
let ensureTrackMetadata = null;
let metadataLine = null;
let metadataPairs = null;
let ensureTrackDuration = null;
let clearAudioSource = null;
let loadTrackSource = null;



function savePlayerSettings(patch, { immediate = false } = {}) {
  state.pendingSave = { ...state.pendingSave, ...patch };

  const flush = () => {
    const next = { ...state.pendingSave };
    state.pendingSave = {};
    state.saveTimer = null;
    void Settings.save(next).catch(() => {});
  };

  if (immediate) {
    if (state.saveTimer) {
      clearTimeout(state.saveTimer);
      state.saveTimer = null;
    }
    flush();
    return;
  }

  if (!state.saveTimer) {
    state.saveTimer = setTimeout(flush, 600);
  }
}


function applySavedPlayerSettings() {
  const settings = Settings.get();
  const volume = Number.isFinite(Number(settings.playerVolume))
    ? Math.min(1, Math.max(0, Number(settings.playerVolume)))
    : 0.9;

  state.orderMode = settings.playerOrderMode || state.orderMode;
  state.repeatMode = settings.playerRepeatMode || state.repeatMode;
  // Playlist concept removed: always show the directory directly.
  state.playlists = [];
  state.activePlaylistId = 'all';
  state.restoringPosition = Math.max(0, Number(settings.playerLastPosition) || 0);
  state.folderScope = String(settings.playerFolderScope || '');
  state.playScope = String(settings.playerPlayScope || '');
  state.folderExpandedPaths = new Set(Array.isArray(settings.playerFolderExpanded) ? settings.playerFolderExpanded.map(String) : []);

  const volumeEl = el('player-volume');
  const orderEl = el('player-order-select');
  const repeatEl = el('player-repeat-select');
  const audio = el('audio-player');

  if (volumeEl) {
    volumeEl.value = String(volume);
    volumeEl.style.setProperty('--fill', `${Math.round(volume * 100)}%`);
  }
  if (audio) audio.volume = volume;
  if (orderEl) orderEl.value = state.orderMode;
  if (repeatEl) repeatEl.value = state.repeatMode;
  updateSortControls();
  renderPlaylistDropdown();
}




function formatTime(seconds) {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const min = Math.floor(safe / 60);
  const sec = String(Math.floor(safe % 60)).padStart(2, '0');
  return `${min}:${sec}`;
}

function displayDuration(track = currentTrack()) {
  const audio = el('audio-player');
  const streamDuration = Number(track?.streamInfo?.duration) || 0;
  if (streamDuration > 0) return streamDuration;
  const settings = Settings.get();
  const savedDuration = Number(settings.playerLastDuration) || 0;
  const savedId = normalizeTrackPathKey(settings.playerLastTrackId);
  const savedPath = normalizeTrackPathKey(settings.playerLastTrackPath);
  if (track && savedDuration > 0 && (normalizeTrackPathKey(track.id) === savedId || normalizeTrackPathKey(track.path) === savedPath)) {
    return savedDuration;
  }
  const current = currentTrack();
  return audio && track && current && track.id === current.id && Number.isFinite(audio.duration) ? audio.duration : 0;
}

function displayCurrentTime() {
  const audio = el('audio-player');
  if (state.seekPreviewTime !== null) return state.seekPreviewTime;
  if (state.restoredPreviewTime !== null && (!audio || !audio.src || state.isLoadingTrack)) return state.restoredPreviewTime;
  return audio && Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
}



async function hydrateTrackDurations() {
  const token = ++state.durationHydrationToken;
  state.sortMetricLoading = true;
  try {
    const tracks = [...playlistSourceTracks()];
    for (const track of tracks) {
      if (token !== state.durationHydrationToken) return;
      await ensureTrackDuration(track);
      if (token !== state.durationHydrationToken) return;
      if (state.sortKey === 'duration') {
        rebuildQueue();
      }
      renderList();
    }
  } finally {
    if (token === state.durationHydrationToken) {
      state.sortMetricLoading = false;
      rebuildQueue();
      renderList();
    }
  }
}


function closeTrackMenu() {
  state.openMenuTrackId = '';
  document.getElementById('player-track-context-menu')?.classList.add('hidden');
  document
    .querySelectorAll('.player-track-more[aria-expanded="true"]')
    .forEach(button => button.setAttribute('aria-expanded', 'false'));
}

function ensureTrackMenu() {
  let menu = el('player-track-context-menu');
  if (menu) return menu;

  menu = document.createElement('div');
  menu.id = 'player-track-context-menu';
  menu.className = 'player-track-menu hidden';
  menu.setAttribute('role', 'menu');

  [
    ['play', 'play', '재생'],
    ['move', 'folderMove', '폴더로 이동…'],
    ['rename', 'edit', '이름 바꾸기'],
    ['reveal', 'open', '파일 위치 열기'],
    ['remove', 'trash', '파일 삭제']
  ].forEach(([action, iconName, label]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.trackMenuAction = action;
    button.setAttribute('role', 'menuitem');
    if (action === 'remove') button.className = 'danger';
    button.innerHTML = `${icon(iconName, { size: 16 })}<span>${label}</span>`;
    menu.appendChild(button);
  });

  menu.addEventListener('click', event => {
    const button = event.target.closest('button[data-track-menu-action]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();

    const trackId = menu.dataset.trackId || '';
    const action = button.dataset.trackMenuAction;
    closeTrackMenu();

    if (action === 'play') {
      void playTrackById(trackId);
    } else if (action === 'move') {
      void moveTrackToFolder(trackId);
    } else if (action === 'rename') {
      void renameTrackFile(trackId);
    } else if (action === 'reveal') {
      const track = trackById(trackId);
      const dir = track ? directoryName(track.path) : '';
      if (dir) void Neutralino.os.open(dir).catch(() => Toast.show('폴더를 열 수 없어요.', 'error'));
    } else if (action === 'remove') {
      void removeTrackFile(trackId);
    }
  });

  document.body.appendChild(menu);
  return menu;
}

function openTrackMenu(trackId, anchor) {
  closeFolderMenu();
  const menu = ensureTrackMenu();
  state.openMenuTrackId = trackId;
  menu.dataset.trackId = trackId;
  positionMenu(menu, anchor);

  document
    .querySelectorAll('.player-track-more')
    .forEach(button => button.setAttribute('aria-expanded', button === anchor ? 'true' : 'false'));
}

function selectedTrackIds() {
  if (!(state.selectedTrackIds instanceof Set)) {
    state.selectedTrackIds = new Set(Array.isArray(state.selectedTrackIds) ? state.selectedTrackIds : []);
  }
  return state.selectedTrackIds;
}

function toggleTrackSelection(trackId, selected) {
  if (!trackId || activePlaylist()) return;
  const ids = selectedTrackIds();
  if (selected) ids.add(trackId);
  else ids.delete(trackId);
  renderList();
}

function setVisibleTrackSelection(selected) {
  if (activePlaylist()) return;
  const ids = selectedTrackIds();
  document
    .querySelectorAll('#player-list input[data-player-action="select-track"]')
    .forEach(checkbox => {
      const trackId = checkbox.dataset.trackId || '';
      if (!trackId) return;
      if (selected) ids.add(trackId);
      else ids.delete(trackId);
    });
  renderList();
}

function clearTrackSelection() {
  selectedTrackIds().clear();
  renderList();
}

function toggleMusicFolder(folderPath, currentlyExpanded = false) {
  const key = String(folderPath || '').trim();
  if (!key) return;
  if (!(state.folderCollapsedPaths instanceof Set)) {
    state.folderCollapsedPaths = new Set(Array.isArray(state.folderCollapsedPaths) ? state.folderCollapsedPaths : []);
  }
  if (!(state.folderExpandedPaths instanceof Set)) {
    state.folderExpandedPaths = new Set(Array.isArray(state.folderExpandedPaths) ? state.folderExpandedPaths : []);
  }
  if (currentlyExpanded) {
    state.folderExpandedPaths.delete(key);
    state.folderCollapsedPaths.add(key);
  } else {
    state.folderCollapsedPaths.delete(key);
    state.folderExpandedPaths.add(key);
  }
  closeTrackMenu();
  renderList();
}

function normalizeTrackPathKey(path) {
  return typeof normalizeTrackId === 'function'
    ? normalizeTrackId(path)
    : String(path || '').replace(/\\/g, '/').toLowerCase();
}

async function addSelectedTracksToPlaylist() {
  const ids = [...selectedTrackIds()];
  if (!ids.length) return;

  const result = await addTracksToPlaylist(ids);
  if (result?.addedCount) {
    selectedTrackIds().clear();
    renderList();
    void autoplayAddedTrackIfIdle(result);
  }
}

async function autoplayAddedTrackIfIdle(result, { requirePlayerTab = false } = {}) {
  if (!result?.addedCount || !result.activePlaylistUpdated || !result.addedTrackIds?.length) return;
  if (requirePlayerTab && !document.getElementById('tab-player')?.classList.contains('active')) return;
  if (state.isLoadingTrack) return;

  const audio = el('audio-player');
  if (audio && !audio.paused) return;
  if (!result.wasQueueEmpty && result.wasTrackSelected && audio?.src) return;

  const addedIds = new Set(result.addedTrackIds.map(normalizeTrackPathKey));
  const index = state.queue.findIndex(track => addedIds.has(normalizeTrackPathKey(track.id)));
  if (index < 0) return;

  await loadTrack(index, true, { restorePosition: 0 });
}

function playlistOptions() {
  return state.playlists.map(playlist => ({
    id: playlist.id,
    name: playlist.name,
    count: playlist.trackIds.length
  }));
}

function libraryTracks() {
  return state.tracks.map(track => ({ ...track }));
}

async function addFilesToPlaylist(filePaths, playlistId) {
  const paths = (Array.isArray(filePaths) ? filePaths : [filePaths]).filter(Boolean);
  const playlist = state.playlists.find(item => item.id === playlistId);
  if (!playlist || !paths.length) {
    return { addedCount: 0, requestedCount: paths.length, foundCount: 0, playlistName: playlist?.name || '' };
  }

  await loadLibrary({ force: true });

  const wanted = new Set(paths.map(normalizeTrackPathKey));
  const trackIds = state.tracks
    .filter(track => wanted.has(normalizeTrackPathKey(track.path)) || wanted.has(normalizeTrackPathKey(track.id)))
    .map(track => track.id);

  const result = await addKnownTrackIdsToPlaylist(trackIds, playlistId, { silent: true });
  render();
  await autoplayAddedTrackIfIdle(result, { requirePlayerTab: true });
  return {
    ...result,
    requestedCount: paths.length,
    foundCount: trackIds.length
  };
}

function tracksByIds(trackIds) {
  const trackMap = new Map([...state.tracks, ...state.queue].map(track => [normalizeTrackPathKey(track.id), track]));
  const seen = new Set();
  return trackIds
    .map(trackId => trackMap.get(normalizeTrackPathKey(trackId)))
    .filter(track => {
      const key = normalizeTrackPathKey(track?.id);
      if (!track || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function selectedTracksDeleteDetail(tracks) {
  const names = tracks
    .slice(0, 8)
    .map(track => `- ${track.fileName || fileName(track.path)}`);
  if (tracks.length > names.length) names.push(`외 ${tracks.length - names.length}곡`);
  return [
    '이 작업은 선택한 실제 음악 파일을 삭제합니다. 삭제 후 되돌릴 수 없습니다.',
    '',
    ...names
  ].join('\n');
}

async function confirmRemoveTracks(tracks) {
  if (tracks.length === 1) return confirmRemoveTrack(tracks[0]);
  return Dialog.confirm({
    title: '선택한 음악 파일 삭제',
    message: `${tracks.length}곡을 삭제할까요?`,
    detail: selectedTracksDeleteDetail(tracks),
    confirmText: '삭제',
    danger: true
  });
}

function removeDeletedTracksFromState(deletedIds, preserveId = '') {
  const deletedSet = new Set(deletedIds.map(normalizeTrackPathKey));
  deletedSet.forEach(trackId => {
    state.metadataPromises.delete(trackId);
    state.streamInfoPromises.delete(trackId);
    if (state.thumbnailHydrationTrackIds instanceof Set) state.thumbnailHydrationTrackIds.delete(trackId);
    const cachedCover = state.listCoverObjectUrls instanceof Map ? state.listCoverObjectUrls.get(trackId) : null;
    if (cachedCover?.url) URL.revokeObjectURL(cachedCover.url);
    if (state.listCoverObjectUrls instanceof Map) state.listCoverObjectUrls.delete(trackId);
  });

  state.playlists = state.playlists.map(playlist => ({
    ...playlist,
    trackIds: playlist.trackIds.filter(trackId => !deletedSet.has(normalizeTrackPathKey(trackId)))
  }));
  state.tracks = state.tracks.filter(item => !deletedSet.has(normalizeTrackPathKey(item.id)));
  state.queue = sortTracks(playlistSourceTracks());
  state.queuePosition = preserveId
    ? state.queue.findIndex(item => normalizeTrackPathKey(item.id) === normalizeTrackPathKey(preserveId))
    : -1;
  if (state.queuePosition < 0 && preserveId && state.queue.length) state.queuePosition = 0;
  [...selectedTrackIds()].forEach(trackId => {
    if (deletedSet.has(normalizeTrackPathKey(trackId))) selectedTrackIds().delete(trackId);
  });
}

async function removeSelectedTrackFiles() {
  const tracks = tracksByIds([...selectedTrackIds()]);
  if (!tracks.length) return;
  if (!(await confirmRemoveTracks(tracks))) return;

  const audio = el('audio-player');
  const current = currentTrack();
  const deletingCurrent = tracks.some(track => normalizeTrackPathKey(track.id) === normalizeTrackPathKey(current?.id));
  const preserveId = deletingCurrent ? '' : current?.id || '';
  const deletedIds = [];
  const failures = [];

  try {
    if (deletingCurrent && audio) {
      state.trackLoadToken += 1;
      clearAudioSource(audio);
    }

    for (const track of tracks) {
      try {
        await Neutralino.filesystem.remove(track.path);
        deletedIds.push(track.id);
      } catch (e) {
        failures.push({ track, error: e });
      }
    }

    if (deletedIds.length) {
      removeDeletedTracksFromState(deletedIds, preserveId);
      if (deletingCurrent && deletedIds.some(trackId => normalizeTrackPathKey(trackId) === normalizeTrackPathKey(current?.id))) {
        savePlayerSettings({
          playerLastTrackId: '',
          playerLastTrackPath: '',
          playerLastPosition: 0,
          playerLastDuration: 0
        }, { immediate: true });
      }
      render();
      renderPlaylistDropdown();
      savePlaylists();
    }

    if (failures.length) {
      Toast.show(`${deletedIds.length}곡 삭제, ${failures.length}곡 실패했습니다.`, 'error', 7000);
      if (deletingCurrent && failures.some(({ track }) => normalizeTrackPathKey(track.id) === normalizeTrackPathKey(current?.id))) {
        void loadLibrary({ force: true });
      }
      renderList();
      return;
    }

    Toast.show(`${deletedIds.length}곡을 삭제하고 목록에서 제거했습니다.`, 'success', 4500);
  } catch (e) {
    Toast.show(`선택한 파일을 삭제하지 못했습니다: ${e.message || e}`, 'error', 7000);
    if (deletingCurrent) void loadLibrary({ force: true });
  }
}

function updateTrackPath(oldId, nextPath, oldTitle) {
  const nextId = normalizeTrackPathKey(nextPath);
  const nextFileName = fileName(nextPath);
  const nextExt = nextFileName.split('.').pop()?.toLowerCase() || '';
  const seen = new Set();

  [...state.tracks, ...state.queue].forEach(track => {
    if (!track || normalizeTrackPathKey(track.id) !== normalizeTrackPathKey(oldId) || seen.has(track)) return;
    seen.add(track);
    const usesFileTitle = !track.metadataLoaded || !track.title || track.title === oldTitle;
    track.id = nextId;
    track.path = nextPath;
    track.fileName = nextFileName;
    track.ext = nextExt;
    if (usesFileTitle) track.title = trackTitle(nextPath);
  });

  state.metadataPromises.delete(oldId);
  state.streamInfoPromises.delete(oldId);
  state.playlists = state.playlists.map(playlist => ({
    ...playlist,
    trackIds: playlist.trackIds.map(trackId => normalizeTrackPathKey(trackId) === normalizeTrackPathKey(oldId) ? nextId : normalizeTrackPathKey(trackId))
  }));
  savePlaylists();
  rebuildQueue(normalizeTrackPathKey(currentTrack()?.id) === normalizeTrackPathKey(oldId) ? nextId : currentTrack()?.id || nextId);
  return nextId;
}

async function renameTrackFile(trackId) {
  const track = trackById(trackId);
  if (!track) return;

  const oldFileName = track.fileName || fileName(track.path);
  const input = await Dialog.prompt({
    title: '음악 파일 이름 변경',
    message: '새 파일 이름을 입력하세요. 확장자는 자동으로 유지됩니다.',
    label: '파일 이름',
    value: oldFileName,
    confirmText: '변경',
    validate: value => {
      const normalized = normalizeRenameFileName(value, oldFileName);
      return normalized.ok ? { value: normalized.name } : normalized.message;
    }
  });
  if (input === null) return;

  const normalized = normalizeRenameFileName(input, oldFileName);
  if (!normalized.ok) {
    Toast.show(normalized.message, 'error', 5000);
    return;
  }

  const dir = directoryName(track.path);
  if (!dir) {
    Toast.show('파일 경로를 확인할 수 없습니다.', 'error', 5000);
    return;
  }

  const nextPath = joinPath(dir, normalized.name);
  if (nextPath.toLowerCase() === track.path.toLowerCase()) return;

  if (await pathExists(nextPath)) {
    Toast.show('같은 이름의 파일이 이미 있습니다.', 'error', 5000);
    return;
  }

  const audio = el('audio-player');
  const current = currentTrack();
  const oldId = track.id;
  const oldTitle = trackTitle(track.path);
  const wasCurrent = normalizeTrackPathKey(current?.id) === normalizeTrackPathKey(oldId);
  const wasPlaying = !!(wasCurrent && audio && !audio.paused);
  const position = wasCurrent ? Math.floor(displayCurrentTime()) : 0;

  try {
    if (wasCurrent && audio) clearAudioSource(audio);
    await Neutralino.filesystem.move(track.path, nextPath);
    const nextId = updateTrackPath(oldId, nextPath, oldTitle);
    const nextIndex = queueIndexByTrackId(nextId);

    if (wasCurrent && nextIndex >= 0) {
      await loadTrack(nextIndex, wasPlaying, { restorePosition: position });
    } else {
      render();
    }

    Toast.show('파일 이름을 변경했습니다.', 'success', 4000);
  } catch (e) {
    Toast.show(`파일 이름을 변경하지 못했습니다: ${e.message || e}`, 'error', 7000);
    if (wasCurrent) void loadLibrary({ force: true });
  }
}

async function confirmRemoveTrack(track) {
  return Dialog.confirm({
    title: '음악 파일 삭제',
    message: track.fileName || fileName(track.path),
    detail: '이 작업은 실제 음악 파일을 삭제합니다. 계속할까요?',
    confirmText: '삭제',
    danger: true
  });
}

async function removeTrackFile(trackId) {
  const track = trackById(trackId);
  if (!track) return;
  if (!(await confirmRemoveTrack(track))) return;

  const audio = el('audio-player');
  const current = currentTrack();
  const wasCurrent = normalizeTrackPathKey(current?.id) === normalizeTrackPathKey(track.id);
  const preserveId = wasCurrent ? '' : current?.id || '';

  try {
    if (wasCurrent && audio) clearAudioSource(audio);
    await Neutralino.filesystem.remove(track.path);

    state.metadataPromises.delete(track.id);
    state.streamInfoPromises.delete(track.id);
    state.playlists = state.playlists.map(playlist => ({
      ...playlist,
      trackIds: playlist.trackIds.filter(trackId => normalizeTrackPathKey(trackId) !== normalizeTrackPathKey(track.id))
    }));
    state.tracks = state.tracks.filter(item => normalizeTrackPathKey(item.id) !== normalizeTrackPathKey(track.id));
    state.queue = sortTracks(playlistSourceTracks());
    state.queuePosition = preserveId
      ? state.queue.findIndex(item => normalizeTrackPathKey(item.id) === normalizeTrackPathKey(preserveId))
      : -1;
    if (state.queuePosition < 0 && preserveId && state.queue.length) state.queuePosition = 0;

    if (wasCurrent) {
      savePlayerSettings({
        playerLastTrackId: '',
        playerLastTrackPath: '',
        playerLastPosition: 0,
        playerLastDuration: 0
      }, { immediate: true });
    }

    render();
    renderPlaylistDropdown();
    savePlaylists();
    Toast.show('파일을 삭제하고 목록에서 제거했습니다.', 'success', 4500);
  } catch (e) {
    Toast.show(`파일을 삭제하지 못했습니다: ${e.message || e}`, 'error', 7000);
    if (wasCurrent) void loadLibrary({ force: true });
  }
}


async function libraryPathCandidates() {
  const activePath = String(Settings.getActiveSavePath() || '').trim();
  return activePath ? [activePath] : [];
}


async function restoreLastTrackIfNeeded() {
  if (state.restoredLastTrack || !state.queue.length || state.sourceTrackId) return false;

  const settings = Settings.get();
  const savedId = normalizeTrackPathKey(settings.playerLastTrackId);
  const savedPath = normalizeTrackPathKey(settings.playerLastTrackPath);
  if (!savedId && !savedPath) return false;

  const index = state.queue.findIndex(track =>
    normalizeTrackPathKey(track.id) === savedId ||
    normalizeTrackPathKey(track.path) === savedPath
  );
  if (index < 0) return false;

  state.restoredLastTrack = true;
  state.queuePosition = index;
  state.restoringPosition = Math.max(0, Number(settings.playerLastPosition) || 0);
  state.restoredPreviewTime = state.restoringPosition;
  const track = state.queue[index];
  setPlayerLoading(true);
  const savedDuration = Number(settings.playerLastDuration) || 0;
  if (savedDuration > 0) {
    track.streamInfo = {
      ...(track.streamInfo || {}),
      duration: savedDuration,
      totalSize: Number(track.size) || 0,
      estimated: true
    };
  }
  try {
    await ensureTrackMetadata(track);
    if (/\.mp3$/i.test(track.path)) {
      try {
        await getMp3StreamInfo(track);
      } catch {
        if (!displayDuration(track) && state.restoringPosition > 0) {
          track.streamInfo = {
            ...(track.streamInfo || {}),
            duration: state.restoringPosition,
            totalSize: Number(track.size) || 0,
            estimated: true
          };
        }
      }
    }
    setCurrentText(track);
    renderList();
    updateProgress();
    updateControls();
  } finally {
    setPlayerLoading(false);
  }
  return true;
}

async function loadLibrary({ force = false } = {}) {
  const activePath = Settings.getActiveSavePath();
  setText('player-path', activePath ? `현재 저장 위치: ${activePath}` : '저장 위치가 설정되지 않았습니다.');

  const paths = await libraryPathCandidates();
  if (!paths.length) {
    state.tracks = [];
    state.queue = [];
    state.queuePosition = -1;
    render();
    setPlayerLoading(false);
    return;
  }

  if (!force && paths.includes(state.loadedPath) && state.tracks.length) {
    render();
    setPlayerLoading(false);
    return;
  }

  const currentId = currentTrack()?.id || '';
  setText('player-summary', `음악 파일을 불러오는 중… ${paths[0]}`);
  if (!currentId && !state.tracks.length) setPlayerLoading(true);

  try {
    let loadedPath = paths[0];
    let tracks = [];
    let lastError = null;

    for (const path of paths) {
      try {
        tracks = await scanAudioFiles(path);
        loadedPath = path;
        if (tracks.length) break;
      } catch (e) {
        lastError = e;
      }
    }

    if (!tracks.length && lastError) throw lastError;

    if (state.loadedPath && state.loadedPath.toLowerCase() !== loadedPath.toLowerCase()) {
      state.folderCollapsedPaths?.clear?.();
      state.folderExpandedPaths?.clear?.();
      state.folderScope = SCOPE_ALL;
      state.playScope = SCOPE_ALL;
    }
    state.tracks = mergeKnownTrackData(tracks);
    state.loadedPath = loadedPath;
    // Playlist concept removed: no folder reconciliation.
    rebuildQueue(currentId);
    render();
    void hydrateTrackDurations();
    if (!currentId) {
      await restoreLastTrackIfNeeded();
    }
    setText('player-path', loadedPath === activePath
      ? `현재 저장 위치: ${loadedPath}`
      : `음악 폴더: ${loadedPath}`);
    if (!state.tracks.length) {
      setText('player-summary', `음악 파일 0개 · 스캔 위치: ${loadedPath}`);
    }
  } catch (e) {
    state.tracks = [];
    state.queue = [];
    state.queuePosition = -1;
    render();
    setText('player-summary', `음악 파일을 불러오지 못했습니다 · ${paths[0]}`);
    Toast.show(`음악 파일을 불러오지 못했습니다: ${e.message || e}`, 'error', 6000);
  } finally {
    if (currentId || !state.queue.length || !state.restoredLastTrack) setPlayerLoading(false);
  }
}

async function loadTrack(index, shouldPlay = false, options = {}) {
  const track = state.queue[index];
  if (!track) return;

  const loadToken = ++state.trackLoadToken;
  const audio = el('audio-player');
  if (!audio) {
    Toast.show('오디오 플레이어를 초기화하지 못했습니다.', 'error', 5000);
    return;
  }
  state.queuePosition = index;
  state.isLoadingTrack = true;
  updateControls();
  setCurrentText(track);
  renderList();

  try {
    const restorePosition = Math.max(0, Number(options.restorePosition) || 0);
    if (restorePosition > 0) {
      state.restoredPreviewTime = restorePosition;
      updateProgress();
    }
    await ensureTrackMetadata(track);
    if (loadToken !== state.trackLoadToken) return;
    setCurrentText(track);
    renderList();
    clearAudioSource(audio);
    await loadTrackSource(audio, track, shouldPlay, { startTime: restorePosition });
    if (loadToken !== state.trackLoadToken) {
      clearAudioSource(audio);
      return;
    }
    if (restorePosition > 0) {
      const applyPosition = () => {
        const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
        audio.currentTime = duration ? Math.min(restorePosition, Math.max(0, duration - 1)) : restorePosition;
        state.restoredPreviewTime = null;
        updateProgress();
      };

      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        applyPosition();
      } else {
        audio.addEventListener('loadedmetadata', applyPosition, { once: true });
      }
    } else {
      state.restoredPreviewTime = null;
    }
    state.restoringPosition = null;

    if (options.persist !== false) {
      savePlayerSettings({
        playerLastTrackId: track.id,
        playerLastTrackPath: track.path,
        playerLastPosition: restorePosition || Math.floor(Number.isFinite(audio.currentTime) ? audio.currentTime : 0),
        playerLastDuration: displayDuration(track)
      }, { immediate: true });
    }
  } catch (e) {
    Toast.show(`재생할 수 없습니다: ${track.fileName}`, 'error', 6000);
  } finally {
    if (loadToken === state.trackLoadToken) {
      state.isLoadingTrack = false;
      updateControls();
      renderList();
    }
  }
}

async function playCurrent() {
  const audio = el('audio-player');
  const track = currentTrack();
  if (!audio) {
    Toast.show('오디오 플레이어를 초기화하지 못했습니다.', 'error', 5000);
    return;
  }
  if (!state.queue.length) {
    Toast.show('재생할 음악 파일이 없습니다.', 'warning');
    return;
  }

  if (state.queuePosition < 0) state.queuePosition = 0;
  if (!audio.src || state.sourceTrackId !== track?.id) {
    await loadTrack(state.queuePosition, true, {
      restorePosition: state.restoringPosition || 0
    });
    return;
  }

  try {
    await audio.play();
    updateControls();
  } catch {
    try {
      if (track) await loadTrackSource(audio, track, true);
    } catch {
      Toast.show('재생을 시작할 수 없습니다.', 'error');
    }
  }
}

function pause() {
  el('audio-player')?.pause();
  updateControls();
}

async function seekTo(time) {
  const audio = el('audio-player');
  const track = currentTrack();
  if (!audio || !track) return;

  const targetTime = Math.max(0, Number(time) || 0);
  const wasPlaying = !!audio.src && !audio.paused;
  const isMp3Track = /\.mp3$/i.test(track.path);
  const shouldOpenStream = isMp3Track && (!audio.src || state.sourceTrackId !== track.id || state.streamSession);
  savePlayerSettings({
    playerLastTrackId: track.id,
    playerLastTrackPath: track.path,
    playerLastPosition: Math.floor(targetTime),
    playerLastDuration: displayDuration(track)
  }, { immediate: true });

  if (shouldOpenStream) {
    state.isStreamSeeking = true;
    state.seekPreviewTime = targetTime;
    state.restoredPreviewTime = targetTime;
    state.restoringPosition = targetTime;
    updateProgress();

    try {
      if (audio.src || state.sourceTrackId) clearAudioSource(audio);
      await loadTrackSource(audio, track, wasPlaying, {
        startTime: targetTime,
        suppressStatus: true
      });
      state.restoredPreviewTime = null;
      state.restoringPosition = null;
      state.seekPreviewTime = null;
      updateProgress();
    } finally {
      state.isStreamSeeking = false;
      updateControls();
    }
    return;
  }

  audio.currentTime = targetTime;
  updateProgress();
}

function nextQueueIndex({ wrap = true } = {}) {
  const count = state.queue.length;
  if (!count) return -1;
  if (state.queuePosition < 0 || state.queuePosition >= count) return 0;
  if (state.queuePosition < count - 1) return state.queuePosition + 1;
  return wrap ? 0 : -1;
}

function previousQueueIndex({ wrap = true } = {}) {
  const count = state.queue.length;
  if (!count) return -1;
  if (state.queuePosition < 0 || state.queuePosition >= count) return wrap ? count - 1 : 0;
  if (state.queuePosition > 0) return state.queuePosition - 1;
  return wrap ? count - 1 : 0;
}

function hasNext() {
  return nextQueueIndex({ wrap: false }) >= 0;
}

async function next({ fromEnded = false } = {}) {
  if (!state.queue.length) return;
  const shouldWrap = !fromEnded || state.repeatMode === 'repeat-queue';
  const index = nextQueueIndex({ wrap: shouldWrap });
  if (index < 0) {
    pause();
    return;
  }
  await loadTrack(index, true);
}

async function previous() {
  if (!state.queue.length) return;
  const audio = el('audio-player');
  if (!audio) return;
  if (audio.currentTime > 3) {
    audio.currentTime = 0;
    return;
  }
  const prevIndex = previousQueueIndex();
  await loadTrack(prevIndex, true);
}

async function handleEnded() {
  const audio = el('audio-player');
  if (!audio) return;
  if (state.repeatMode === 'repeat-one') {
    const index = state.queuePosition;
    if (index < 0 || !state.queue[index]) return;

    state.seekPreviewTime = null;
    state.restoredPreviewTime = 0;
    state.restoringPosition = 0;

    const track = state.queue[index];
    savePlayerSettings({
      playerLastTrackId: track.id,
      playerLastTrackPath: track.path,
      playerLastPosition: 0,
      playerLastDuration: displayDuration(track)
    }, { immediate: true });

    try {
      await loadTrack(index, true, { restorePosition: 0 });
    } catch {
      Toast.show('현재 노래를 반복 재생할 수 없습니다.', 'error', 5000);
    }
    return;
  }

  if (state.repeatMode === 'stop-current') {
    pause();
    return;
  }

  if (state.repeatMode === 'play-through') {
    if (hasNext()) await next({ fromEnded: true });
    else pause();
    return;
  }

  await next({ fromEnded: true });
}

function setOrderMode(mode) {
  state.orderMode = mode;
  rebuildQueue();
  render();
  savePlayerSettings({ playerOrderMode: mode }, { immediate: true });
}

function setRepeatMode(mode) {
  state.repeatMode = mode;
  savePlayerSettings({ playerRepeatMode: mode }, { immediate: true });
}

function sortLabel() {
  return ({
    title: '제목순',
    duration: '재생시간순'
  })[state.sortKey] || '제목순';
}

function sortDirectionLabel() {
  return state.sortDirection === 'desc' ? '내림차순' : '오름차순';
}

function updateSortControls() {
  const select = el('player-sort-select');
  const button = el('player-sort-dir-btn');
  if (select) select.value = state.sortKey;
  if (button) {
    button.textContent = sortDirectionLabel();
    button.title = `${sortLabel()} ${sortDirectionLabel()}`;
    button.setAttribute('aria-label', `정렬 방향: ${sortDirectionLabel()}`);
  }
}

function applyListSort(nextKey = state.sortKey, nextDirection = state.sortDirection) {
  state.sortKey = nextKey;
  state.sortDirection = nextDirection;
  rebuildQueue();
  updateSortControls();
  render();
  if (state.sortKey === 'duration') void hydrateTrackDurations();
}

/* ── Folders ────────────────────────────────────────────── */

function musicRoot() {
  return String(state.loadedPath || Settings.getActiveSavePath() || '').trim();
}

function trackById(trackId) {
  const key = normalizeTrackPathKey(trackId);
  return state.tracks.find(track => normalizeTrackPathKey(track.id) === key)
    || state.queue.find(track => normalizeTrackPathKey(track.id) === key)
    || null;
}

function folderExpandedSet() {
  if (!(state.folderExpandedPaths instanceof Set)) {
    state.folderExpandedPaths = new Set(Array.isArray(state.folderExpandedPaths) ? state.folderExpandedPaths : []);
  }
  return state.folderExpandedPaths;
}

function saveFolderState() {
  savePlayerSettings({
    playerFolderScope: state.folderScope || '',
    playerPlayScope: state.playScope || '',
    playerFolderExpanded: [...folderExpandedSet()]
  });
}

function expandAncestors(scope) {
  if (!scope || scope === SCOPE_ROOT) return;
  const expanded = folderExpandedSet();
  let parent = parentFolder(scope);
  while (parent) {
    expanded.add(folderKey(parent));
    parent = parentFolder(parent);
  }
}

function setFolderScope(scope) {
  const next = scope === SCOPE_ROOT ? SCOPE_ROOT : normalizeFolderPath(scope);
  state.folderScope = next;
  state.searchQuery = '';
  const search = el('player-search');
  if (search) search.value = '';
  expandAncestors(next);
  closeTrackMenu();
  closeFolderMenu();
  saveFolderState();
  renderList();
  el('player-list')?.scrollTo?.({ top: 0 });
}

function toggleFolderExpanded(scope) {
  const key = folderKey(scope);
  if (!key) return;
  const expanded = folderExpandedSet();
  if (expanded.has(key)) expanded.delete(key);
  else expanded.add(key);
  saveFolderState();
  renderList();
}

/** Make the play queue follow the folder being browsed. */
function adoptViewAsPlayScope(preserveTrackId = '') {
  if (viewIsPlayScope() && state.queue.length) return;
  state.playScope = state.folderScope;
  rebuildQueue(preserveTrackId);
  saveFolderState();
}

async function playTrackById(trackId) {
  if (!trackId) return;
  adoptViewAsPlayScope(trackId);
  const index = queueIndexByTrackId(trackId);
  if (index < 0) return;
  await loadTrack(index, true);
}

async function playFolder(scope = state.folderScope) {
  if (!scopeMatchesView(scope)) setFolderScope(scope);
  state.playScope = state.folderScope;
  rebuildQueue('');
  saveFolderState();
  if (!state.queue.length) {
    Toast.show('이 폴더에는 재생할 음악이 없어요.', 'info');
    renderList();
    return;
  }
  await loadTrack(0, true, { restorePosition: 0 });
}

function scopeMatchesView(scope) {
  if (scope === SCOPE_ROOT || state.folderScope === SCOPE_ROOT) return scope === state.folderScope;
  return folderKey(scope) === folderKey(state.folderScope);
}

function folderPromptValidator(parent, { currentName = '' } = {}) {
  const tree = libraryTree();
  return value => {
    const message = validateFolderName(value);
    if (message) return message;
    const name = String(value).trim();
    if (currentName && name.toLocaleLowerCase() === currentName.toLocaleLowerCase() && name === currentName) return '';
    const target = joinFolder(parent, name);
    if (findFolderNode(tree, target) && folderKey(target) !== folderKey(joinFolder(parent, currentName))) {
      return '같은 이름의 폴더가 이미 있어요.';
    }
    return { value: name };
  };
}

/** Ask for a name and create the folder. Resolves to the new relative path or null. */
async function createFolder(parent = '') {
  const root = musicRoot();
  if (!root) {
    Toast.show('설정에서 음악 저장 폴더를 먼저 골라 주세요.', 'warning');
    return null;
  }
  const parentPath = parent === SCOPE_ROOT ? '' : normalizeFolderPath(parent);
  const name = await Dialog.prompt({
    kicker: '폴더',
    title: '새 폴더 만들기',
    message: parentPath ? `"${parentPath}" 안에 만들어요.` : '음악 폴더 바로 아래에 만들어요.',
    label: '폴더 이름',
    placeholder: '예: 드라이브, 운동할 때, 2024 발라드',
    confirmText: '만들기',
    validate: folderPromptValidator(parentPath)
  });
  if (name === null) return null;

  const relative = joinFolder(parentPath, name);
  const absolute = absoluteFolderPath(root, relative);
  try {
    await Neutralino.filesystem.createDirectory(absolute);
  } catch (e) {
    if (!(await pathExists(absolute))) {
      Toast.show(`폴더를 만들지 못했어요: ${e.message || e}`, 'error', 6000);
      return null;
    }
  }
  state.libraryDirs = [...(state.libraryDirs || []), absolute];
  expandAncestors(relative);
  if (parentPath) folderExpandedSet().add(folderKey(parentPath));
  saveFolderState();
  renderList();
  Toast.show(`"${name}" 폴더를 만들었어요.`, 'success', 3000);
  return relative;
}

async function directoryEntryNames(absoluteDir) {
  try {
    const entries = await Neutralino.filesystem.readDirectory(absoluteDir);
    return new Set((entries || [])
      .map(entry => String(entry.entry || fileName(entry.path || '')))
      .filter(name => name && name !== '.' && name !== '..')
      .map(name => name.toLocaleLowerCase()));
  } catch {
    return new Set();
  }
}

function rewriteTrackLocation(track, nextPath) {
  const oldId = track.id;
  const nextId = normalizeTrackPathKey(nextPath);
  const seen = new Set();
  [...state.tracks, ...state.queue].forEach(item => {
    if (!item || seen.has(item) || normalizeTrackPathKey(item.id) !== normalizeTrackPathKey(oldId)) return;
    seen.add(item);
    item.id = nextId;
    item.path = nextPath;
    item.fileName = fileName(nextPath);
  });
  const remapKey = map => {
    if (!(map instanceof Map) || !map.has(oldId)) return;
    map.set(nextId, map.get(oldId));
    map.delete(oldId);
  };
  remapKey(state.metadataPromises);
  remapKey(state.streamInfoPromises);
  if (state.listCoverObjectUrls instanceof Map) {
    const cached = state.listCoverObjectUrls.get(oldId);
    if (cached?.url) URL.revokeObjectURL(cached.url);
    state.listCoverObjectUrls.delete(oldId);
  }
  const selected = selectedTrackIds();
  if (selected.has(oldId)) {
    selected.delete(oldId);
    selected.add(nextId);
  }
  return nextId;
}

/**
 * Move tracks into a folder (relative to the music root). Files keep their
 * names; a clash gets " (2)" added. Playback of a moved current track resumes.
 */
async function moveTracksToFolder(trackIds, targetFolder, { quiet = false } = {}) {
  const root = musicRoot();
  const tracks = tracksByIds(trackIds);
  if (!root || !tracks.length) return { moved: 0, failed: 0 };

  const target = normalizeFolderPath(targetFolder);
  const targetAbs = absoluteFolderPath(root, target);
  const toMove = tracks.filter(track => !sameFolder(trackFolder(track, root), target));
  if (!toMove.length) {
    if (!quiet) Toast.show('이미 그 폴더에 있는 곡이에요.', 'info');
    return { moved: 0, failed: 0 };
  }

  try { await Neutralino.filesystem.createDirectory(targetAbs); } catch {}
  const taken = await directoryEntryNames(targetAbs);

  const audio = el('audio-player');
  const current = currentTrack();
  const currentId = current?.id || '';
  const movingCurrent = toMove.some(track => normalizeTrackPathKey(track.id) === normalizeTrackPathKey(currentId));
  const wasPlaying = !!(movingCurrent && audio && !audio.paused);
  const position = movingCurrent ? Math.floor(displayCurrentTime()) : 0;
  if (movingCurrent && audio) {
    state.trackLoadToken += 1;
    clearAudioSource(audio);
  }

  let moved = 0;
  const failures = [];
  let nextCurrentId = currentId;
  for (const track of toMove) {
    const name = uniqueFileName(track.fileName || fileName(track.path), taken);
    const nextPath = joinPath(targetAbs, name);
    try {
      await Neutralino.filesystem.move(track.path, nextPath);
      taken.add(name.toLocaleLowerCase());
      const wasCurrentTrack = normalizeTrackPathKey(track.id) === normalizeTrackPathKey(currentId);
      const nextId = rewriteTrackLocation(track, nextPath);
      if (wasCurrentTrack) nextCurrentId = nextId;
      moved += 1;
    } catch (e) {
      failures.push({ track, error: e });
    }
  }

  if (!(state.libraryDirs || []).some(dir => String(dir).toLowerCase() === targetAbs.toLowerCase())) {
    state.libraryDirs = [...(state.libraryDirs || []), targetAbs];
  }
  rebuildQueue(nextCurrentId);

  if (movingCurrent && nextCurrentId) {
    const index = queueIndexByTrackId(nextCurrentId);
    if (index >= 0) {
      await loadTrack(index, wasPlaying, { restorePosition: position });
    } else {
      savePlayerSettings({ playerLastTrackId: nextCurrentId, playerLastTrackPath: trackById(nextCurrentId)?.path || '' }, { immediate: true });
      render();
    }
  } else {
    render();
  }

  if (!quiet) {
    const where = target ? `"${target}"` : '음악 폴더 최상위';
    if (failures.length) {
      Toast.show(`${moved}곡을 ${where}로 옮겼고 ${failures.length}곡은 옮기지 못했어요.`, 'warning', 7000);
    } else {
      Toast.show(`${moved}곡을 ${where}로 옮겼어요.`, 'success', 3500);
    }
  }
  return { moved, failed: failures.length };
}

/** Folder picker: resolves to a relative folder path ('' = top level) or null. */
async function pickTargetFolder({ title = '폴더로 이동', message = '', exclude = null } = {}) {
  const tree = libraryTree();
  const NEW = '::new';
  const options = [
    { value: '::top', label: '내 음악 (최상위)' },
    ...flattenFolders(tree)
      .filter(folder => exclude === null || !sameFolder(folder.path, exclude))
      .map(folder => ({ value: folder.path, label: `${'　'.repeat(folder.depth)}${folder.name}  ·  ${folder.count}곡` })),
    { value: NEW, label: '＋ 새 폴더 만들기…' }
  ];
  const defaultValue = state.folderScope && state.folderScope !== SCOPE_ROOT ? state.folderScope : '::top';
  const choice = await Dialog.select({
    kicker: '폴더',
    title,
    message,
    label: '옮길 폴더',
    options,
    value: options.some(option => option.value === defaultValue) ? defaultValue : '::top',
    confirmText: '옮기기'
  });
  if (choice === null) return null;
  if (choice === NEW) {
    const parent = state.folderScope && state.folderScope !== SCOPE_ROOT ? state.folderScope : '';
    return createFolder(parent);
  }
  return choice === '::top' ? '' : choice;
}

async function moveSelectedTracks() {
  const ids = [...selectedTrackIds()];
  if (!ids.length) return;
  const target = await pickTargetFolder({ message: `선택한 ${ids.length}곡을 옮길 폴더를 고르세요.` });
  if (target === null) return;
  const result = await moveTracksToFolder(ids, target);
  if (result.moved) {
    selectedTrackIds().clear();
    renderList();
  }
}

async function moveTrackToFolder(trackId) {
  const track = trackById(trackId);
  if (!track) return;
  const target = await pickTargetFolder({ message: track.title || track.fileName });
  if (target === null) return;
  await moveTracksToFolder([track.id], target);
}

function closeFolderMenu() {
  state.folderMenuPath = null;
  el('player-folder-menu')?.classList.add('hidden');
}

function ensureFolderMenu() {
  let menu = el('player-folder-menu');
  if (menu) return menu;
  menu = document.createElement('div');
  menu.id = 'player-folder-menu';
  menu.className = 'player-track-menu hidden';
  menu.setAttribute('role', 'menu');
  [
    ['play', 'play', '이 폴더 재생'],
    ['new-child', 'folderPlus', '안에 새 폴더'],
    ['split-artist', 'split', '아티스트별로 나누기'],
    ['rename', 'edit', '이름 바꾸기'],
    ['open', 'open', '탐색기에서 열기'],
    ['delete', 'trash', '폴더 지우기']
  ].forEach(([action, iconName, label]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.folderMenuAction = action;
    button.setAttribute('role', 'menuitem');
    if (action === 'delete') button.className = 'danger';
    button.innerHTML = `${icon(iconName, { size: 16 })}<span>${label}</span>`;
    menu.appendChild(button);
  });
  menu.addEventListener('click', event => {
    const button = event.target.closest('button[data-folder-menu-action]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const path = state.folderMenuPath;
    const action = button.dataset.folderMenuAction;
    closeFolderMenu();
    if (path === null) return;
    if (action === 'play') void playFolder(path);
    else if (action === 'new-child') void createFolder(path);
    else if (action === 'split-artist') void splitFolderByArtist(path);
    else if (action === 'rename') void renameFolder(path);
    else if (action === 'open') void openFolderInExplorer(path);
    else if (action === 'delete') void deleteFolder(path);
  });
  document.body.appendChild(menu);
  return menu;
}

function positionMenu(menu, anchor) {
  menu.classList.remove('hidden');
  menu.style.visibility = 'hidden';
  const rect = anchor.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  const margin = 10;
  const width = menuRect.width || 190;
  const height = menuRect.height || 200;
  const left = Math.min(Math.max(margin, window.innerWidth - width - margin), Math.max(margin, rect.right - width));
  const below = rect.bottom + 6;
  const top = below + height > window.innerHeight - margin ? Math.max(margin, rect.top - height - 6) : below;
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.style.visibility = '';
}

function openFolderMenu(path, anchor) {
  closeTrackMenu();
  const menu = ensureFolderMenu();
  if (state.folderMenuPath === path && !menu.classList.contains('hidden')) {
    closeFolderMenu();
    return;
  }
  state.folderMenuPath = path;
  positionMenu(menu, anchor);
}

async function openFolderInExplorer(path) {
  const root = musicRoot();
  if (!root) return;
  try {
    await Neutralino.os.open(absoluteFolderPath(root, path === SCOPE_ROOT ? '' : path));
  } catch {
    Toast.show('폴더를 열 수 없어요.', 'error');
  }
}

async function renameFolder(path) {
  const root = musicRoot();
  const relative = normalizeFolderPath(path);
  if (!root || !relative) return;
  const parent = parentFolder(relative);
  const oldName = folderBaseName(relative);
  const name = await Dialog.prompt({
    kicker: '폴더',
    title: '폴더 이름 바꾸기',
    message: relative,
    label: '새 이름',
    value: oldName,
    confirmText: '바꾸기',
    validate: folderPromptValidator(parent, { currentName: oldName })
  });
  if (name === null || name === oldName) return;

  const nextRelative = joinFolder(parent, name);
  const fromAbs = absoluteFolderPath(root, relative);
  const toAbs = absoluteFolderPath(root, nextRelative);
  const audio = el('audio-player');
  const current = currentTrack();
  const currentInside = !!current && isInsideFolder(trackFolder(current, root), relative);
  const wasPlaying = !!(currentInside && audio && !audio.paused);
  const position = currentInside ? Math.floor(displayCurrentTime()) : 0;
  if (currentInside && audio) {
    state.trackLoadToken += 1;
    clearAudioSource(audio);
  }

  try {
    const caseOnly = fromAbs.toLowerCase() === toAbs.toLowerCase();
    if (caseOnly) {
      const temp = `${fromAbs}.__rename_${Date.now()}`;
      await Neutralino.filesystem.move(fromAbs, temp);
      await Neutralino.filesystem.move(temp, toAbs);
    } else {
      await Neutralino.filesystem.move(fromAbs, toAbs);
    }
  } catch (e) {
    Toast.show(`폴더 이름을 바꾸지 못했어요: ${e.message || e}`, 'error', 7000);
    if (currentInside) void loadLibrary({ force: true });
    return;
  }

  let nextCurrentId = current?.id || '';
  state.tracks.forEach(track => {
    const folder = trackFolder(track, root);
    if (!isInsideFolder(folder, relative)) return;
    const nextFolder = remapFolderPath(folder, relative, nextRelative);
    const nextPath = joinPath(absoluteFolderPath(root, nextFolder), track.fileName || fileName(track.path));
    const wasCurrent = current && track.id === current.id;
    const nextId = rewriteTrackLocation(track, nextPath);
    if (wasCurrent) nextCurrentId = nextId;
  });
  state.libraryDirs = (state.libraryDirs || []).map(dir => {
    const rel = relativeDirectory(dir, root);
    return rel && isInsideFolder(rel, relative) ? absoluteFolderPath(root, remapFolderPath(rel, relative, nextRelative)) : dir;
  });
  state.folderScope = remapFolderPath(state.folderScope, relative, nextRelative);
  state.playScope = remapFolderPath(state.playScope, relative, nextRelative);
  const expanded = folderExpandedSet();
  [...expanded].forEach(key => {
    const next = remapFolderPath(key, relative, nextRelative);
    if (folderKey(next) !== key) {
      expanded.delete(key);
      expanded.add(folderKey(next));
    }
  });
  saveFolderState();
  rebuildQueue(nextCurrentId);

  if (currentInside) {
    const index = queueIndexByTrackId(nextCurrentId);
    if (index >= 0) await loadTrack(index, wasPlaying, { restorePosition: position });
    else render();
  } else {
    render();
  }
  Toast.show(`폴더 이름을 "${name}"(으)로 바꿨어요.`, 'success', 3500);
}

/** Recursively list non-audio files and directories inside a directory. */
async function collectDirectoryContents(absoluteDir) {
  const result = { dirs: [], otherFiles: [] };
  async function visit(dir) {
    let entries = [];
    try {
      entries = await Neutralino.filesystem.readDirectory(dir);
    } catch {
      return;
    }
    for (const entry of entries || []) {
      const name = String(entry.entry || fileName(entry.path || ''));
      if (!name || name === '.' || name === '..') continue;
      const path = joinPath(dir, name);
      const type = String(entry.type || '').toUpperCase();
      if (type === 'DIRECTORY' || type === 'DIR') {
        result.dirs.push(path);
        await visit(path);
      } else if (!/\.(mp3|m4a|wav|ogg|opus|aac|flac)$/i.test(name)) {
        result.otherFiles.push(path);
      }
    }
  }
  await visit(absoluteDir);
  return result;
}

async function deleteFolder(path) {
  const root = musicRoot();
  const relative = normalizeFolderPath(path);
  if (!root || !relative) return;
  const absolute = absoluteFolderPath(root, relative);
  const inside = state.tracks.filter(track => isInsideFolder(trackFolder(track, root), relative));
  const parent = parentFolder(relative);
  const parentLabel = parent ? `"${parent}"` : '음악 폴더 최상위';

  const contents = await collectDirectoryContents(absolute);
  if (contents.otherFiles.length) {
    await Dialog.confirm({
      kicker: '폴더',
      title: '이 폴더는 지울 수 없어요',
      message: `"${relative}" 안에 음악이 아닌 파일이 ${contents.otherFiles.length}개 있어요.`,
      detail: '다른 파일을 잃지 않도록 음악 파일만 정리해요. 탐색기에서 직접 확인한 뒤 지워 주세요.',
      confirmText: '확인',
      cancelText: '닫기'
    });
    return;
  }

  const ok = await Dialog.confirm({
    kicker: '폴더',
    title: '폴더 지우기',
    message: `"${relative}" 폴더를 지울까요?`,
    detail: inside.length
      ? `안에 있는 ${inside.length}곡은 지우지 않고 ${parentLabel}로 옮겨요.`
      : '빈 폴더예요. 음악 파일은 지워지지 않아요.',
    confirmText: '폴더 지우기',
    danger: true
  });
  if (!ok) return;

  if (inside.length) {
    const result = await moveTracksToFolder(inside.map(track => track.id), parent, { quiet: true });
    if (result.failed) {
      Toast.show(`${result.failed}곡을 옮기지 못해 폴더를 남겨 뒀어요.`, 'error', 7000);
      return;
    }
  }

  const again = await collectDirectoryContents(absolute);
  if (again.otherFiles.length) {
    Toast.show('폴더 안에 다른 파일이 있어서 지우지 않았어요.', 'warning', 6000);
    return;
  }
  const hasAudioLeft = state.tracks.some(track => isInsideFolder(trackFolder(track, root), relative));
  if (hasAudioLeft) {
    Toast.show('폴더 안에 옮기지 못한 곡이 있어서 지우지 않았어요.', 'warning', 6000);
    return;
  }

  try {
    await Neutralino.filesystem.remove(absolute);
  } catch (e) {
    Toast.show(`폴더를 지우지 못했어요: ${e.message || e}`, 'error', 7000);
    return;
  }

  const removedKey = folderKey(relative);
  state.libraryDirs = (state.libraryDirs || []).filter(dir => {
    const rel = relativeDirectory(dir, root);
    return !(rel && (folderKey(rel) === removedKey || folderKey(rel).startsWith(`${removedKey}\\`)));
  });
  if (state.folderScope !== SCOPE_ROOT && isInsideFolder(state.folderScope || '::none', relative)) state.folderScope = parent;
  if (state.playScope !== SCOPE_ROOT && isInsideFolder(state.playScope || '::none', relative)) {
    state.playScope = parent;
    rebuildQueue(currentTrack()?.id || '');
  }
  saveFolderState();
  render();
  Toast.show(inside.length ? `폴더를 지우고 ${inside.length}곡은 ${parentLabel}로 옮겼어요.` : '폴더를 지웠어요.', 'success', 4000);
}

async function splitFolderByArtist(path) {
  const root = musicRoot();
  const relative = path === SCOPE_ROOT ? '' : normalizeFolderPath(path);
  if (!root) return;
  const direct = state.tracks.filter(track => sameFolder(trackFolder(track, root), relative));
  if (!direct.length) {
    Toast.show('이 폴더 바로 안에는 나눌 곡이 없어요.', 'info');
    return;
  }

  setText('player-summary', `아티스트 정보를 읽는 중… (${direct.length}곡)`);
  const queue = [...direct];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const track = queue.shift();
      try { await ensureTrackMetadata(track); } catch {}
    }
  }));

  const plan = planSplitByArtist(direct, relative, root);
  const covered = plan.reduce((sum, group) => sum + group.tracks.length, 0);
  if (!plan.length) {
    renderList();
    Toast.show('아티스트 정보가 있는 곡이 없어서 나누지 못했어요.', 'info', 5000);
    return;
  }

  const lines = plan.slice(0, 10).map(group => `• ${group.name} — ${group.tracks.length}곡`);
  if (plan.length > 10) lines.push(`• 외 ${plan.length - 10}개 폴더`);
  if (covered < direct.length) lines.push('', `아티스트 정보가 없는 ${direct.length - covered}곡은 그대로 둬요.`);

  const ok = await Dialog.confirm({
    kicker: '자동 정리',
    title: '아티스트별로 나누기',
    message: `${covered}곡을 ${plan.length}개 폴더로 나눠 옮길까요?`,
    detail: lines.join('\n'),
    confirmText: '나누기'
  });
  if (!ok) {
    renderList();
    return;
  }

  let moved = 0;
  let failed = 0;
  for (const group of plan) {
    const result = await moveTracksToFolder(group.tracks.map(track => track.id), group.folder, { quiet: true });
    moved += result.moved;
    failed += result.failed;
  }
  if (relative) folderExpandedSet().add(folderKey(relative));
  saveFolderState();
  render();
  Toast.show(failed
    ? `${moved}곡을 나눴고 ${failed}곡은 옮기지 못했어요.`
    : `${moved}곡을 ${plan.length}개 아티스트 폴더로 나눴어요.`, failed ? 'warning' : 'success', 5000);
}

/* ── Drag and drop: tracks onto folders ─────────────────── */

const TRACK_DRAG_TYPE = 'application/x-ytmp3-tracks';

function installTrackDragAndDrop() {
  const tab = el('tab-player');
  if (!tab) return;

  tab.addEventListener('dragstart', event => {
    const item = event.target.closest?.('.player-track');
    if (!item || !event.dataTransfer) return;
    const id = item.dataset.trackId || '';
    const selected = selectedTrackIds();
    const ids = selected.has(id) ? [...selected] : [id];
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(TRACK_DRAG_TYPE, JSON.stringify(ids));
    event.dataTransfer.setData('text/plain', `${ids.length}곡`);
    document.body.classList.add('is-dragging-tracks');
    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost';
    ghost.textContent = ids.length > 1 ? `${ids.length}곡 옮기기` : (trackById(id)?.title || '1곡 옮기기');
    document.body.appendChild(ghost);
    event.dataTransfer.setDragImage(ghost, 16, 16);
    setTimeout(() => ghost.remove(), 0);
  });

  tab.addEventListener('dragend', () => {
    document.body.classList.remove('is-dragging-tracks');
    tab.querySelectorAll('.is-drop-target').forEach(node => node.classList.remove('is-drop-target'));
  });

  tab.addEventListener('dragover', event => {
    const target = event.target.closest?.('[data-drop-folder]');
    if (!target || !event.dataTransfer?.types?.includes(TRACK_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    tab.querySelectorAll('.is-drop-target').forEach(node => {
      if (node !== target) node.classList.remove('is-drop-target');
    });
    target.classList.add('is-drop-target');
  });

  tab.addEventListener('dragleave', event => {
    const target = event.target.closest?.('[data-drop-folder]');
    if (target && !target.contains(event.relatedTarget)) target.classList.remove('is-drop-target');
  });

  tab.addEventListener('drop', event => {
    const target = event.target.closest?.('[data-drop-folder]');
    if (!target) return;
    const raw = event.dataTransfer?.getData(TRACK_DRAG_TYPE);
    if (!raw) return;
    event.preventDefault();
    target.classList.remove('is-drop-target');
    document.body.classList.remove('is-dragging-tracks');
    let ids = [];
    try { ids = JSON.parse(raw); } catch {}
    if (!Array.isArray(ids) || !ids.length) return;
    void moveTracksToFolder(ids, target.dataset.dropFolder || '').then(result => {
      if (result.moved) {
        ids.forEach(id => selectedTrackIds().delete(id));
        renderList();
      }
    });
  });
}

/** Options for the converter's "save to folder" select. */
function folderOptions() {
  const tree = libraryTree();
  return flattenFolders(tree).map(folder => ({
    value: folder.path,
    label: `${'　'.repeat(folder.depth)}${folder.name}`,
    count: folder.count
  }));
}

async function ensureLibraryLoaded() {
  if (!state.loadedPath) await loadLibrary({ force: true });
}


function invalidate() {
  const activePath = String(Settings.getActiveSavePath() || '').trim();
  const loadedPath = String(state.loadedPath || '').trim();
  const pathChanged = !!loadedPath && !!activePath && loadedPath.toLowerCase() !== activePath.toLowerCase();

  if (pathChanged) {
    const audio = el('audio-player');
    if (audio) clearAudioSource(audio);
    state.tracks = [];
    state.queue = [];
    state.queuePosition = -1;
    state.restoredLastTrack = false;
    state.restoredPreviewTime = null;
    state.seekPreviewTime = null;
    state.folderCollapsedPaths?.clear?.();
    state.folderExpandedPaths?.clear?.();
    state.folderScope = SCOPE_ALL;
    state.playScope = SCOPE_ALL;
    state.libraryDirs = [];
    setText('player-path', `현재 저장 위치: ${activePath}`);
    setText('player-summary', `음악 파일을 불러오는 중… ${activePath}`);
    render();
  }

  state.loadedPath = '';
  if (document.getElementById('tab-player')?.classList.contains('active')) {
    void loadLibrary({ force: true });
  }
}

function init() {
  if (state.initialized) return;
  state.initialized = true;

  const audio = el('audio-player');
  const volume = el('player-volume');
  applySavedPlayerSettings();
  volume?.addEventListener('input', () => {
    volume.style.setProperty('--fill', `${Math.round((Number(volume.value) || 0) * 100)}%`);
  });
  if (audio) {
    audio.volume = Number.isFinite(Number(volume?.value)) ? Number(volume.value) : 0.9;
    audio.addEventListener('timeupdate', updateProgress);
    audio.addEventListener('loadedmetadata', updateProgress);
    audio.addEventListener('play', updateControls);
    audio.addEventListener('pause', () => {
      const track = currentTrack();
      if (track) {
        savePlayerSettings({
          playerLastTrackId: track.id,
          playerLastTrackPath: track.path,
          playerLastPosition: Math.floor(Number.isFinite(audio.currentTime) ? audio.currentTime : 0),
          playerLastDuration: displayDuration(track)
        }, { immediate: true });
      }
      updateControls();
    });
    audio.addEventListener('ended', () => void handleEnded());
    audio.addEventListener('error', () => {
      if (state.isLoadingTrack) return;
      const track = currentTrack();
      if (track) Toast.show(`재생 중 오류가 발생했습니다: ${track.fileName}`, 'error', 5000);
    });
  }

  el('player-refresh-btn')?.addEventListener('click', () => void loadLibrary({ force: true }));
  el('player-open-folder-btn')?.addEventListener('click', () => {
    const path = Settings.getActiveSavePath();
    if (path) void Neutralino.os.open(path);
  });
  el('player-play-btn')?.addEventListener('click', () => {
    if (!audio || audio.paused) void playCurrent();
    else pause();
  });
  el('player-prev-btn')?.addEventListener('click', () => void previous());
  el('player-next-btn')?.addEventListener('click', () => void next());
  el('player-order-select')?.addEventListener('change', e => setOrderMode(e.target.value));
  el('player-repeat-select')?.addEventListener('change', e => setRepeatMode(e.target.value));
  el('player-sort-select')?.addEventListener('change', e => applyListSort(e.target.value, state.sortDirection));
  el('player-sort-dir-btn')?.addEventListener('click', () => {
    applyListSort(state.sortKey, state.sortDirection === 'desc' ? 'asc' : 'desc');
  });
  el('player-playlist-btn')?.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    closeTrackMenu();
    togglePlaylistMenu();
  });
  el('player-playlist-menu')?.addEventListener('click', e => {
    const target = e.target.closest('button[data-playlist-action]');
    if (!target) return;

    e.preventDefault();
    e.stopPropagation();
    closeTrackMenu();

    const action = target.dataset.playlistAction;
    const playlistId = target.dataset.playlistId || '';

    if (action === 'create') {
      closePlaylistMenu();
      void createPlaylist();
      return;
    }

    if (action === 'select') {
      setActivePlaylist(playlistId || 'all');
      return;
    }

    if (action === 'toggle-actions') {
      togglePlaylistActionMenu(playlistId);
      return;
    }

    if (action === 'rename') {
      void renamePlaylist(playlistId);
      return;
    }

    if (action === 'delete') {
      void deletePlaylist(playlistId);
    }
  });
  volume?.addEventListener('input', e => {
    const value = Number(e.target.value);
    if (audio) audio.volume = value;
    savePlayerSettings({ playerVolume: value });
  });
  volume?.addEventListener('change', e => {
    savePlayerSettings({ playerVolume: Number(e.target.value) }, { immediate: true });
  });
  el('player-seek')?.addEventListener('input', e => {
    state.isSeeking = true;
    const duration = displayDuration();
    if (duration) {
      setText('player-current-time', formatTime((Number(e.target.value) / 100) * duration));
    }
  });
  el('player-seek')?.addEventListener('change', e => {
    const duration = displayDuration();
    if (audio && duration) {
      const targetTime = (Number(e.target.value) / 100) * duration;
      state.seekPreviewTime = targetTime;
      updateProgress();
      const track = currentTrack();
      if (track) {
        savePlayerSettings({
          playerLastTrackId: track.id,
          playerLastTrackPath: track.path,
          playerLastPosition: Math.floor(targetTime),
          playerLastDuration: duration
        }, { immediate: true });
      }
      void seekTo(targetTime)
        .catch(() => {
          Toast.show('재생 위치를 이동할 수 없습니다.', 'error', 4000);
        })
        .finally(() => {
          state.isSeeking = false;
          state.seekPreviewTime = null;
          updateProgress();
        });
      return;
    }
    state.isSeeking = false;
  });
  const listDom = ensureListDom().list;
  el('tab-player')?.addEventListener('change', e => {
    const selectAll = e.target.closest('[data-player-selection-action="toggle-all"]');
    if (selectAll) {
      setVisibleTrackSelection(selectAll.checked);
      return;
    }

    const checkbox = e.target.closest('input[data-player-action="select-track"]');
    if (checkbox) {
      toggleTrackSelection(checkbox.dataset.trackId || '', checkbox.checked);
    }
  });
  el('tab-player')?.addEventListener('click', e => {
    const actionButton = e.target.closest('button[data-player-selection-action]');
    if (!actionButton) return;

    e.preventDefault();
    e.stopPropagation();
    const action = actionButton.dataset.playerSelectionAction;
    if (action === 'add-selected') {
      void addSelectedTracksToPlaylist();
    } else if (action === 'move-selected') {
      void moveSelectedTracks();
    } else if (action === 'delete-selected') {
      void removeSelectedTrackFiles();
    } else if (action === 'clear') {
      clearTrackSelection();
    }
  });
  el('tab-player')?.addEventListener('click', e => {
    const toggle = e.target.closest('[data-folder-toggle]');
    if (toggle) {
      e.preventDefault();
      e.stopPropagation();
      toggleFolderExpanded(toggle.dataset.folderToggle || '');
      return;
    }

    const menuButton = e.target.closest('button[data-folder-menu]');
    if (menuButton) {
      e.preventDefault();
      e.stopPropagation();
      openFolderMenu(menuButton.dataset.folderMenu || '', menuButton);
      return;
    }

    const scopeButton = e.target.closest('button[data-folder-scope]');
    if (scopeButton) {
      e.preventDefault();
      setFolderScope(scopeButton.dataset.folderScope || '');
      return;
    }

    if (e.target.closest('#folder-new-btn')) {
      e.preventDefault();
      const parent = state.folderScope && state.folderScope !== SCOPE_ROOT ? state.folderScope : '';
      void createFolder(parent);
      return;
    }

    if (e.target.closest('#player-play-scope-btn')) {
      e.preventDefault();
      void playFolder(state.folderScope);
    }
  });
  el('player-folder-tree')?.addEventListener('contextmenu', e => {
    const row = e.target.closest('.folder-item');
    const more = row?.querySelector('button[data-folder-menu]');
    if (!more) return;
    e.preventDefault();
    openFolderMenu(more.dataset.folderMenu || '', more);
  });
  listDom?.addEventListener('contextmenu', e => {
    const item = e.target.closest('.player-track');
    const more = item?.querySelector('button[data-player-action="menu"]');
    if (!more) return;
    e.preventDefault();
    openTrackMenu(more.dataset.trackId || '', more);
  });
  installTrackDragAndDrop();
  listDom?.addEventListener('click', e => {
    if (e.target.closest('.player-track-select')) {
      e.stopPropagation();
      return;
    }

    const folderButton = e.target.closest('button[data-player-action="toggle-folder"]');
    if (folderButton) {
      e.preventDefault();
      e.stopPropagation();
      toggleMusicFolder(folderButton.dataset.folderPath || '', folderButton.getAttribute('aria-expanded') === 'true');
      return;
    }

    const menuButton = e.target.closest('button[data-player-action="menu"]');
    if (menuButton) {
      e.preventDefault();
      e.stopPropagation();
      const trackId = menuButton.dataset.trackId || '';
      if (state.openMenuTrackId === trackId) {
        closeTrackMenu();
      } else {
        openTrackMenu(trackId, menuButton);
      }
      return;
    }

    const item = e.target.closest('.player-track');
    if (!item) return;
    closeTrackMenu();
    void playTrackById(item.dataset.trackId || '');
  });
  listDom?.addEventListener('keydown', e => {
    if (e.target.closest('button, input, label')) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const item = e.target.closest('.player-track');
    if (!item) return;
    e.preventDefault();
    closeTrackMenu();
    void playTrackById(item.dataset.trackId || '');
  });
  listDom?.addEventListener('scroll', closeTrackMenu);
  el('player-folder-tree')?.addEventListener('scroll', closeFolderMenu);
  document.addEventListener('click', e => {
    if (e.target.closest('#player-folder-menu') || e.target.closest('[data-folder-menu]')) return;
    closeFolderMenu();
    if (e.target.closest('#player-track-context-menu') || e.target.closest('.player-track-more')) return;
    if (e.target.closest('#player-playlist-menu') || e.target.closest('#player-playlist-btn')) return;
    closeTrackMenu();
    closePlaylistMenu();
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    closeTrackMenu();
    closeFolderMenu();
  });
  window.addEventListener('resize', () => {
    closeTrackMenu();
    closeFolderMenu();
    closePlaylistMenu();
  });
  el('player-search')?.addEventListener('input', e => {
    state.searchQuery = String(e.target.value || '');
    closeTrackMenu();
    renderList();
  });

  render();
}


export function createPlayer(dependencies = {}) {
  Settings = dependencies.Settings;
  Neutralino = dependencies.Neutralino;
  Toast = dependencies.Toast || Toast;

  ({
    joinPath,
    fileTime,
    fileName,
    normalizeTrackId,
    trackTitle,
    directoryName,
    normalizeRenameFileName,
    validateFileName,
    pathExists,
    formatBytes,
    sortTracks,
    sortTracksForView,
    rebuildQueue,
    mergeKnownTrackData,
    currentTrack,
    queueIndexByTrackId,
    scanAudioFiles
  } = createTrackList({ state, Neutralino, playlistSourceTracks, displayDuration }));

  ({
    getMp3StreamInfo,
    findFrameOffsetNear,
    ensureTrackMetadata,
    metadataLine,
    metadataPairs,
    ensureTrackDuration
  } = createMetadata({ state, Neutralino, Settings, savePlayerSettings, fileTime, displayDuration }));

  ({ clearAudioSource, loadTrackSource } = createAudioStream({
    state,
    Neutralino,
    setText,
    fileName,
    fileTime,
    getMp3StreamInfo,
    findFrameOffsetNear
  }));

  configurePlaylist({
    Toast,
    Settings,
    Neutralino,
    savePlayerSettings,
    sortTracks,
    clearAudioSource,
    currentTrack,
    hydrateTrackDurations,
    joinPath,
    directoryName,
    fileName,
    pathExists,
    validateFileName,
    Dialog
  });

  configurePlayerUi({
    currentTrack,
    displayDuration,
    displayCurrentTime,
    formatTime,
    formatBytes,
    metadataLine,
    metadataPairs,
    ensureTrackMetadata,
    savePlayerSettings,
    rebuildQueue,
    sortTracksForView,
    activePlaylist,
    activePlaylistName,
    playlistSourceTracks,
    renderPlaylistDropdown,
    sortLabel,
    sortDirectionLabel
  });

  return {
    init,
    loadLibrary,
    invalidate,
    playlistOptions,
    addFilesToPlaylist,
    libraryTracks,
    folderOptions,
    createFolder,
    ensureLibraryLoaded,
    musicRoot
  };
}
