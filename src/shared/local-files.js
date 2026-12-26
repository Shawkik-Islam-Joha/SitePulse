// These fixed keys are not hostnames. They are valid only in activity records,
// never as website rules, browser destinations or favicon requests.
export const LOCAL_FILES = Object.freeze({
  id: 'local:files', name: 'Local Files', color: '#78D6C6', icon: 'folder'
});
const types = new Map([
  ['local:pdf',   { name: 'Local PDFs',   icon: 'newspaper', suffixes: 'pdf' }],
  ['local:html',  { name: 'Local HTML',   icon: 'code', suffixes: 'html htm xhtml mhtml mht' }],
  ['local:image', { name: 'Local images', icon: 'image', suffixes: 'png jpg jpeg jfif gif webp avif svg bmp ico apng' }],
  ['local:video', { name: 'Local videos', icon: 'play_circle', suffixes: 'mp4 m4v webm ogv mov mkv' }],
  ['local:audio', { name: 'Local audio',  icon: 'play', suffixes: 'mp3 m4a wav ogg oga opus flac aac' }],
  ['local:text',  { name: 'Local text',   icon: 'newspaper', suffixes: 'txt md csv log json xml css js' }],
  ['local:other', { name: 'Other local files',  icon: 'folder', suffixes: '' }]
]);
const bySuffix = new Map();
for (const [key, type] of types) {
  for (const suffix of type.suffixes.split(' ')) if (suffix) bySuffix.set(suffix, key);
}

export const isLocalFile = key => types.has(key);
export const fileLabel = key => types.get(key)?.name;
export const fileIcon = key => types.get(key)?.icon;

// Called only after both switches are on. Never return the tab, URL, title,
// filename, an arbitrary suffix or any other value derived from the path.
export function localFileKey(rawUrl) {
  if (typeof rawUrl !== 'string' || !/^file:\/\/\//i.test(rawUrl)) return '';
  try {
    const { pathname, hostname } = new URL(rawUrl);
    if (hostname || pathname.startsWith('//') || pathname.endsWith('/')) return '';
    const leaf = decodeURIComponent(pathname.slice(pathname.lastIndexOf('/') + 1));
    if (!leaf || /[/\\\0]/.test(leaf)) return '';
    const suffix = /\.([a-z0-9]+)$/i.exec(leaf)?.[1].toLowerCase();
    return bySuffix.get(suffix) || 'local:other';
  } catch {
    return '';
  }
}

export const FILE_KEYS = Object.freeze([...types.keys()]);
export function fileEnabled(settings, key) {
  return settings.trackLocalFiles && isLocalFile(key) && !settings.excludedFileTypes.includes(key);
}
