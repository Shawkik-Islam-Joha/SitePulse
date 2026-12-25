import { LOCAL_FILES, isLocalFile, fileLabel } from './local-files.js';
import { BUILTIN_DOMAIN_CATEGORY_RULES, FRIENDLY_NAMES } from './constants.js';

// Use the browser's URL parser for visits, typed limits, and exclusions alike.
// Reject ambiguous inputs instead of deleting characters and saving a different host.
function canonicalHost(host) {
  const name = host.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  if (!name || name.length > 253 || Object.hasOwn(Object.prototype, name)) return '';
  if (name.startsWith('[') && name.endsWith(']')) return name; // parsed IPv6
  return name.split('.').every(label => /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/.test(label)) ? name : '';
}

export function normalizeUrl(rawUrl) {
  const invalid = { isTrackable: false, domain: '', url: '' };
  if (!rawUrl || typeof rawUrl !== 'string') return invalid;
  try {
    const parsed = new URL(rawUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) return invalid;
    const domain = canonicalHost(parsed.hostname);
    if (!domain) return invalid;
    parsed.username = '';
    parsed.password = '';
    return { isTrackable: true, domain, url: parsed.href };
  } catch {
    return invalid;
  }
}

export function normalizeDomainInput(input) {
  if (typeof input !== 'string') return '';
  const value = input.trim();
  if (!value || /[\s\\]/.test(value) || value.startsWith('/')) return '';
  const url = value.includes('://') ? value : 'https://' + value;
  if (!/^https?:\/\/[^/?#]+/i.test(url) || url.split('://')[1].split(/[/?#]/)[0].includes('@')) return '';
  return normalizeUrl(url).domain;
}

export function validDay(key) {
  return typeof key === 'string' && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(key) && getDayKey(parseDayKey(key)) === key;
}

export function matchesDomainRule(domain, rule) {
  if (typeof domain !== 'string' || typeof rule !== 'string' || !rule) return false;
  const d = domain.toLowerCase();
  const r = rule.toLowerCase().replace(/^www\./, '');
  return d === r || d.endsWith('.' + r);
}

export function isDomainExcluded(domain, excludedDomains = []) {
  if (!domain) return true;
  return excludedDomains.some((rule) => matchesDomainRule(domain, rule));
}

export function getFriendlyName(domain, domainMeta = {}) {
  if (!domain) return 'Unknown';
  if (isLocalFile(domain)) return fileLabel(domain);
  const custom = domainMeta?.[domain]?.displayName;
  if (custom) return custom;
  if (Object.hasOwn(FRIENDLY_NAMES, domain)) return FRIENDLY_NAMES[domain];
  // Check parent domain only for well-known aliases like old.reddit.com
  const parts = domain.split('.');
  if (parts.length > 2) {
    const parent = parts.slice(-2).join('.');
    if (domain.startsWith('m.') && Object.hasOwn(FRIENDLY_NAMES, parent)) {
      return FRIENDLY_NAMES[parent];
    }
  }
  return domain;
}

export function resolveCategoryId(domain, domainCategories = {}, validCategoryIds = null) {
  if (!domain) return 'uncategorized';
  if (isLocalFile(domain)) return LOCAL_FILES.id;
  const isValid = (id) => !validCategoryIds || validCategoryIds.has(id);

  // 1. Exact manual override
  const manual = domainCategories?.[domain];
  if (manual && isValid(manual)) return manual;

  // 2. Subdomain parent manual override
  const parts = domain.split('.');
  for (let i = 1; i < parts.length - 1; i++) {
    const parent = parts.slice(i).join('.');
    if (domainCategories?.[parent] && isValid(domainCategories[parent])) {
      return domainCategories[parent];
    }
  }

  // 3. Built-in exact rule
  if (Object.hasOwn(BUILTIN_DOMAIN_CATEGORY_RULES, domain) && isValid(BUILTIN_DOMAIN_CATEGORY_RULES[domain])) {
    return BUILTIN_DOMAIN_CATEGORY_RULES[domain];
  }

  // 4. Built-in parent domain rule
  for (let i = 1; i < parts.length - 1; i++) {
    const parent = parts.slice(i).join('.');
    if (BUILTIN_DOMAIN_CATEGORY_RULES[parent] && isValid(BUILTIN_DOMAIN_CATEGORY_RULES[parent])) {
      return BUILTIN_DOMAIN_CATEGORY_RULES[parent];
    }
  }

  return 'uncategorized';
}

// December and the following January promote the same local calendar year.
export function recapYear(now = Date.now()) {
  const date = new Date(now);
  if (date.getMonth() === 11) return date.getFullYear();
  if (date.getMonth() === 0) return date.getFullYear() - 1;
  return null;
}

export function getDayKey(input = Date.now()) {
  const d = input instanceof Date ? input : new Date(input);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseDayKey(dayKey) {
  if (!dayKey || typeof dayKey !== 'string') return new Date();
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

export function addDays(dayKey, delta) {
  const d = parseDayKey(dayKey);
  d.setDate(d.getDate() + delta);
  return getDayKey(d);
}

export function diffDays(startKey, endKey) {
  const a = parseDayKey(startKey);
  const b = parseDayKey(endKey);
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86_400_000);
}

export function enumerateDayKeys(startKey, endKey) {
  if (!validDay(startKey) || !validDay(endKey) || Math.abs(diffDays(startKey, endKey)) >= 1500) {
    throw new RangeError('Choose valid dates spanning at most 1,500 days.');
  }
  const keys = [];
  let cursor = startKey <= endKey ? startKey : endKey;
  const end = startKey <= endKey ? endKey : startKey;
  let guard = 0;
  while (cursor <= end && guard < 1500) {
    keys.push(cursor);
    cursor = addDays(cursor, 1);
    guard++;
  }
  return keys;
}

export function formatDayLabel(dayKey, style = 'short') {
  const today = getDayKey();
  const yesterday = addDays(today, -1);
  if (style === 'relative') {
    if (dayKey === today) return 'Today';
    if (dayKey === yesterday) return 'Yesterday';
  }
  const d = parseDayKey(dayKey);
  if (style === 'weekday') {
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }
  if (style === 'full') {
    return d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  }
  if (style === 'compact') {
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatHourLabel(hour, compact = false) {
  const h = ((hour % 24) + 24) % 24;
  if (h === 0) return compact ? '12a' : 'Midnight';
  if (h === 12) return compact ? '12p' : 'Noon';
  if (h < 12) return compact ? `${h}a` : `${h} AM`;
  return compact ? `${h - 12}p` : `${h - 12} PM`;
}

export function getDateRange(preset, anchorKey = getDayKey(), customStart = null, customEnd = null) {
  const today = getDayKey();
  let startKey = anchorKey;
  let endKey = anchorKey;
  let label = '';

  if (preset === 'day') {
    startKey = anchorKey;
    endKey = anchorKey;
    label = formatDayLabel(anchorKey, 'relative');
  } else if (preset === '7d') {
    endKey = anchorKey;
    startKey = addDays(anchorKey, -6);
    label = endKey === today ? 'Last 7 Days' : `${formatDayLabel(startKey, 'compact')} – ${formatDayLabel(endKey, 'compact')}`;
  } else if (preset === '30d') {
    endKey = anchorKey;
    startKey = addDays(anchorKey, -29);
    label = endKey === today ? 'Last 30 Days' : `${formatDayLabel(startKey, 'compact')} – ${formatDayLabel(endKey, 'compact')}`;
  } else if (preset === 'month') {
    const d = parseDayKey(anchorKey);
    const first = new Date(d.getFullYear(), d.getMonth(), 1);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    startKey = getDayKey(first);
    endKey = getDayKey(last) > today ? today : getDayKey(last);
    label = d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  } else if (preset === 'year') {
    const d = parseDayKey(anchorKey);
    startKey = `${d.getFullYear()}-01-01`;
    const yearEnd = `${d.getFullYear()}-12-31`;
    endKey = yearEnd > today ? today : yearEnd;
    label = String(d.getFullYear());
  } else if (preset === 'custom' && customStart && customEnd) {
    startKey = customStart <= customEnd ? customStart : customEnd;
    endKey = customStart <= customEnd ? customEnd : customStart;
    label = startKey === endKey
      ? formatDayLabel(startKey, 'relative')
      : `${formatDayLabel(startKey, 'compact')} – ${formatDayLabel(endKey, 'compact')}`;
  }

  const dayKeys = enumerateDayKeys(startKey, endKey);
  const span = dayKeys.length;
  const prevEnd = addDays(startKey, -1);
  const prevStart = addDays(prevEnd, -(span - 1));
  const prevDayKeys = enumerateDayKeys(prevStart, prevEnd);

  return { preset, startKey, endKey, dayKeys, prevDayKeys, label, isSingleDay: span === 1 };
}

/**
 * Splits a time span [startMs, endMs] into exact local-timezone day + hour buckets.
 */
export function splitDurationByHour(startMs, endMs) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return [];
  }
  const segments = [];
  let cursor = startMs;
  let guard = 0;

  while (cursor < endMs && guard < 200) {
    const d = new Date(cursor);
    const nextHourDate = new Date(
      d.getFullYear(),
      d.getMonth(),
      d.getDate(),
      d.getHours() + 1,
      0,
      0,
      0
    );
    const bucketEnd = Math.min(endMs, nextHourDate.getTime());
    const delta = bucketEnd - cursor;
    if (delta > 0) {
      segments.push({
        dayKey: getDayKey(d),
        hour: d.getHours(),
        ms: delta,
      });
    }
    cursor = bucketEnd > cursor ? bucketEnd : cursor + 1000;
    guard++;
  }
  return segments;
}

export function formatDuration(ms, style = 'short') {
  const safeMs = Math.max(0, Math.floor(Number(ms) || 0));
  const totalSec = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  if (style === 'full') {
    if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
    if (minutes > 0) return `${minutes}m ${seconds}s`;
    return `${seconds}s`;
  }
  if (style === 'compact') {
    if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
    if (minutes > 0) return `${minutes}m`;
    return seconds > 0 ? `${seconds}s` : '0m';
  }
  if (style === 'badge') {
    const totalMin = Math.floor(totalSec / 60);
    if (totalMin >= 60) return `${hours}h`;
    if (totalMin >= 1) return `${totalMin}m`;
    return `${seconds}s`;
  }
  if (style === 'axis') {
    if (safeMs === 0) return '0s';
    if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
    if (minutes > 0) return `${minutes}m`;
    return `${seconds}s`;
  }
  if (style === 'hm') {
    if (hours > 0) return `${hours}h ${minutes}m`;
    if (minutes > 0) return `${minutes}m`;
    return safeMs > 0 ? '<1m' : '0m';
  }
  // 'short'
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m`;
  return `${seconds}s`;
}

export function formatPercent(value, decimals = 0) {
  if (!Number.isFinite(value) || value <= 0) return '0%';
  if (value > 0 && value < 1 && decimals === 0) return '<1%';
  const fixed = value.toFixed(decimals);
  return `${fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed}%`;
}

export function computeDelta(current, previous) {
  const cur = Math.max(0, Number(current) || 0);
  const prev = Math.max(0, Number(previous) || 0);
  if (prev === 0) {
    return { hasBaseline: false, percent: 0, direction: cur > 0 ? 'up' : 'flat' };
  }
  const pct = ((cur - prev) / prev) * 100;
  if (Math.abs(pct) < 0.05) {
    return { hasBaseline: true, percent: 0, direction: 'flat' };
  }
  return {
    hasBaseline: true,
    percent: Math.abs(pct),
    direction: pct > 0 ? 'up' : 'down',
  };
}

export function isLimitActiveOnDate(limit, date = new Date()) {
  if (!limit || !limit.enabled) return false;
  if (!Array.isArray(limit.daysOfWeek) || limit.daysOfWeek.length === 0) return true;
  return limit.daysOfWeek.includes(date.getDay());
}

export function getLimitUsedMs(limit, dayData, domainCategories = {}, validCategoryIds = null) {
  if (!dayData || !limit) return 0;
  if (limit.type === 'site') {
    return Number(dayData.sites?.[limit.target]?.ms || 0);
  }
  if (limit.type === 'category') {
    let sum = 0;
    for (const [domain, stats] of Object.entries(dayData.sites || {})) {
      const catId = resolveCategoryId(domain, domainCategories, validCategoryIds);
      if (catId === limit.target) {
        sum += Number(stats?.ms || 0);
      }
    }
    return sum;
  }
  return 0;
}

export function aggregateRange({
  daysMap = {},
  dayKeys = [],
  prevDayKeys = [],
  categories = [],
  domainCategories = {},
  domainMeta = {},
  filterCategory = 'all',
  filterQuery = '',
}) {
  const validCategoryIds = new Set(categories.map((c) => c.id));
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  // A report-only category, never a website assignment or limit target.
  categoryMap.set(LOCAL_FILES.id, LOCAL_FILES);
  const query = (filterQuery || '').trim().toLowerCase();

  const matchesSite = (domain, catId) => {
    if (filterCategory && filterCategory !== 'all' && catId !== filterCategory) return false;
    if (query) {
      const friendly = getFriendlyName(domain, domainMeta).toLowerCase();
      if (!domain.includes(query) && !friendly.includes(query) &&
          !(isLocalFile(domain) && LOCAL_FILES.name.toLowerCase().includes(query))) return false;
    }
    return true;
  };

  const sumKeys = (keys) => {
    let totalMs = 0;
    let totalSessions = 0;
    let longestSessionMs = 0;
    let activeDays = 0;
    const hourlyMs = new Array(24).fill(0);
    const hourlySessions = new Array(24).fill(0);
    const dailySeries = [];
    const siteAcc = new Map();
    const categoryAcc = new Map();
    let busiestDay = null;

    for (const dk of keys) {
      const day = daysMap[dk];
      let dayMs = 0;
      let daySessions = 0;

      if (day && day.sites) {
        for (const [domain, stats] of Object.entries(day.sites)) {
          const ms = Number(stats?.ms || 0);
          const sessions = Number(stats?.sessions || 0);
          const longest = Number(stats?.longestMs || 0);
          const catId = resolveCategoryId(domain, domainCategories, validCategoryIds);
          if (!matchesSite(domain, catId)) continue;

          for (const [hour, count] of Object.entries(stats?.sessionHours || {})) {
            if (/^(?:[0-9]|1[0-9]|2[0-3])$/.test(hour)) hourlySessions[Number(hour)] += Number(count) || 0;
          }
          dayMs += ms;
          daySessions += sessions;
          totalMs += ms;
          totalSessions += sessions;
          if (longest > longestSessionMs) longestSessionMs = longest;

          if (stats?.hours && typeof stats.hours === 'object') {
            for (const [hKey, hMs] of Object.entries(stats.hours)) {
              const h = Number(hKey);
              if (h >= 0 && h < 24) {
                hourlyMs[h] += Number(hMs || 0);
              }
            }
          }

          let siteEntry = siteAcc.get(domain);
          if (!siteEntry) {
            siteEntry = {
              domain,
              name: getFriendlyName(domain, domainMeta),
              iconUrl: domainMeta?.[domain]?.iconUrl || '',
              categoryId: catId,
              category: categoryMap.get(catId) || categoryMap.get('uncategorized'),
              ms: 0,
              sessions: 0,
              longestMs: 0,
              hourlyMs: new Array(24).fill(0),
              dailyMs: {},
            };
            siteAcc.set(domain, siteEntry);
          }
          siteEntry.ms += ms;
          siteEntry.sessions += sessions;
          if (longest > siteEntry.longestMs) siteEntry.longestMs = longest;
          siteEntry.dailyMs[dk] = (siteEntry.dailyMs[dk] || 0) + ms;
          if (stats?.hours) {
            for (const [hKey, hMs] of Object.entries(stats.hours)) {
              const h = Number(hKey);
              if (h >= 0 && h < 24) siteEntry.hourlyMs[h] += Number(hMs || 0);
            }
          }

          categoryAcc.set(catId, (categoryAcc.get(catId) || 0) + ms);
        }
      }

      if (dayMs > 0) activeDays++;
      dailySeries.push({ dayKey: dk, ms: dayMs, sessions: daySessions });
      if (!busiestDay || dayMs > busiestDay.ms) {
        busiestDay = { dayKey: dk, ms: dayMs, sessions: daySessions };
      }
    }

    const siteList = Array.from(siteAcc.values())
      .filter((s) => s.ms > 0 || s.sessions > 0)
      .sort((a, b) => b.ms - a.ms || b.sessions - a.sessions)
      .map((s) => ({
        ...s,
        share: totalMs > 0 ? (s.ms / totalMs) * 100 : 0,
      }));

    const fileTypes = siteList.filter(row => isLocalFile(row.domain)).length;
    const websites = siteList.length - fileTypes;
    const activityCount = [
      websites && `${websites} website${websites === 1 ? '' : 's'}`,
      fileTypes && `${fileTypes} file type${fileTypes === 1 ? '' : 's'}`
    ].filter(Boolean).join(' and ') || '0 websites';

    const categoryList = Array.from(categoryAcc.entries())
      .filter(([, ms]) => ms > 0)
      .map(([catId, ms]) => {
        const cat = categoryMap.get(catId) || { id: catId, name: 'Uncategorized', color: '#938F99' };
        return {
          id: cat.id,
          name: cat.name,
          color: cat.color,
          icon: cat.icon || 'category',
          ms,
          share: totalMs > 0 ? (ms / totalMs) * 100 : 0,
        };
      })
      .sort((a, b) => b.ms - a.ms);

    let peakHour = { hour: 0, ms: 0 };
    for (let h = 0; h < 24; h++) {
      if (hourlyMs[h] > peakHour.ms) {
        peakHour = { hour: h, ms: hourlyMs[h] };
      }
    }

    const divisor = keys.length > 0 ? keys.length : 1;
    const avgDailyMs = totalMs / divisor;

    return {
      totalMs,
      totalSessions,
      longestSessionMs,
      activeDays,
      avgDailyMs,
      hourlyMs,
      hourlySessions,
      dailySeries,
      siteList,
      hasLocalFiles: fileTypes > 0,
      activityCount,
      categoryList,
      peakHour,
      busiestDay: busiestDay && busiestDay.ms > 0 ? busiestDay : null,
    };
  };

  const current = sumKeys(dayKeys);
  const previous = prevDayKeys.length > 0 ? sumKeys(prevDayKeys) : {
    totalMs: 0,
    totalSessions: 0,
    avgDailyMs: 0,
  };

  return {
    ...current,
    previous,
    deltas: {
      usage: computeDelta(current.totalMs, previous.totalMs),
      sessions: computeDelta(current.totalSessions, previous.totalSessions),
      avgDaily: computeDelta(current.avgDailyMs, previous.avgDailyMs),
    },
  };
}

export function computeStreak(daysMap = {}, minMs = 60_000, endKey = getDayKey(), startKey = '') {
  let streak = 0;
  let cursor = endKey;
  // If today has no usage yet, allow counting from yesterday so streak doesn't flash 0 at 8 AM
  if (cursor === getDayKey() && (daysMap[cursor]?.totalMs || 0) < minMs) {
    cursor = addDays(cursor, -1);
  }
  let guard = 0;
  const maxDays = Object.keys(daysMap).length;
  while (cursor >= startKey && guard <= maxDays) {
    if ((daysMap[cursor]?.totalMs || 0) >= minMs) {
      streak++;
      cursor = addDays(cursor, -1);
    } else {
      break;
    }
    guard++;
  }
  return streak;
}

export function escapeCsvCell(value) {
  let s = String(value ?? '');
  // Treat formula-like labels as text when the CSV opens in a spreadsheet.
  if (typeof value === 'string' && /^[\s\uFEFF]*[=+@\-\t\r\n]/u.test(s)) s = "'" + s;
  if (/[",\n\r]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

export function buildCsvFromRange(daysMap, dayKeys, categories, domainCategories, domainMeta) {
  const validCategoryIds = new Set(categories.map((c) => c.id));
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
  categoryMap.set(LOCAL_FILES.id, LOCAL_FILES.name);
  const rows = [['Date', 'Domain', 'Website Name', 'Category', 'Duration (seconds)', 'Duration', 'Sessions', 'Longest Session (seconds)']];

  for (const dk of dayKeys) {
    const day = daysMap[dk];
    if (!day?.sites) continue;
    const entries = Object.entries(day.sites).sort((a, b) => (b[1]?.ms || 0) - (a[1]?.ms || 0));
    for (const [domain, stats] of entries) {
      const catId = resolveCategoryId(domain, domainCategories, validCategoryIds);
      rows.push([
        dk,
        isLocalFile(domain) ? '' : domain,
        getFriendlyName(domain, domainMeta),
        categoryMap.get(catId) || 'Uncategorized',
        Math.round((stats?.ms || 0) / 1000),
        formatDuration(stats?.ms || 0, 'full'),
        stats?.sessions || 0,
        Math.round((stats?.longestMs || 0) / 1000),
      ]);
    }
  }

  return rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
}

export function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function generateId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * XSS-safe DOM builder. Never sets innerHTML.
 */
export function el(tag, attrs = null, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === null || val === undefined || val === false) continue;
      if (key === 'className') {
        node.className = val;
      } else if (key === 'style' && typeof val === 'object') {
        Object.assign(node.style, val);
      } else if (key === 'dataset' && typeof val === 'object') {
        for (const [dk, dv] of Object.entries(val)) {
          if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
        }
      } else if (key.startsWith('on') && typeof val === 'function') {
        const eventName=key.slice(2).toLowerCase();
        if (eventName==='click' && tag==='button') {
          // Serialize repeat clicks only while this button's own async operation is pending.
          let pending=false;
          node.addEventListener(eventName,async event=>{
            if (pending) return;
            pending=true;
            try {
              const work=val(event);
              if (work?.then) {
                node.setAttribute('aria-busy','true');
                await work;
              }
            } catch (err) {
              showFailure(err);
            } finally {
              node.removeAttribute('aria-busy');
              pending=false;
            }
          });
        } else node.addEventListener(eventName,val);
      } else if (key === 'checked' || key === 'disabled' || key === 'selected' || key === 'readOnly' || key === 'required') {
        node[key] = Boolean(val);
      } else if (key === 'value') {
        node.value = val;
      } else if (val === true) {
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, String(val));
      }
    }
  }
  const append = (child) => {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) {
      child.forEach(append);
    } else if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
  };
  children.forEach(append);
  return node;
}

export function clearEl(node) {
  while (node && node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

export function formatBytes(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

// Keyboard equivalent for interactive rows and legends with rich content.
export function actionKeys(event) {
  if (event.target !== event.currentTarget || !['Enter', ' '].includes(event.key)) return;
  event.preventDefault();
  event.currentTarget.click();
}

// A last-resort visible error for rejected asynchronous event handlers.
export function installErrorFeedback() {
  window.addEventListener('unhandledrejection',event=>{
    event.preventDefault();
    showFailure(event.reason);
  });
}

export function showFailure(error) {
  let box = document.getElementById('actionError');
  if (!box) {
    box = el('div',{id:'actionError',className:'action-error',role:'alert'});
    document.body.appendChild(box);
  }
  box.replaceChildren(el('span',null,error?.message || 'Action failed. Retry or check Fix Problems.'),
    el('button',{type:'button','aria-label':'Dismiss error',onClick:()=>box.remove()},'×'));
}
