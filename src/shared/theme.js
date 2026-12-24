import { MATERIAL_SEED_PRESETS } from './constants.js';

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function normalizeHex(hex) {
  if (typeof hex !== 'string') return '#6750A4';
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return '#' + cleaned.split('').map((c) => c + c).join('').toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return '#' + cleaned.toUpperCase();
  }
  return '#6750A4';
}

function hexToRgb(hex) {
  const h = normalizeHex(hex).slice(1);
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
}

function rgbToHex(r, g, b) {
  return (
    '#' +
    [r, g, b]
      .map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function hexToHsl(hex) {
  const { r, g, b } = hexToRgb(hex);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
        break;
      case gn:
        h = ((bn - rn) / d + 2) / 6;
        break;
      default:
        h = ((rn - gn) / d + 4) / 6;
        break;
    }
  }
  return { h: h * 360, s: s * 100, l: l * 100 };
}

function hslToHex(h, s, l) {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;

  if (sn === 0) {
    const v = ln * 255;
    return rgbToHex(v, v, v);
  }
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  const hueToRgb = (t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return rgbToHex(hueToRgb(hn + 1 / 3) * 255, hueToRgb(hn) * 255, hueToRgb(hn - 1 / 3) * 255);
}

function hexToRgba(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function resolveSeedHex(settings = {}) {
  if (settings.seedColor === 'custom') {
    return normalizeHex(settings.customSeedHex || '#6750A4');
  }
  const preset = MATERIAL_SEED_PRESETS.find((p) => p.id === settings.seedColor);
  return preset ? preset.hex : '#6750A4';
}

export function getEffectiveThemeMode(themeMode = 'dark') {
  if (themeMode === 'light' || themeMode === 'dark') return themeMode;
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

/**
 * Generates an expressive Material You (M3) tonal color scheme from any seed hex.
 */
export function buildMaterialYouScheme(seedHex, mode = 'dark') {
  const { h, s } = hexToHsl(normalizeHex(seedHex));
  const pSat = clamp(s * 1.05, 36, 78);
  const secSat = clamp(pSat * 0.34, 14, 28);
  const terHue = (h + 62) % 360;
  const terSat = clamp(pSat * 0.62, 26, 56);
  const nSat = clamp(pSat * 0.14, 5, 11);
  const nvSat = clamp(pSat * 0.22, 8, 16);

  if (mode === 'light') {
    const primary = hslToHex(h, clamp(pSat, 40, 72), 38);
    const primaryContainer = hslToHex(h, clamp(pSat * 0.85, 34, 82), 90);
    const tertiary = hslToHex(terHue, clamp(terSat, 32, 60), 36);
    const surface = hslToHex(h, nSat, 97.5);
    return {
      mode: 'light',
      primary,
      onPrimary: '#FFFFFF',
      primaryContainer,
      onPrimaryContainer: hslToHex(h, clamp(pSat * 0.9, 40, 78), 16),
      secondary: hslToHex(h, secSat, 39),
      onSecondary: '#FFFFFF',
      secondaryContainer: hslToHex(h, clamp(secSat * 1.3, 18, 36), 90),
      onSecondaryContainer: hslToHex(h, clamp(secSat * 1.2, 18, 36), 17),
      tertiary,
      onTertiary: '#FFFFFF',
      tertiaryContainer: hslToHex(terHue, clamp(terSat * 0.9, 30, 68), 90),
      onTertiaryContainer: hslToHex(terHue, clamp(terSat, 35, 68), 17),
      surface,
      surfaceDim: hslToHex(h, nSat, 88),
      surfaceBright: hslToHex(h, nSat, 99),
      surfaceContainerLowest: '#FFFFFF',
      surfaceContainerLow: hslToHex(h, nSat + 2, 95.5),
      surfaceContainer: hslToHex(h, nSat + 3, 93),
      surfaceContainerHigh: hslToHex(h, nSat + 4, 90.5),
      surfaceContainerHighest: hslToHex(h, nSat + 5, 88),
      onSurface: hslToHex(h, nvSat * 0.6, 12),
      onSurfaceVariant: hslToHex(h, nvSat * 0.85, 31),
      outline: hslToHex(h, nvSat * 0.65, 48),
      outlineVariant: hslToHex(h, nvSat * 0.65, 79),
      inverseSurface: hslToHex(h, nSat, 19),
      inverseOnSurface: hslToHex(h, nSat, 94),
      inversePrimary: hslToHex(h, clamp(pSat, 44, 82), 80),
      error: '#B3261E',
      onError: '#FFFFFF',
      errorContainer: '#F9DEDC',
      onErrorContainer: '#410E0B',
      success: '#1E6E46',
      successContainer: '#C4EED0',
      onSuccessContainer: '#0A381F',
      warning: '#8A5600',
      warningContainer: '#FFE0A3',
      onWarningContainer: '#362000',
      shadow: 'rgba(0, 0, 0, 0.14)',
      scrim: 'rgba(0, 0, 0, 0.36)',
      chartLine: primary,
      chartFillTop: hexToRgba(primary, 0.34),
      chartFillBottom: hexToRgba(primary, 0.02),
      chartGrid: hexToRgba(hslToHex(h, nvSat * 0.65, 48), 0.18),
      stateHover: hexToRgba(primary, 0.08),
      statePressed: hexToRgba(primary, 0.14),
    };
  }

  // Dark mode (default — expressive M3 dark tonal hierarchy)
  const primary = hslToHex(h, clamp(pSat * 0.95, 46, 86), 81);
  const surface = hslToHex(h, nSat, 8.5);
  return {
    mode: 'dark',
    primary,
    onPrimary: hslToHex(h, clamp(pSat * 0.85, 42, 74), 21),
    primaryContainer: hslToHex(h, clamp(pSat * 0.72, 30, 56), 30),
    onPrimaryContainer: hslToHex(h, clamp(pSat * 0.95, 50, 92), 91),
    secondary: hslToHex(h, clamp(secSat * 1.15, 18, 34), 80),
    onSecondary: hslToHex(h, clamp(secSat * 1.15, 18, 34), 22),
    secondaryContainer: hslToHex(h, clamp(secSat * 1.1, 16, 30), 27),
    onSecondaryContainer: hslToHex(h, clamp(secSat * 1.2, 20, 38), 90),
    tertiary: hslToHex(terHue, clamp(terSat * 0.95, 36, 68), 80),
    onTertiary: hslToHex(terHue, clamp(terSat, 36, 66), 21),
    tertiaryContainer: hslToHex(terHue, clamp(terSat * 0.8, 28, 50), 29),
    onTertiaryContainer: hslToHex(terHue, clamp(terSat, 40, 74), 90),
    surface,
    surfaceDim: hslToHex(h, nSat, 7),
    surfaceBright: hslToHex(h, nSat + 2, 23),
    surfaceContainerLowest: hslToHex(h, nSat, 5.5),
    surfaceContainerLow: hslToHex(h, nSat + 1, 11.5),
    surfaceContainer: hslToHex(h, nSat + 2, 13.5),
    surfaceContainerHigh: hslToHex(h, nSat + 2.5, 17),
    surfaceContainerHighest: hslToHex(h, nSat + 3, 21.5),
    onSurface: hslToHex(h, nvSat * 0.45, 91),
    onSurfaceVariant: hslToHex(h, nvSat * 0.65, 77),
    outline: hslToHex(h, nvSat * 0.55, 56),
    outlineVariant: hslToHex(h, nvSat * 0.55, 29),
    inverseSurface: hslToHex(h, nSat, 90),
    inverseOnSurface: hslToHex(h, nSat, 19),
    inversePrimary: hslToHex(h, clamp(pSat, 42, 72), 40),
    error: '#F2B8B5',
    onError: '#601410',
    errorContainer: '#692320',
    onErrorContainer: '#F9DEDC',
    success: '#88D49E',
    successContainer: '#1B4330',
    onSuccessContainer: '#C4EED0',
    warning: '#F5C469',
    warningContainer: '#4E3608',
    onWarningContainer: '#FFE0A3',
    shadow: 'rgba(0, 0, 0, 0.45)',
    scrim: 'rgba(0, 0, 0, 0.62)',
    chartLine: primary,
    chartFillTop: hexToRgba(primary, 0.42),
    chartFillBottom: hexToRgba(primary, 0.03),
    chartGrid: hexToRgba(hslToHex(h, nvSat * 0.55, 56), 0.14),
    stateHover: hexToRgba(primary, 0.09),
    statePressed: hexToRgba(primary, 0.16),
  };
}

let systemListenerAttached = false;
let latestSettingsRef = null;

function applyTokensToRoot(scheme) {
  const root = document.documentElement;
  root.setAttribute('data-theme', scheme.mode);

  const map = {
    '--md-sys-color-primary': scheme.primary,
    '--md-sys-color-on-primary': scheme.onPrimary,
    '--md-sys-color-primary-container': scheme.primaryContainer,
    '--md-sys-color-on-primary-container': scheme.onPrimaryContainer,
    '--md-sys-color-secondary': scheme.secondary,
    '--md-sys-color-on-secondary': scheme.onSecondary,
    '--md-sys-color-secondary-container': scheme.secondaryContainer,
    '--md-sys-color-on-secondary-container': scheme.onSecondaryContainer,
    '--md-sys-color-tertiary': scheme.tertiary,
    '--md-sys-color-on-tertiary': scheme.onTertiary,
    '--md-sys-color-tertiary-container': scheme.tertiaryContainer,
    '--md-sys-color-on-tertiary-container': scheme.onTertiaryContainer,
    '--md-sys-color-surface': scheme.surface,
    '--md-sys-color-surface-dim': scheme.surfaceDim,
    '--md-sys-color-surface-bright': scheme.surfaceBright,
    '--md-sys-color-surface-container-lowest': scheme.surfaceContainerLowest,
    '--md-sys-color-surface-container-low': scheme.surfaceContainerLow,
    '--md-sys-color-surface-container': scheme.surfaceContainer,
    '--md-sys-color-surface-container-high': scheme.surfaceContainerHigh,
    '--md-sys-color-surface-container-highest': scheme.surfaceContainerHighest,
    '--md-sys-color-on-surface': scheme.onSurface,
    '--md-sys-color-on-surface-variant': scheme.onSurfaceVariant,
    '--md-sys-color-outline': scheme.outline,
    '--md-sys-color-outline-variant': scheme.outlineVariant,
    '--md-sys-color-inverse-surface': scheme.inverseSurface,
    '--md-sys-color-inverse-on-surface': scheme.inverseOnSurface,
    '--md-sys-color-inverse-primary': scheme.inversePrimary,
    '--md-sys-color-error': scheme.error,
    '--md-sys-color-on-error': scheme.onError,
    '--md-sys-color-error-container': scheme.errorContainer,
    '--md-sys-color-on-error-container': scheme.onErrorContainer,
    '--md-sys-color-success': scheme.success,
    '--md-sys-color-success-container': scheme.successContainer,
    '--md-sys-color-on-success-container': scheme.onSuccessContainer,
    '--md-sys-color-warning': scheme.warning,
    '--md-sys-color-warning-container': scheme.warningContainer,
    '--md-sys-color-on-warning-container': scheme.onWarningContainer,
    '--md-sys-color-shadow': scheme.shadow,
    '--md-sys-color-scrim': scheme.scrim,
    '--md-sys-color-chart-line': scheme.chartLine,
    '--md-sys-color-chart-fill-top': scheme.chartFillTop,
    '--md-sys-color-chart-fill-bottom': scheme.chartFillBottom,
    '--md-sys-color-chart-grid': scheme.chartGrid,
    '--md-sys-color-state-hover': scheme.stateHover,
    '--md-sys-color-state-pressed': scheme.statePressed,
  };

  for (const [key, val] of Object.entries(map)) {
    root.style.setProperty(key, val);
  }
}

export function applyTheme(settings = {}) {
  latestSettingsRef = settings;
  const seedHex = resolveSeedHex(settings);
  const mode = getEffectiveThemeMode(settings.themeMode || 'dark');
  const scheme = buildMaterialYouScheme(seedHex, mode);
  applyTokensToRoot(scheme);

  if (!systemListenerAttached && typeof window !== 'undefined' && window.matchMedia) {
    systemListenerAttached = true;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener('change', () => {
      if (latestSettingsRef?.themeMode === 'system') {
        const nextScheme = buildMaterialYouScheme(
          resolveSeedHex(latestSettingsRef),
          getEffectiveThemeMode('system')
        );
        applyTokensToRoot(nextScheme);
        window.dispatchEvent(new CustomEvent('sitepulse:themechange', { detail: nextScheme }));
      }
    });
  }

  return scheme;
}

export function getActiveScheme(settings = {}) {
  return buildMaterialYouScheme(
    resolveSeedHex(settings),
    getEffectiveThemeMode(settings.themeMode || 'dark')
  );
}

export function getDeterministicTint(seedText, mode = 'dark') {
  let hash = 0;
  const str = String(seedText || 'site');
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  const hue = Math.abs(hash) % 360;
  if (mode === 'light') {
    return {
      bg: hslToHex(hue, 56, 88),
      fg: hslToHex(hue, 56, 26),
    };
  }
  return {
    bg: hslToHex(hue, 38, 25),
    fg: hslToHex(hue, 72, 86),
  };
}
