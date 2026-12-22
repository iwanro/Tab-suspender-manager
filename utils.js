// Shared pure helpers for Tab Suspender & Manager.

export function normalizeWhitelist(list) {
  return (Array.isArray(list) ? list : [])
    .map((domain) => String(domain || '').trim().toLowerCase().replace(/^www\./, ''))
    .filter(Boolean);
}

export function hostnameOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch (error) {
    return '';
  }
}

export function isWhitelisted(url, whitelist) {
  const host = hostnameOf(url);
  if (!host) return false;
  return normalizeWhitelist(whitelist).some((domain) => host === domain || host.endsWith('.' + domain));
}

export function isRestorableUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

export function isSuspendableUrl(url) {
  return typeof url === 'string' && /^(https?|file):/i.test(url);
}

export function shouldExcludeTab(tab, whitelist) {
  if (!tab) return true;
  if (tab.pinned) return true;
  if (tab.active) return true;
  if (tab.discarded) return true;
  if (tab.audible) return true;
  if (tab.autoDiscardable === false) return true;
  if (!isSuspendableUrl(tab.url)) return true;
  return isWhitelisted(tab.url, whitelist);
}

/**
 * Detects duplicate tabs based on exact URL.
 * @param {Array} tabs
 * @returns {{duplicates: Array, totalDuplicates: number, duplicateGroups: number}}
 */
export function detectDuplicateTabs(tabs) {
  const urlMap = new Map();
  (tabs || []).forEach((tab) => {
    const url = tab.url || '';
    if (!url || url.startsWith('chrome://') || url.startsWith('chrome-extension://')) return;
    if (!urlMap.has(url)) urlMap.set(url, []);
    urlMap.get(url).push(tab);
  });

  const duplicates = [];
  urlMap.forEach((tabGroup, url) => {
    if (tabGroup.length > 1) {
      duplicates.push({ url, tabs: tabGroup, count: tabGroup.length });
    }
  });

  return {
    duplicates,
    totalDuplicates: duplicates.reduce((sum, group) => sum + group.count - 1, 0),
    duplicateGroups: duplicates.length
  };
}

export function calculateTabStatistics(tabs) {
  const list = Array.isArray(tabs) ? tabs : [];
  return {
    totalTabs: list.length,
    suspendedTabs: list.filter((tab) => tab.discarded).length
  };
}

export function calculateGroupStatistics(tabs) {
  const domains = new Set();
  (tabs || []).forEach((tab) => {
    const host = hostnameOf(tab.url || '');
    if (host) domains.add(host);
  });
  return { totalGroups: domains.size };
}

export function toggleDarkMode(enable) {
  if (typeof document === 'undefined' || !document.body) return;
  document.body.classList.toggle('dark-mode', Boolean(enable));
  document.body.classList.toggle('light-mode', !enable);
}

export async function isDarkModeEnabled() {
  const result = await chrome.storage.local.get(['darkMode']);
  return Boolean(result.darkMode);
}
