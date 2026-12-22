// Service worker for Tab Suspender & Manager.

import { getSettings, saveSettings, setupAutoSuspension, disableAutoSuspension } from './settings.js';
import { detectDuplicateTabs, isRestorableUrl, shouldExcludeTab } from './utils.js';

const AUTO_ALARM = 'autoSuspend';
const ACTIVITY_KEY = 'tabLastActive';
const SNAPSHOT_KEY = 'lastTabsSnapshot';
const PENDING_DUPLICATES_KEY = 'pendingFindDuplicates';

function normalizeTab(tab) {
  return { url: tab.url, title: tab.title || '' };
}

/* ----------------------------------------------------------- auto-suspend */

async function ensureAutoSuspendAlarm() {
  try {
    const settings = await getSettings();
    const existing = await chrome.alarms.get(AUTO_ALARM);
    if (!settings.autoSuspendEnabled) {
      if (existing) await chrome.alarms.clear(AUTO_ALARM);
      return;
    }
    if (!existing || Number(existing.periodInMinutes) !== settings.autoSuspendMinutes) {
      await setupAutoSuspension(settings.autoSuspendMinutes);
    }
  } catch (error) {
    console.error('Failed to initialize auto-suspension:', error);
  }
}

let activityQueue = Promise.resolve();

function updateActivity(mutator) {
  const run = activityQueue.then(async () => {
    const result = await chrome.storage.session.get(ACTIVITY_KEY);
    const map = result[ACTIVITY_KEY] && typeof result[ACTIVITY_KEY] === 'object'
      ? { ...result[ACTIVITY_KEY] }
      : {};
    mutator(map);
    const keys = Object.keys(map);
    if (keys.length > 500) {
      keys.sort((a, b) => (map[a] || 0) - (map[b] || 0));
      for (const key of keys.slice(0, keys.length - 500)) delete map[key];
    }
    await chrome.storage.session.set({ [ACTIVITY_KEY]: map });
  });
  activityQueue = run.catch(() => {});
  return run;
}

function touchTab(tabId) {
  if (typeof tabId !== 'number' || tabId < 0) return Promise.resolve();
  return updateActivity((map) => { map[tabId] = Date.now(); });
}

chrome.tabs.onActivated.addListener((info) => { touchTab(info.tabId); });
chrome.tabs.onCreated.addListener((tab) => { if (tab.id != null) touchTab(tab.id); });
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'complete' || typeof changeInfo.url === 'string') {
    touchTab(tabId);
  }
});
chrome.tabs.onRemoved.addListener((tabId) => {
  updateActivity((map) => { delete map[tabId]; });
});
chrome.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
  updateActivity((map) => {
    delete map[removedTabId];
    map[addedTabId] = Date.now();
  });
});

async function suspendTabs(tabIds) {
  const ids = Array.isArray(tabIds) ? tabIds : [];
  let suspended = 0;
  let skipped = 0;
  let failed = 0;

  for (const tabId of ids) {
    let tab;
    try {
      tab = await chrome.tabs.get(tabId);
    } catch (error) {
      failed += 1;
      continue;
    }
    if (!tab || shouldExcludeTab(tab, [])) {
      skipped += 1;
      continue;
    }
    try {
      await chrome.tabs.discard(tabId);
      suspended += 1;
    } catch (error) {
      failed += 1;
    }
  }
  return { suspended, skipped, failed };
}

