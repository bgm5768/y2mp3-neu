/**
 * resources/js/ui/icons.js
 * Inline SVG icons (stroke icons, 24px grid, currentColor).
 */

const paths = {
  play: '<path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.6-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/>',
  prev: '<path d="M18 6.2v11.6a.8.8 0 0 1-1.25.66L8.6 12.66a.8.8 0 0 1 0-1.32l8.15-5.8A.8.8 0 0 1 18 6.2Z" fill="currentColor" stroke="none"/><rect x="5.5" y="5.5" width="2.4" height="13" rx="1" fill="currentColor" stroke="none"/>',
  next: '<path d="M6 6.2v11.6a.8.8 0 0 0 1.25.66l8.15-5.8a.8.8 0 0 0 0-1.32L7.25 5.54A.8.8 0 0 0 6 6.2Z" fill="currentColor" stroke="none"/><rect x="16.1" y="5.5" width="2.4" height="13" rx="1" fill="currentColor" stroke="none"/>',
  folder: '<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.6a2 2 0 0 1 1.5.68l1.1 1.27a2 2 0 0 0 1.5.68h5.3a2 2 0 0 1 2 2v7.37a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/>',
  folderPlus: '<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.6a2 2 0 0 1 1.5.68l1.1 1.27a2 2 0 0 0 1.5.68h5.3a2 2 0 0 1 2 2v7.37a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/><path d="M12 11v5M9.5 13.5h5"/>',
  folderMove: '<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.6a2 2 0 0 1 1.5.68l1.1 1.27a2 2 0 0 0 1.5.68h5.3a2 2 0 0 1 2 2v7.37a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z"/><path d="M9 13.5h6M13 11.5l2 2-2 2"/>',
  library: '<path d="M5 4.5v15M9.5 4.5v15"/><path d="m14 5.2 3.9-1 3.6 14.5-3.9 1Z"/>',
  music: '<path d="M9 18V6.2a1 1 0 0 1 .78-.98l9-2A1 1 0 0 1 20 4.2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M5 19.5h14"/>',
  sparkle: '<path d="M12 3.5l1.7 4.6a2 2 0 0 0 1.2 1.2l4.6 1.7-4.6 1.7a2 2 0 0 0-1.2 1.2L12 18.5l-1.7-4.6a2 2 0 0 0-1.2-1.2L4.5 11l4.6-1.7a2 2 0 0 0 1.2-1.2Z"/><path d="M19 3.5v3M17.5 5h3"/>',
  code: '<path d="m8.5 7.5-4.5 4.5 4.5 4.5M15.5 7.5l4.5 4.5-4.5 4.5M13.5 5l-3 14"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.5-2-3.4-2.3.9a7.5 7.5 0 0 0-2.6-1.5L14 2.5h-4l-.5 2.5a7.5 7.5 0 0 0-2.6 1.5l-2.3-.9-2 3.4 2 1.5a7.6 7.6 0 0 0 0 3l-2 1.5 2 3.4 2.3-.9a7.5 7.5 0 0 0 2.6 1.5l.5 2.5h4l.5-2.5a7.5 7.5 0 0 0 2.6-1.5l2.3.9 2-3.4Z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  more: '<circle cx="12" cy="5.5" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="18.5" r="1.4" fill="currentColor" stroke="none"/>',
  chevron: '<path d="m9.5 6 6 6-6 6"/>',
  sort: '<path d="M7.5 5v14M4.5 16l3 3 3-3M16.5 19V5M13.5 8l3-3 3 3"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>',
  open: '<path d="M14 4.5h5.5V10M19.5 4.5 11 13"/><path d="M18 14v4a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 5 18V8a1.5 1.5 0 0 1 1.5-1.5H10"/>',
  volume: '<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3Z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  paste: '<rect x="6" y="5" width="12" height="15.5" rx="2"/><path d="M9.5 5V4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1"/><path d="M9.5 11h5M9.5 14.5h3.5"/>',
  split: '<path d="M4 6.5h5l6 11h5M4 17.5h5l2-3.7M15 6.5h5M17.5 4l2.5 2.5-2.5 2.5M17.5 15l2.5 2.5-2.5 2.5"/>',
  trash: '<path d="M5 7h14M10 4h4M7 7l.8 11.2A2 2 0 0 0 9.8 20h4.4a2 2 0 0 0 2-1.8L17 7"/>',
  edit: '<path d="M14.5 5.5l4 4L9 19H5v-4Z"/><path d="m12.5 7.5 4 4"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  shuffle: '<path d="M4 7h3.5c2 0 3 1 4.2 3l1.6 3c1.2 2 2.2 3 4.2 3H20M17 13.5l3 2.5-3 2.5M4 17h3.5c1.3 0 2.2-.4 3-1.3M13.5 8.3c.8-.9 1.7-1.3 3-1.3H20M17 4.5 20 7l-3 2.5"/>',
  repeat: '<path d="M5 11V9.5A2.5 2.5 0 0 1 7.5 7H19M16 4l3 3-3 3M19 13v1.5a2.5 2.5 0 0 1-2.5 2.5H5M8 20l-3-3 3-3"/>'
};

export function icon(name, { size = 18, className = '' } = {}) {
  const body = paths[name] || '';
  return `<svg class="icon ${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

/** Replace every <i data-icon="name"></i> placeholder in the document with its SVG. */
export function hydrateIcons(root = document) {
  root.querySelectorAll('i[data-icon]').forEach(node => {
    const size = Number(node.dataset.iconSize) || 18;
    const wrapper = document.createElement('span');
    wrapper.className = `icon-wrap ${node.className || ''}`.trim();
    wrapper.setAttribute('aria-hidden', 'true');
    wrapper.innerHTML = icon(node.dataset.icon, { size });
    node.replaceWith(wrapper);
  });
}
