import { fileIcon } from './local-files.js';
import { getDeterministicTint } from './theme.js';
import { el } from './utils.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// Clean, Material-Symbols-inspired 24x24 vector paths
const ICON_PATHS = {
  grip: ['M7 4h3v3H7zm7 0h3v3h-3zM7 10.5h3v3H7zm7 0h3v3h-3zM7 17h3v3H7zm7 0h3v3h-3z'],
  tune: ['M3 6h4v2H3zm9 0h9v2h-9zM8 4h3v6H8zM3 16h9v2H3zm14 0h4v2h-4zm-4-2h3v6h-3z'],
  folder: ['M3 5h7l2 2h9v12H3z'],
  dashboard: [
    'M4 13h6a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1z',
    'M4 21h6a1 1 0 0 0 1-1v-4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1z',
    'M14 21h6a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1z',
    'M14 9h6a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1z',
  ],
  timer: [
    'M9 2h6v2H9z',
    'M12 6a8 8 0 1 0 8 8 8 8 0 0 0-8-8zm0 14a6 6 0 1 1 6-6 6 6 0 0 1-6 6z',
    'M11 9h2v5.4l-2-1.2z',
    'M18.36 6.64l1.42-1.42 1.41 1.41-1.41 1.42z',
  ],
  speed: [
    'M12 4a9 9 0 0 0-9 9c0 2.66 1.16 5.05 3 6.7l1.42-1.42A6.97 6.97 0 0 1 5 13a7 7 0 0 1 14 0 6.97 6.97 0 0 1-2.42 5.28L18 19.7c1.84-1.65 3-4.04 3-6.7a9 9 0 0 0-9-9z',
    'M11.29 14.29a1 1 0 0 0 1.42 0l4.24-5.66-5.66 4.24a1 1 0 0 0 0 1.42z',
  ],
  category: [
    'M12 2l-5.5 9h11L12 2zm0 3.84L13.93 9h-3.87L12 5.84z',
    'M17.5 13a4.5 4.5 0 1 0 4.5 4.5 4.5 4.5 0 0 0-4.5-4.5zm0 7a2.5 2.5 0 1 1 2.5-2.5 2.5 2.5 0 0 1-2.5 2.5z',
    'M3 21.5h8v-8H3v8zm2-6h4v4H5v-4z',
  ],
  sparkles: [
    'M12 2l1.8 5.2L19 9l-5.2 1.8L12 16l-1.8-5.2L5 9l5.2-1.8L12 2z',
    'M18.5 14l.9 2.6L22 17.5l-2.6.9-.9 2.6-.9-2.6L15 17.5l2.6-.9.9-2.6z',
    'M5.5 15l.7 1.8L8 17.5l-1.8.7-.7 1.8-.7-1.8L3 17.5l1.8-.7.7-1.8z',
  ],
  health: [
    'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 18a8 8 0 1 1 8-8 8 8 0 0 1-8 8z',
    'M11 7h2v6h-2zm0 8h2v2h-2z',
  ],
  settings: [
    'M19.14 12.94a7.6 7.6 0 0 0 .06-.94 7.6 7.6 0 0 0-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.61l-1.92-3.32a.5.5 0 0 0-.59-.22l-2.39.96a7.1 7.1 0 0 0-1.62-.94l-.36-2.54a.49.49 0 0 0-.48-.41h-3.84a.49.49 0 0 0-.47.41l-.36 2.54a7.4 7.4 0 0 0-1.62.94l-2.39-.96a.5.5 0 0 0-.59.22L2.74 8.87a.5.5 0 0 0 .12.61l2.03 1.58a7.6 7.6 0 0 0-.06.94 7.6 7.6 0 0 0 .06.94l-2.03 1.58a.5.5 0 0 0-.12.61l1.92 3.32a.5.5 0 0 0 .59.22l2.39-.96c.5.38 1.04.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54a7.4 7.4 0 0 0 1.62-.94l2.39.96a.5.5 0 0 0 .59-.22l1.92-3.32a.5.5 0 0 0-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 15.6 12 3.6 3.6 0 0 1 12 15.6z',
  ],
  chevron_left: ['M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z'],
  chevron_right: ['M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z'],
  chevrons_left: ['M11.41 7.41L10 6l-6 6 6 6 1.41-1.41L6.83 12z', 'M18.41 7.41L17 6l-6 6 6 6 1.41-1.41L13.83 12z'],
  chevrons_right: ['M6.59 7.41L8 6l6 6-6 6-1.41-1.41L11.17 12z', 'M13.59 7.41L15 6l6 6-6 6-1.41-1.41L18.17 12z'],
  calendar: [
    'M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 16H5V10h14v10zm0-12H5V6h14v2z',
  ],
  arrow_right: ['M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z'],
  arrow_up: ['M4 12l1.41 1.41L11 7.83V20h2V7.83l5.58 5.59L20 12l-8-8z'],
  arrow_down: ['M20 12l-1.41-1.41L13 16.17V4h-2v12.17l-5.58-5.59L4 12l8 8z'],
  trend_up: ['M16 6l2.29 2.29-4.88 4.88-4-4L2 16.59 3.41 18l6-6 4 4 6.3-6.29L22 12V6z'],
  trend_down: ['M16 18l2.29-2.29-4.88-4.88-4 4L2 7.41 3.41 6l6 6 4-4 6.3 6.29L22 12v6z'],
  more_vert: ['M12 8a2 2 0 1 0-2-2 2 2 0 0 0 2 2zm0 2a2 2 0 1 0 2 2 2 2 0 0 0-2-2zm0 6a2 2 0 1 0 2 2 2 2 0 0 0-2-2z'],
  plus: ['M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z'],
  close: ['M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z'],
  edit: ['M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z'],
  trash: ['M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z'],
  search: ['M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z'],
  download: ['M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z'],
  upload: ['M9 16h6v-6h4l-7-7-7 7h4zm-4 2h14v2H5z'],
  check_circle: ['M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z'],
  warning: ['M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z'],
  shield: ['M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 10.99h7c-.53 4.12-3.28 7.79-7 8.94V12H5V6.3l7-3.11v8.8z'],
  block: ['M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zM4 12a8 8 0 0 1 12.9-6.32L5.68 16.9A7.94 7.94 0 0 1 4 12zm8 8a7.94 7.94 0 0 1-4.9-1.68L18.32 7.1A8 8 0 0 1 12 20z'],
  refresh: ['M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 1 0 7.73 10h-2.08A6 6 0 1 1 12 6a5.9 5.9 0 0 1 4.22 1.78L13 11h7V4l-2.35 2.35z'],
  palette: ['M12 3a9 9 0 0 0 0 18 1.5 1.5 0 0 0 1.5-1.5c0-.39-.15-.74-.39-1.01-.23-.26-.38-.61-.38-.99a1.5 1.5 0 0 1 1.5-1.5H16a5 5 0 0 0 5-5c0-4.42-4.03-8-9-8zm-5.5 9A1.5 1.5 0 1 1 8 10.5 1.5 1.5 0 0 1 6.5 12zm3-4A1.5 1.5 0 1 1 11 6.5 1.5 1.5 0 0 1 9.5 8zm5 0A1.5 1.5 0 1 1 16 6.5 1.5 1.5 0 0 1 14.5 8zm3 4A1.5 1.5 0 1 1 19 10.5 1.5 1.5 0 0 1 17.5 12z'],
  sun: ['M12 7a5 5 0 1 0 5 5 5 5 0 0 0-5-5zm0-5h-1v3h2V2h-1zm0 17h-1v3h2v-3h-1zM4.22 5.64l-1.41 1.41 2.12 2.12 1.41-1.41-2.12-2.12zm14.14 14.14l-1.41 1.41 2.12 2.12 1.41-1.41-2.12-2.12zM2 11v2h3v-2H2zm17 0v2h3v-2h-3zM4.93 17.66l-2.12 2.12 1.41 1.41 2.12-2.12-1.41-1.41zM19.07 4.22l-2.12 2.12 1.41 1.41 2.12-2.12-1.41-1.41z'],
  moon: ['M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.39 5.39 0 0 1-4.4 2.26 5.4 5.4 0 0 1-3.14-9.8c-.44-.06-.9-.1-1.36-.1z'],
  bell: ['M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4a1.5 1.5 0 0 0-3 0v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z'],
  globe: ['M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm6.93 9h-3.02a15.3 15.3 0 0 0-1.38-5.02A8.03 8.03 0 0 1 18.93 11zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14A8.1 8.1 0 0 1 4 12a8.1 8.1 0 0 1 .26-2h3.38a16.5 16.5 0 0 0-.14 2 16.5 16.5 0 0 0 .14 2H4.26zm.81 2h3.02a15.3 15.3 0 0 0 1.38 5.02A8.03 8.03 0 0 1 5.07 16zM8.09 8H5.07a8.03 8.03 0 0 1 4.4-5.02A15.3 15.3 0 0 0 8.09 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66a14.7 14.7 0 0 1-.16-2 14.7 14.7 0 0 1 .16-2h4.68a14.7 14.7 0 0 1 .16 2 14.7 14.7 0 0 1-.16 2zm.19 7.02A15.3 15.3 0 0 0 15.91 16h3.02a8.03 8.03 0 0 1-4.4 5.02zM16.36 14a16.5 16.5 0 0 0 .14-2 16.5 16.5 0 0 0-.14-2h3.38a8.1 8.1 0 0 1 .26 2 8.1 8.1 0 0 1-.26 2h-3.38z'],
  clock: ['M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 18a8 8 0 1 1 8-8 8 8 0 0 1-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67V7z'],
  flame: ['M13.5.67s.74 2.65.74 4.8c0 2.06-1.35 3.73-3.41 3.73-2.07 0-3.63-1.67-3.63-3.73l.03-.36C5.21 7.51 4 10.62 4 14a8 8 0 0 0 16 0C20 8.61 17.41 3.8 13.5.67zM11.71 19c-1.78 0-3.22-1.4-3.22-3.14 0-1.62 1.05-2.76 2.81-3.12 1.77-.36 3.6-1.21 4.62-2.58.39 1.29.59 2.65.59 4.04 0 2.65-2.15 4.8-4.8 4.8z'],
  help: ['M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm1 17h-2v-2h2v2zm2.07-7.75l-.9.92C13.45 12.9 13 13.5 13 15h-2v-.5a4 4 0 0 1 1.17-2.83l1.24-1.26A2 2 0 0 0 14 9a2 2 0 0 0-4 0H8a4 4 0 0 1 8 0 3.18 3.18 0 0 1-.93 2.25z'],
  forum: ['M21 6h-2v9H6v2a1 1 0 0 0 1 1h11l4 4V7a1 1 0 0 0-1-1zm-4 6V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v14l4-4h10a1 1 0 0 0 1-1z'],
  play_circle: ['M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm-2 14.5v-9l6 4.5-6 4.5z'],
  code: ['M9.4 16.6L4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0l4.6-4.6-4.6-4.6L16 6l6 6-6 6-1.4-1.4z'],
  work: ['M20 6h-4V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2H4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2zm-6 0h-4V4h4v2z'],
  chat: ['M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z'],
  newspaper: ['M22 3l-1.67 1.67L18.67 3 17 4.67 15.33 3l-1.66 1.67L12 3l-1.67 1.67L8.67 3 7 4.67 5.33 3 3.67 4.67 2 3v16a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V3zM11 19H4v-6h7v6zm9 0h-7v-2h7v2zm0-4h-7v-2h7v2zm0-4H4V8h16v3z'],
  shopping_bag: ['M18 6h-2a4 4 0 0 0-8 0H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2zm-6-2a2 2 0 0 1 2 2h-4a2 2 0 0 1 2-2zm6 16H6V8h2v2a1 1 0 0 0 2 0V8h4v2a1 1 0 0 0 2 0V8h2v12z'],
  school: ['M5 13.18v4L12 21l7-3.82v-4L12 17l-7-3.82zM12 3L1 9l11 6 9-4.91V17h2V9L12 3z'],
  account_balance: ['M4 10v7h3v-7H4zm6 0v7h3v-7h-3zM2 22h19v-3H2v3zm14-12v7h3v-7h-3zm-4.5-9L2 6v2h19V6l-9.5-5z'],
  open_external: ['M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z'],
  pause: ['M6 19h4V5H6v14zm8-14v14h4V5h-4z'],
  play: ['M8 5v14l11-7z'],
  bar_chart: ['M4 9h4v11H4V9zm12 4h4v7h-4v-7zm-6-9h4v16h-4V4z'],
  line_chart: ['M3.5 18.49l6-6.01 4 4L22 6.92l-1.41-1.41-7.09 7.97-4-4L2 16.99z'],
  image: ['M21 19V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z'],
  lock: ['M18 8h-1V6a5 5 0 0 0-10 0v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2zm-6 9a2 2 0 1 1 2-2 2 2 0 0 1-2 2zm3.1-9H8.9V6a3.1 3.1 0 0 1 6.2 0v2z'],
  bolt: ['M11 21h-1l1-7H7.5c-.58 0-.57-.32-.38-.66l.1-.16L12.9 3h1l-1 7h3.5c.49 0 .56.33.47.51l-.07.15L11 21z'],
};