async function handleAutoSuspend() {
  const settings = await getSettings();
  if (!settings.autoSuspendEnabled) return;

  const now = Date.now();
  const threshold = settings.autoSuspendMinutes * 60000;
  const tabs = await chrome.tabs.query({});
  const stored = await chrome.storage.session.get(ACTIVITY_KEY);
  const activity = stored[ACTIVITY_KEY] && typeof stored[ACTIVITY_KEY] === 'object'
    ? { ...stored[ACTIVITY_KEY] }
    : {};
  let activityChanged = false;
  let suspendedCount = 0;

  for (const tab of tabs) {
    if (shouldExcludeTab(tab, settings.whitelistDomains)) continue;
    const last = Number(activity[tab.id]) || 0;
    if (!last) {
      activity[tab.id] = now;
      activityChanged = true;
      continue;
    }
    if (now - last < threshold) continue;
    try {
      await chrome.tabs.discard(tab.id);
      suspendedCount += 1;
    } catch (error) {
      /* Tab may have become active or closed. */
    }
  }

  if (activityChanged) {
    await chrome.storage.session.set({ [ACTIVITY_KEY]: activity });
  }

  if (suspendedCount > 0 && settings.showNotifications) {
    try {
      await chrome.notifications.create('auto-suspend-' + now, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon48.png'),
        title: 'Tab Manager',
        message: `Suspended ${suspendedCount} inactive tab(s)`
      });
    } catch (error) {
      console.warn('Could not show notification:', error);
    }
  }
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === AUTO_ALARM) {
    handleAutoSuspend().catch((error) => console.error('Auto-suspension failed:', error));
  }
});

/* ------------------------------------------------------------- sessions */

async function saveSession(session) {
  const result = await chrome.storage.local.get(['sessions']);
  const sessions = Array.isArray(result.sessions) ? result.sessions : [];
  sessions.push(session);
  await chrome.storage.local.set({ sessions });
  return session;
}

async function restoreSession(sessionId, options = {}) {
  const result = await chrome.storage.local.get(['sessions']);
  const sessions = Array.isArray(result.sessions) ? result.sessions : [];
  const session = sessions.find((item) => item.id === sessionId);
  if (!session) throw new Error('Session not found');

  const tabs = Array.isArray(session.tabs) ? session.tabs : [];
  const restorable = tabs.filter((tab) => tab && isRestorableUrl(tab.url));
  let restored = 0;
  let skipped = tabs.length - restorable.length;

  if (options.newWindow && restorable.length) {
    const win = await chrome.windows.create({ url: restorable[0].url, focused: true });
    if (!win || win.id == null) throw new Error('Failed to open new window');
    restored += 1;
    for (const tab of restorable.slice(1)) {
      try {
        await chrome.tabs.create({ url: tab.url, windowId: win.id, active: false });
        restored += 1;
      } catch (error) {
        skipped += 1;
      }
    }
    return { restored, skipped };
  }

  for (const tab of restorable) {
    try {
      await chrome.tabs.create({ url: tab.url, active: false });
      restored += 1;
    } catch (error) {
      skipped += 1;
    }
  }
  return { restored, skipped };
}

async function deleteSession(sessionId) {
  const result = await chrome.storage.local.get(['sessions']);
  const sessions = Array.isArray(result.sessions) ? result.sessions : [];
  await chrome.storage.local.set({ sessions: sessions.filter((item) => item.id !== sessionId) });
  return true;
}

/* ------------------------------------------------- auto-save on close */

let snapshotQueue = Promise.resolve();

function snapshotTabs() {
  const run = snapshotQueue.then(async () => {
    const settings = await getSettings();
    if (!settings.autoSaveEnabled) return;
    const tabs = await chrome.tabs.query({ currentWindow: true });
    const list = tabs.filter((tab) => isRestorableUrl(tab.url)).map(normalizeTab);
    if (!list.length) return;
    await chrome.storage.local.set({
      [SNAPSHOT_KEY]: { at: Date.now(), tabs: list }
    });
  });
  snapshotQueue = run.catch(() => {});
  return run;
}

async function promoteSnapshot() {
  const settings = await getSettings();
  if (!settings.autoSaveEnabled) {
    await chrome.storage.local.remove(SNAPSHOT_KEY);
    return;
  }
  const result = await chrome.storage.local.get([SNAPSHOT_KEY, 'sessions']);
  const snapshot = result[SNAPSHOT_KEY];
  if (!snapshot || !Array.isArray(snapshot.tabs) || !snapshot.tabs.length) return;

  let sessions = Array.isArray(result.sessions) ? result.sessions : [];
  const at = Number(snapshot.at) || Date.now();
  sessions.push({
    id: 'auto_' + Date.now().toString(36),
    name: 'Auto-save ' + new Date(at).toLocaleString(),
    createdAt: at,
    auto: true,
    tabs: snapshot.tabs.filter((tab) => tab && isRestorableUrl(tab.url)).map(normalizeTab)
  });

  const autoSessions = sessions.filter((session) => session.auto);
  if (autoSessions.length > settings.autoSaveLimit) {
    const removeIds = new Set(
      autoSessions.slice(0, autoSessions.length - settings.autoSaveLimit).map((session) => session.id)
    );
    sessions = sessions.filter((session) => !removeIds.has(session.id));
  }

  await chrome.storage.local.set({ sessions });
  await chrome.storage.local.remove(SNAPSHOT_KEY);
}

