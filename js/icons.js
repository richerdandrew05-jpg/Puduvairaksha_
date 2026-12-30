/* One line-icon set for the whole app (inline SVG, so nothing extra to download) */
const P = {
  parking: '<rect x="4" y="3" width="16" height="18" rx="4"/><path d="M9.5 17V7.5h3.6a3 3 0 0 1 0 6H9.5"/>',
  bus: '<rect x="4" y="4" width="16" height="13" rx="3"/><path d="M4 11h16M8 17v2.5M16 17v2.5M8 14h.01M16 14h.01"/>',
  phone: '<path d="M5 4h4l1.8 5-2.6 1.8a11 11 0 0 0 5 5L15 13.200l5 1.800v4a1.800 1.800 0 0 1-1.800 1.800A15.500 15.500 0 0 1 3.200 5.800 1.800 1.800 0 0 1 5 4z"/>',
  person: '<circle cx="10" cy="7.500" r="3.500"/><path d="M3.500 20c.4-4 3-6 6.500-6 1.200 0 2.300.2 3.200.7"/><circle cx="17" cy="16" r="2.800"/><path d="M19.200 18.200 21.500 20.500"/>',
  shield: '<path d="M12 3 5 6v5.500c0 4.500 3 7.500 7 9.500 4-2 7-5 7-9.500V6z"/><path d="m9 12 2.200 2.200L15.200 10"/>',
  road: '<path d="M8 3 4 21M16 3l4 18M12 4v3M12 10.500v3M12 17v3"/>',
  poster: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8.500 7.500h7M8.500 11h7M8.500 14.500h4"/>',
  cross: '<rect x="3.500" y="3.500" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/>',
  home: '<path d="M4 11.500 12 4l8 7.500V20h-5.500v-5h-5v5H4z"/>',
  pin: '<path d="M12 21c4.500-4.500 7-8 7-11a7 7 0 1 0-14 0c0 3 2.500 6.500 7 11z"/><circle cx="12" cy="10" r="2.500"/>',
  qr: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.500v2.500H14zM18 18h2v2h-2zM18 14h2M14 20h1.500"/>',
  camera: '<path d="M4 8h3.500L9 5.500h6L16.500 8H20v11H4z"/><circle cx="12" cy="13" r="3.300"/>',
  car: '<path d="M4 16v-3.500l2-5.500h12l2 5.500V16zM4 12.500h16M6.500 16v2.500M17.500 16v2.500"/>',
  globe: '<circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M12 3.500c5 5 5 12 0 17M12 3.500c-5 5-5 12 0 17"/>',
  download: '<path d="M12 4v11M7.500 11 12 15.500 16.500 11M5 20h14"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5.500l3.500 2"/>',
};
export function icon(name, size = 24) {
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
}