export function createIcon(name, size = 20, className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);

  const paths = Object.hasOwn(ICON_PATHS,name) ? ICON_PATHS[name] : ICON_PATHS.globe;
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

export function createBrandMark(size = 32) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('class', 'brand-mark-svg');
  svg.setAttribute('aria-hidden', 'true');

  const bg = document.createElementNS(SVG_NS, 'rect');
  bg.setAttribute('x', '2');
  bg.setAttribute('y', '2');
  bg.setAttribute('width', '60');
  bg.setAttribute('height', '60');
  bg.setAttribute('rx', '18');
  bg.setAttribute('fill', 'var(--md-sys-color-primary-container)');
  svg.appendChild(bg);

  const track = document.createElementNS(SVG_NS, 'circle');
  track.setAttribute('cx', '32');
  track.setAttribute('cy', '32');
  track.setAttribute('r', '19');
  track.setAttribute('fill', 'none');
  track.setAttribute('stroke', 'var(--md-sys-color-on-primary-container)');
  track.setAttribute('stroke-opacity', '0.22');
  track.setAttribute('stroke-width', '5.5');
  svg.appendChild(track);

  const arc1 = document.createElementNS(SVG_NS, 'circle');
  arc1.setAttribute('cx', '32');
  arc1.setAttribute('cy', '32');
  arc1.setAttribute('r', '19');
  arc1.setAttribute('fill', 'none');
  arc1.setAttribute('stroke', 'var(--md-sys-color-primary)');
  arc1.setAttribute('stroke-width', '5.5');
  arc1.setAttribute('stroke-linecap', 'round');
  arc1.setAttribute('stroke-dasharray', '68 120');
  arc1.setAttribute('transform', 'rotate(-90 32 32)');
  svg.appendChild(arc1);

  const arc2 = document.createElementNS(SVG_NS, 'circle');
  arc2.setAttribute('cx', '32');
  arc2.setAttribute('cy', '32');
  arc2.setAttribute('r', '19');
  arc2.setAttribute('fill', 'none');
  arc2.setAttribute('stroke', 'var(--md-sys-color-tertiary)');
  arc2.setAttribute('stroke-width', '5.5');
  arc2.setAttribute('stroke-linecap', 'round');
  arc2.setAttribute('stroke-dasharray', '24 120');
  arc2.setAttribute('transform', 'rotate(132 32 32)');
  svg.appendChild(arc2);

  const pulse = document.createElementNS(SVG_NS, 'polyline');
  pulse.setAttribute('points', '18,32.5 25,32.5 28.5,23 34,41 38,32.5 46,32.5');
  pulse.setAttribute('fill', 'none');
  pulse.setAttribute('stroke', 'var(--md-sys-color-on-primary-container)');
  pulse.setAttribute('stroke-width', '4.2');
  pulse.setAttribute('stroke-linecap', 'round');
  pulse.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(pulse);

  return svg;
}

