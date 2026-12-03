const paths = {
  home: '<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2z"/>',
  book: '<path d="M12 6v14M3 5a2 2 0 0 1 2-2h2a5 5 0 0 1 5 3 5 5 0 0 1 5-3h2a2 2 0 0 1 2 2v13h-4a5 5 0 0 0-5 2 5 5 0 0 0-5-2H3z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4m-3-12a4 4 0 0 1 0 8"/><circle cx="9" cy="7" r="4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18m-13 5h2m4 0h2m-8 3h2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  attendance: '<path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2"/><rect x="8" y="2" width="8" height="5" rx="1.5"/><path d="m8 14 2.5 2.5L16 11"/>',
  shield: '<path d="M12 22S4 18 4 11V5l8-3 8 3v6c0 7-8 11-8 11z"/><path d="m9 12 2 2 4-4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="m10 2-.5 2.2-2 .9L5.4 4 4 5.4l1.1 2.1-.9 2L2 10v4l2.2.5.9 2L4 18.6 5.4 20l2.1-1.1 2 .9.5 2.2h4l.5-2.2 2-.9 2.1 1.1 1.4-1.4-1.1-2.1.9-2 2.2-.5v-4l-2.2-.5-.9-2L20 5.4 18.6 4l-2.1 1.1-2-.9L14 2z"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  late: '<circle cx="12" cy="12" r="6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  cross: '<path d="M10 3h4v5h5v4h-5v9h-4v-9H5V8h5z"/>',
  cap: '<path d="m2 9 10-5 10 5-10 5zm4 2v6a12 12 0 0 0 12 0v-6m4-2v6"/>',
  chart: '<path d="M3 3v18h18M8 16v-4m5 4V8m5 8v-6"/>',
  upload: '<path d="M12 16V4m-4 4 4-4 4 4M4 15v5h16v-5"/>',
  download: '<path d="M12 4v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  file: '<path d="M6 3h8l4 4v14H6zm8 0v5h4M9 13h6m-6 4h6"/>',
  logout: '<path d="M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5m4-4 5-5-5-5M9 12h10"/>',
  edit: '<path d="m14 5 5 5M4 20l4-.8L20 7l-3-3L5 16z"/>',
  spark: '<path d="M12 2v5m0 10v5M2 12h5m10 0h5M5 5l4 4m6 6 4 4m0-14-4 4m-6 6-4 4"/>',
};

export function icon(name, className = '') {
  return `<svg class="${className}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.book}</svg>`;
}
