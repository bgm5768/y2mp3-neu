/**
 * resources/js/player/player-state.js
 * Shared player state. Playlist code imports this object instead of owning state.
 */

export const playerState = {
  initialized: false,
  loadedPath: '',
  tracks: [],
  queue: [],
  queuePosition: -1,
  searchQuery: '',
  selectedTrackIds: new Set(),
  sortKey: 'title',
  sortDirection: 'asc',
  activePlaylistId: 'all',
  playlists: [],
  folderCollapsedPaths: new Set(),
  folderExpandedPaths: new Set(),
  // Folder view: folderScope is the folder being browsed, playScope the folder
  // the play queue was built from. '' = all music, '::root' = files in the root.
  folderScope: '',
  playScope: '',
  libraryDirs: [],
  folderMenuPath: null,
  sortMetricLoading: false,
  durationHydrationToken: 0,
  orderMode: 'normal',
  repeatMode: 'stop-current',
  objectUrl: '',
  coverObjectUrl: '',
  coverTrackId: '',
  listCoverObjectUrls: new Map(),
  thumbnailHydrationTrackIds: new Set(),
  sourceTrackId: '',
  streamSession: null,
  streamInfoPromises: new Map(),
  isLoadingTrack: false,
  isSeeking: false,
  isStreamSeeking: false,
  seekPreviewTime: null,
  restoredPreviewTime: null,
  metadataPromises: new Map(),
  lastSavedPositionAt: 0,
  saveTimer: null,
  pendingSave: {},
  restoredLastTrack: false,
  restoringPosition: null,
  openMenuTrackId: '',
  trackLoadToken: 0
};