function getChromeFaviconUrl(domain, size = 64) {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL) {
      const u = new URL(chrome.runtime.getURL('/_favicon/'));
      u.searchParams.set('pageUrl', `https://${domain}`);
      u.searchParams.set('size', String(size));
      return u.toString();
    }
  } catch {
    // Fallback below
  }
  return '';
}

// A cache miss can be a successful image load in Edge and Chrome. Compare
// against the browser's own placeholder using only the local favicon service.
// Keep one reference per requested size. Never save or send sampled pixels.
const missingIcons = new Map();
let sampleContext;

function sampleIcon(image) {
  if (!sampleContext) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 16;
    sampleContext = canvas.getContext('2d', { willReadFrequently: true });
  }
  sampleContext.clearRect(0, 0, 16, 16);
  sampleContext.drawImage(image, 0, 0, 16, 16);
  return sampleContext.getImageData(0, 0, 16, 16).data;
}

async function isMissingIcon(image, size) {
  try {
    if (!missingIcons.has(size)) {
      const reference = new Image();
      reference.src = getChromeFaviconUrl('sitepulse.invalid', size);
      missingIcons.set(size, reference.decode().then(() => sampleIcon(reference)).catch(() => null));
    }
    const missing = await missingIcons.get(size);
    if (!missing || !image.isConnected) return false;
    const pixels = sampleIcon(image);
    return pixels.every((value, i) => value === missing[i]);
  } catch {
    // When the browser disallows canvas reads, keep any successfully loaded icon.
    return false;
  }
}