['onCreated', 'onMoved', 'onAttached', 'onDetached', 'onReplaced'].forEach((eventName) => {
  chrome.tabs[eventName].addListener(() => { snapshotTabs(); });
});
chrome.tabs.onRemoved.addListener((tabId, removeInfo) => {
  if (!removeInfo || !removeInfo.isWindowClosing) snapshotTabs();
});
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'complete' || typeof changeInfo.url === 'string') snapshotTabs();
});

/* ---------------------------------------------------------- lifecycle */

chrome.runtime.onInstalled.addListener(() => {
  ensureAutoSuspendAlarm();
  snapshotTabs();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAutoSuspendAlarm();
  try {
    await promoteSnapshot();
  } catch (error) {
    console.error('Failed to promote auto-save snapshot:', error);
  }
  snapshotTabs();
});

ensureAutoSuspendAlarm();

/* ------------------------------------------------------------- commands */

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'suspend_all_tabs') {
    try {
      const tabs = await chrome.tabs.query({ currentWindow: true });
      const result = await suspendTabs(tabs.map((tab) => tab.id));
      const settings = await getSettings();
      if (result.suspended > 0 && settings.showNotifications) {
        await chrome.notifications.create('suspend-all-' + Date.now(), {
          type: 'basic',
          iconUrl: chrome.runtime.getURL('icons/icon48.png'),
          title: 'Tab Manager',
          message: `Suspended ${result.suspended} tab(s)`
        }).catch(() => {});
      }
    } catch (error) {
      console.error('Failed to suspend all tabs:', error);
    }
  } else if (command === 'find_duplicates') {
    try {
      await chrome.storage.session.set({ [PENDING_DUPLICATES_KEY]: Date.now() });
      if (typeof chrome.action.openPopup === 'function') {
        try {
          await chrome.action.openPopup();
          return;
        } catch (error) {
          console.warn('Could not open popup:', error);
        }
      }
      await chrome.storage.session.remove(PENDING_DUPLICATES_KEY);
      const tabs = await chrome.tabs.query({ currentWindow: true });
      const result = detectDuplicateTabs(tabs);
      const message = result.duplicateGroups > 0
        ? `Found ${result.duplicateGroups} duplicate group(s) with ${result.totalDuplicates} extra tab(s)`
        : 'No duplicate tabs found';
      await chrome.notifications.create('duplicates-' + Date.now(), {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon48.png'),
        title: 'Tab Manager',
        message
      }).catch(() => {});
    } catch (error) {
      console.error('Failed to find duplicate tabs:', error);
    }
  } else if (command === 'toggle_dark_mode') {
    try {
      const settings = await getSettings();
      await saveSettings({ darkMode: !settings.darkMode });
    } catch (error) {
      console.error('Failed to toggle dark mode:', error);
    }
  }
});

/* ------------------------------------------------------------- messages */

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || typeof request.action !== 'string') return undefined;

  if (request.action === 'suspendTabs') {
    suspendTabs(request.tabIds)
      .then((result) => sendResponse({ success: true, ...result }))
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (request.action === 'saveSession') {
    saveSession(request.session)
      .then((session) => sendResponse({ success: true, session }))
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (request.action === 'restoreSession') {
    restoreSession(request.sessionId, { newWindow: Boolean(request.newWindow) })
      .then((result) => sendResponse({ success: true, ...result }))
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (request.action === 'deleteSession') {
    deleteSession(request.sessionId)
      .then(() => sendResponse({ success: true }))
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true;
  }

  return undefined;
});
