import { normalizeUrl } from './utils.js';

// Keep only what is needed to identify a target. In particular, never pass
// a tab object, path, query, title, file URL or credentials to a form.
export function websiteTarget(tab) {
  if (!tab?.active || tab.incognito || tab.discarded || tab.pendingUrl ||
      !Number.isInteger(tab.id) || tab.id < 0 || !Number.isInteger(tab.windowId) || tab.windowId < 0) return null;
  const {isTrackable, domain} = normalizeUrl(tab.url);
  return isTrackable ? {tabId:tab.id, windowId:tab.windowId, domain} : null;
}

export async function currentWebsite() {
  try {
    const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
    return websiteTarget(tab);
  } catch {
    return null;
  }
}