export function createSiteAvatar(domain, _unusedIcon = '', friendlyName = '', size = 36) {
  const mode = document.documentElement.getAttribute('data-theme') || 'dark';
  const tint = getDeterministicTint(domain, mode);
  const label = (friendlyName || domain || '?').trim();
  const initial = (label[0] || '?').toUpperCase();

  const wrap = el('div', {
    className: 'site-avatar',
    style: {
      width: `${size}px`,
      height: `${size}px`,
      backgroundColor: tint.bg,
      color: tint.fg,
      fontSize: `${Math.round(size * 0.44)}px`,
    },
  });

  const icon = fileIcon(domain);
  if (icon) {
    wrap.appendChild(createIcon(icon, Math.round(size * 0.58)));
    return wrap;
  }
  const letterSpan = el('span', { className: 'site-avatar-letter' }, initial);
  wrap.appendChild(letterSpan);

  // Never contact a visited site when rendering history or an imported backup.
  const requestSize = Math.max(32, size * 2);
  const localIcon = getChromeFaviconUrl(domain, requestSize);
  if (localIcon) {
    const img = el('img', {
      className: 'site-avatar-img',
      alt: '',
      loading: 'lazy',
      decoding: 'async',
      referrerPolicy: 'no-referrer',
    });
    img.addEventListener('load', async () => {
      if (!img.naturalWidth || await isMissingIcon(img, requestSize)) {
        img.remove();
        return;
      }
      wrap.classList.add('has-img');
    }, { once: true });
    img.addEventListener('error', () => img.remove(), { once: true });
    wrap.appendChild(img);
    img.src = localIcon;
  }

  return wrap;
}
