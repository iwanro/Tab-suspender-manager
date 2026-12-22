// Unit tests for Tab Suspender & Manager (Node built-in test runner, no dependencies).

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizeWhitelist,
  hostnameOf,
  isWhitelisted,
  isRestorableUrl,
  isSuspendableUrl,
  shouldExcludeTab,
  detectDuplicateTabs,
  calculateTabStatistics,
  calculateGroupStatistics,
  toggleDarkMode,
  isDarkModeEnabled
} from '../utils.js';
import {
  DEFAULT_SETTINGS,
  getSettings,
  saveSettings,
  setupAutoSuspension,
  resetSettings
} from '../settings.js';
import { createTabGroup, groupTabsByDomain, ungroupAllTabs } from '../grouping.js';
import { createChromeMock } from './chrome-mock.mjs';

function withChrome(options, fn) {
  return async () => {
    const mock = createChromeMock(options);
    const previous = globalThis.chrome;
    globalThis.chrome = mock.chrome;
    try {
      await fn(mock);
    } finally {
      if (previous === undefined) delete globalThis.chrome;
      else globalThis.chrome = previous;
    }
  };
}

async function withSilencedConsoleError(fn) {
  const original = console.error;
  console.error = () => {};
  try {
    await fn();
  } finally {
    console.error = original;
  }
}

/* --------------------------------------------------------------- utils */

test('utils: normalizeWhitelist trims, lowercases, strips www and drops empties', () => {
  assert.deepEqual(
    normalizeWhitelist(['  WWW.Gmail.com ', '', null, 'slack.com', 'example.org']),
    ['gmail.com', 'slack.com', 'example.org']
  );
  assert.deepEqual(normalizeWhitelist('gmail.com'), []);
  assert.deepEqual(normalizeWhitelist(null), []);
});

test('utils: hostnameOf parses valid URLs and returns empty string for invalid input', () => {
  assert.equal(hostnameOf('https://WWW.Example.com:8080/path?q=1'), 'www.example.com');
  assert.equal(hostnameOf('http://sub.example.org/'), 'sub.example.org');
  assert.equal(hostnameOf('not a url'), '');
  assert.equal(hostnameOf(''), '');
  assert.equal(hostnameOf(undefined), '');
});

test('utils: isWhitelisted matches exact hosts and subdomains only', () => {
  const whitelist = ['gmail.com', 'www.example.org'];

  assert.equal(isWhitelisted('https://gmail.com/mail', whitelist), true);
  assert.equal(isWhitelisted('https://mail.gmail.com/', whitelist), true);
  assert.equal(isWhitelisted('https://GMAIL.com/', ['Gmail.COM']), true);
  assert.equal(isWhitelisted('https://example.org/', whitelist), true);
  assert.equal(isWhitelisted('https://www.example.org/', whitelist), true);
  assert.equal(isWhitelisted('https://a.b.example.org/', whitelist), true);

  assert.equal(isWhitelisted('https://notgmail.com/', whitelist), false);
  assert.equal(isWhitelisted('https://gmail.com.evil.com/', whitelist), false);
  assert.equal(isWhitelisted('https://example.com/', whitelist), false);
  assert.equal(isWhitelisted('https://gmail.com/', []), false);
  assert.equal(isWhitelisted('not a url', whitelist), false);
});

test('utils: isRestorableUrl accepts only http(s) URLs', () => {
  assert.equal(isRestorableUrl('http://example.com'), true);
  assert.equal(isRestorableUrl('https://example.com/path'), true);
  assert.equal(isRestorableUrl('HTTPS://EXAMPLE.COM'), true);
  assert.equal(isRestorableUrl('file:///tmp/a.html'), false);
  assert.equal(isRestorableUrl('chrome://extensions'), false);
  assert.equal(isRestorableUrl('about:blank'), false);
  assert.equal(isRestorableUrl(''), false);
  assert.equal(isRestorableUrl(null), false);
});

test('utils: isSuspendableUrl accepts http(s) and file URLs', () => {
  assert.equal(isSuspendableUrl('http://example.com'), true);
  assert.equal(isSuspendableUrl('https://example.com'), true);
  assert.equal(isSuspendableUrl('file:///tmp/a.html'), true);
  assert.equal(isSuspendableUrl('FILE:///tmp/a.html'), true);
  assert.equal(isSuspendableUrl('chrome://extensions'), false);
  assert.equal(isSuspendableUrl('chrome-extension://abc/popup.html'), false);
  assert.equal(isSuspendableUrl('about:blank'), false);
  assert.equal(isSuspendableUrl('javascript:void(0)'), false);
  assert.equal(isSuspendableUrl(undefined), false);
});

test('utils: shouldExcludeTab protects pinned, active, discarded, audible, non-discardable and whitelisted tabs', () => {
  const allowed = {
    url: 'https://example.com/page',
    pinned: false,
    active: false,
    discarded: false,
    audible: false,
    autoDiscardable: true
  };

  assert.equal(shouldExcludeTab(allowed, []), false);
  assert.equal(shouldExcludeTab({ ...allowed, autoDiscardable: undefined }, []), false);
  assert.equal(shouldExcludeTab({ ...allowed, url: 'file:///tmp/a.html' }, []), false);

  assert.equal(shouldExcludeTab(null, []), true);
  assert.equal(shouldExcludeTab({ ...allowed, pinned: true }, []), true);
  assert.equal(shouldExcludeTab({ ...allowed, active: true }, []), true);
  assert.equal(shouldExcludeTab({ ...allowed, discarded: true }, []), true);
  assert.equal(shouldExcludeTab({ ...allowed, audible: true }, []), true);
  assert.equal(shouldExcludeTab({ ...allowed, autoDiscardable: false }, []), true);
  assert.equal(shouldExcludeTab({ ...allowed, url: 'chrome://extensions' }, []), true);
  assert.equal(shouldExcludeTab({ ...allowed, url: undefined }, []), true);
  assert.equal(shouldExcludeTab({ ...allowed, url: 'https://docs.google.com/doc' }, ['google.com']), true);
});

test('utils: detectDuplicateTabs groups exact URLs and ignores browser/internal pages', () => {
  const tabs = [
    { id: 1, url: 'https://a.com/x' },
    { id: 2, url: 'https://a.com/x' },
    { id: 3, url: 'https://a.com/x' },
    { id: 4, url: 'https://b.com/' },
    { id: 5, url: 'https://a.com/x/' },
    { id: 6, url: 'https://b.com/' },
    { id: 7, url: 'chrome://extensions' },
    { id: 8, url: 'chrome://extensions' },
    { id: 9, url: 'chrome-extension://abc/popup.html' },
    { id: 10, url: 'chrome-extension://abc/popup.html' },
    { id: 11 }
  ];

  const result = detectDuplicateTabs(tabs);
  assert.equal(result.duplicateGroups, 2);
  assert.equal(result.totalDuplicates, 3);
  assert.deepEqual(result.duplicates.map((group) => group.url), ['https://a.com/x', 'https://b.com/']);
  assert.deepEqual(result.duplicates[0].tabs.map((tab) => tab.id), [1, 2, 3]);
  assert.equal(result.duplicates[0].count, 3);
  assert.deepEqual(result.duplicates[1].tabs.map((tab) => tab.id), [4, 6]);

  assert.deepEqual(detectDuplicateTabs([]), { duplicates: [], totalDuplicates: 0, duplicateGroups: 0 });
  assert.deepEqual(detectDuplicateTabs(null), { duplicates: [], totalDuplicates: 0, duplicateGroups: 0 });
});

test('utils: calculateTabStatistics and calculateGroupStatistics', () => {
  assert.deepEqual(
    calculateTabStatistics([{ discarded: true }, { discarded: false }, {}]),
    { totalTabs: 3, suspendedTabs: 1 }
  );
  assert.deepEqual(calculateTabStatistics(null), { totalTabs: 0, suspendedTabs: 0 });

  assert.deepEqual(
    calculateGroupStatistics([
      { url: 'https://www.example.com' },
      { url: 'https://example.com' },
      { url: 'https://example.com/a' },
      { url: 'not a url' },
      {}
    ]),
    { totalGroups: 2 }
  );
  assert.deepEqual(calculateGroupStatistics(null), { totalGroups: 0 });
});

test('utils: toggleDarkMode updates body classes when a document exists and is a no-op otherwise', () => {
  const calls = [];
  const previousDocument = globalThis.document;
  globalThis.document = {
    body: {
      classList: {
        toggle(name, force) {
          calls.push([name, force]);
        }
      }
    }
  };
  try {
    toggleDarkMode(true);
    toggleDarkMode(false);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
  assert.deepEqual(calls, [
    ['dark-mode', true],
    ['light-mode', false],
    ['dark-mode', false],
    ['light-mode', true]
  ]);
  assert.equal(toggleDarkMode(true), undefined);
});

test('utils: isDarkModeEnabled reads the darkMode storage flag', withChrome({ local: { darkMode: true } }, async (mock) => {
  assert.equal(await isDarkModeEnabled(), true);
  await mock.chrome.storage.local.set({ darkMode: false });
  assert.equal(await isDarkModeEnabled(), false);
}));

/* ------------------------------------------------------------ settings */

test('settings: getSettings returns defaults when nothing is stored', withChrome({}, async () => {
  assert.deepEqual(await getSettings(), DEFAULT_SETTINGS);
}));

test('settings: getSettings merges partial settings and clamps numeric values', withChrome({
  local: {
    settings: {
      autoSuspendMinutes: '0.1',
      autoSaveLimit: 99,
      darkMode: 1,
      compactView: 'yes',
      whitelistDomains: ['  Example.COM ', '', 'Docs.Google.com '],
      unknownKey: true
    }
  }
}, async () => {
  const settings = await getSettings();
  assert.equal(settings.autoSuspendMinutes, 0.5);
  assert.equal(settings.autoSaveLimit, 10);
  assert.equal(settings.darkMode, true);
  assert.equal(settings.compactView, true);
  assert.equal(settings.autoSuspendEnabled, false);
  assert.equal(settings.autoSaveEnabled, true);
  assert.equal(settings.showStatistics, true);
  assert.equal(settings.showNotifications, true);
  assert.deepEqual(settings.whitelistDomains, ['example.com', 'docs.google.com']);
}));

test('settings: getSettings clamps upper/lower bounds and falls back on invalid numbers', withChrome({
  local: {
    settings: { autoSuspendMinutes: 5000, autoSaveLimit: 0, whitelistDomains: 'gmail.com' }
  }
}, async (mock) => {
  const settings = await getSettings();
  assert.equal(settings.autoSuspendMinutes, 1440);
  assert.equal(settings.autoSaveLimit, 1);
  assert.deepEqual(settings.whitelistDomains, []);

  await mock.chrome.storage.local.set({
    settings: { autoSuspendMinutes: 'abc', autoSaveLimit: 'abc', autoSaveEnabled: 0, showNotifications: 0 }
  });
  const invalid = await getSettings();
  assert.equal(invalid.autoSuspendMinutes, 5);
  assert.equal(invalid.autoSaveLimit, 10);
  assert.equal(invalid.autoSaveEnabled, false);
  assert.equal(invalid.showNotifications, false);

  await mock.chrome.storage.local.set({ settings: { autoSaveLimit: 4.6 } });
  assert.equal((await getSettings()).autoSaveLimit, 5);
}));

test('settings: getSettings falls back to defaults when storage fails', async () => {
  const mock = createChromeMock();
  mock.chrome.storage.local.get = async () => { throw new Error('storage unavailable'); };
  const previous = globalThis.chrome;
  globalThis.chrome = mock.chrome;
  try {
    await withSilencedConsoleError(async () => {
      assert.deepEqual(await getSettings(), DEFAULT_SETTINGS);
    });
  } finally {
    if (previous === undefined) delete globalThis.chrome;
    else globalThis.chrome = previous;
  }
});

test('settings: saveSettings enables the alarm, only touches it when alarm-related settings change', withChrome({}, async (mock) => {
  const { chrome, state, calls } = mock;

  const enabled = await saveSettings({ autoSuspendEnabled: true, autoSuspendMinutes: 10 });
  assert.equal(enabled.autoSuspendEnabled, true);
  assert.equal(enabled.autoSuspendMinutes, 10);
  assert.equal(state.local.settings.autoSuspendEnabled, true);
  assert.equal(state.local.darkMode, false);
  assert.deepEqual(calls.alarmsCreate, [{ name: 'autoSuspend', delayInMinutes: 10, periodInMinutes: 10 }]);
  assert.deepEqual(calls.alarmsClear, ['autoSuspend']);
  assert.equal(state.alarms.get('autoSuspend').periodInMinutes, 10);

  await saveSettings({ compactView: true });
  assert.equal(calls.alarmsCreate.length, 1);
  assert.equal(calls.alarmsClear.length, 1);
  assert.equal((await getSettings()).compactView, true);

  await saveSettings({ autoSuspendMinutes: 30 });
  assert.equal(calls.alarmsCreate.length, 2);
  assert.deepEqual(calls.alarmsCreate[1], { name: 'autoSuspend', delayInMinutes: 30, periodInMinutes: 30 });
  assert.equal(calls.alarmsClear.length, 2);
  assert.equal(state.alarms.get('autoSuspend').periodInMinutes, 30);

  await saveSettings({ autoSuspendEnabled: false });
  assert.equal(calls.alarmsCreate.length, 2);
  assert.equal(calls.alarmsClear.length, 3);
  assert.equal(state.alarms.size, 0);

  await saveSettings({ darkMode: true });
  assert.equal(calls.alarmsCreate.length, 2);
  assert.equal(calls.alarmsClear.length, 3);
  assert.equal(state.local.darkMode, true);
  assert.equal((await getSettings()).darkMode, true);

  const clamped = await saveSettings({
    autoSuspendMinutes: 0.01,
    autoSaveLimit: 0,
    whitelistDomains: ['Example.com', '   ', 'Docs.Google.com ']
  });
  assert.equal(clamped.autoSuspendMinutes, 0.5);
  assert.equal(clamped.autoSaveLimit, 1);
  assert.deepEqual(clamped.whitelistDomains, ['example.com', 'docs.google.com']);

  await saveSettings({ autoSuspendEnabled: true, autoSuspendMinutes: 0.01 });
  assert.deepEqual(calls.alarmsCreate.at(-1), { name: 'autoSuspend', delayInMinutes: 0.5, periodInMinutes: 0.5 });
}));

test('settings: resetSettings restores defaults and disables auto-suspension', withChrome({}, async (mock) => {
  const { state, calls } = mock;

  await saveSettings({
    autoSuspendEnabled: true,
    autoSuspendMinutes: 15,
    darkMode: true,
    compactView: true,
    whitelistDomains: ['example.com']
  });
  assert.equal(state.alarms.size, 1);
  const createsBeforeReset = calls.alarmsCreate.length;

  const defaults = await resetSettings();
  assert.deepEqual(defaults, DEFAULT_SETTINGS);
  assert.deepEqual(state.local.settings, DEFAULT_SETTINGS);
  assert.equal(state.local.darkMode, false);
  assert.equal(state.alarms.size, 0);
  assert.equal(calls.alarmsCreate.length, createsBeforeReset);
  assert.equal(calls.alarmsClear.at(-1), 'autoSuspend');
}));

test('settings: setupAutoSuspension recreates the autoSuspend alarm with the given period', withChrome({}, async (mock) => {
  const { state, calls } = mock;
  await setupAutoSuspension(5);
  assert.deepEqual(state.alarms.get('autoSuspend'), {
    name: 'autoSuspend',
    delayInMinutes: 5,
    periodInMinutes: 5
  });
  assert.deepEqual(calls.alarmsClear, ['autoSuspend']);
}));

/* ------------------------------------------------------------ grouping */

test('grouping: groupTabsByDomain creates new groups and reuses existing groups by title', withChrome({
  tabs: [
    { id: 1, windowId: 1, url: 'https://example.com/a' },
    { id: 2, windowId: 1, url: 'https://www.example.com/b' },
    { id: 3, windowId: 1, url: 'https://news.example.org/1' },
    { id: 4, windowId: 1, url: 'https://news.example.org/2' },
    { id: 5, windowId: 1, url: 'https://single.example.net/' },
    { id: 6, windowId: 1, url: 'https://example.com/pinned', pinned: true },
    { id: 7, windowId: 1, url: 'chrome://extensions' },
    { id: 8, windowId: 1, url: 'file:///tmp/a.html' },
    { id: 9, windowId: 1, url: 'https://github.com/a' },
    { id: 10, windowId: 1, url: 'https://github.com/b' }
  ],
  groups: [{ id: 50, title: 'github.com', windowId: 1, color: 'red' }]
}, async (mock) => {
  const { state, calls } = mock;
  const result = await groupTabsByDomain();

  assert.deepEqual(result, { groupsCreated: 2, groupsMoved: 1 });
  assert.deepEqual(calls.tabsGroup, [
    { tabIds: [1, 2] },
    { tabIds: [3, 4] },
    { groupId: 50, tabIds: [9, 10] }
  ]);
  assert.deepEqual(calls.tabGroupsUpdate, [
    { groupId: 100, title: 'example.com', color: 'blue' },
    { groupId: 101, title: 'news.example.org', color: 'green' }
  ]);

  const groupIdOf = (id) => state.tabs.find((tab) => tab.id === id).groupId;
  assert.equal(groupIdOf(1), 100);
  assert.equal(groupIdOf(2), 100);
  assert.equal(groupIdOf(3), 101);
  assert.equal(groupIdOf(4), 101);
  assert.equal(groupIdOf(5), -1);
  assert.equal(groupIdOf(6), -1);
  assert.equal(groupIdOf(7), -1);
  assert.equal(groupIdOf(8), -1);
  assert.equal(groupIdOf(9), 50);
  assert.equal(groupIdOf(10), 50);
  assert.equal(state.groups.find((group) => group.id === 50).color, 'red');
}));

test('grouping: groupTabsByDomain reports zero counts when no domain qualifies', withChrome({
  tabs: [
    { id: 1, windowId: 1, url: 'https://a.com/' },
    { id: 2, windowId: 1, url: 'https://b.com/' },
    { id: 3, windowId: 1, url: 'https://a.com/pinned', pinned: true }
  ],
  groups: [{ id: 50, title: 'a.com', windowId: 1 }]
}, async (mock) => {
  const result = await groupTabsByDomain();
  assert.deepEqual(result, { groupsCreated: 0, groupsMoved: 0 });
  assert.equal(mock.calls.tabsGroup.length, 0);
  assert.equal(mock.calls.tabGroupsUpdate.length, 0);
}));

test('grouping: createTabGroup truncates the title and skips empty tab lists', withChrome({
  tabs: [{ id: 1, windowId: 1 }, { id: 2, windowId: 1 }]
}, async (mock) => {
  assert.equal(await createTabGroup('Title', [], 'blue'), null);
  assert.equal(mock.calls.tabsGroup.length, 0);

  const name = 'A very long domain title that exceeds forty characters';
  const group = await createTabGroup(name, [1, 2], 'purple');
  assert.equal(group.title, name.slice(0, 40));
  assert.equal(group.color, 'purple');
  assert.equal(mock.state.tabs[0].groupId, group.id);
  assert.equal(mock.state.tabs[1].groupId, group.id);
}));

test('grouping: ungroupAllTabs ungroups only grouped tabs and handles empty input', withChrome({
  tabs: [
    { id: 1, windowId: 1, groupId: -1 },
    { id: 2, windowId: 1, groupId: 7 },
    { id: 3, windowId: 1, groupId: 8 },
    { id: 4, windowId: 1 }
  ]
}, async (mock) => {
  assert.equal(await ungroupAllTabs(null), 0);
  assert.equal(await ungroupAllTabs([{ id: 1, groupId: -1 }, { id: 4 }]), 0);
  assert.equal(mock.calls.tabsUngroup.length, 0);

  const count = await ungroupAllTabs(mock.state.tabs);
  assert.equal(count, 2);
  assert.deepEqual(mock.calls.tabsUngroup, [[2, 3]]);
  assert.equal(mock.state.tabs.find((tab) => tab.id === 2).groupId, -1);
  assert.equal(mock.state.tabs.find((tab) => tab.id === 3).groupId, -1);
}));

/* ------------------------------------------------------ service worker */

let swCase = 0;

async function loadServiceWorker(options = {}) {
  const mock = createChromeMock(options);
  const previous = globalThis.chrome;
  globalThis.chrome = mock.chrome;
  swCase += 1;
  await import(`../service-worker.js?case=${swCase}`);
  return {
    mock,
    restore() {
      if (previous === undefined) delete globalThis.chrome;
      else globalThis.chrome = previous;
    }
  };
}

function sendRuntimeMessage(mock, request) {
  return new Promise((resolve) => {
    const listener = mock.handlers.message[0];
    const keepsChannelOpen = listener(request, {}, resolve);
    if (keepsChannelOpen !== true) resolve(undefined);
  });
}

test('service-worker: find_duplicates opens the popup and stores a pending flag', async () => {
  const { mock, restore } = await loadServiceWorker();
  try {
    assert.equal(mock.handlers.command.length, 1);
    await mock.handlers.command[0]('find_duplicates');
    assert.equal(mock.calls.openPopup, 1);
    assert.equal(typeof mock.state.session.pendingFindDuplicates, 'number');
    assert.equal(mock.calls.notificationsCreate.length, 0);
  } finally {
    restore();
  }
});

test('service-worker: find_duplicates falls back to a notification when openPopup fails or is missing', async () => {
  const { mock, restore } = await loadServiceWorker({
    tabs: [
      { id: 1, windowId: 1, url: 'https://dup.com/' },
      { id: 2, windowId: 1, url: 'https://dup.com/' },
      { id: 3, windowId: 1, url: 'https://unique.com/' }
    ]
  });
  try {
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      mock.chrome.action.openPopup = async () => { throw new Error('not allowed'); };
      await mock.handlers.command[0]('find_duplicates');
    } finally {
      console.warn = originalWarn;
    }
    assert.equal(mock.calls.openPopup, 0);
    assert.equal(mock.state.session.pendingFindDuplicates, undefined);
    assert.equal(mock.calls.notificationsCreate.length, 1);
    assert.match(mock.calls.notificationsCreate[0].message, /1 duplicate group\(s\) with 1 extra tab\(s\)/);

    mock.chrome.action.openPopup = undefined;
    await mock.handlers.command[0]('find_duplicates');
    assert.equal(mock.state.session.pendingFindDuplicates, undefined);
    assert.equal(mock.calls.notificationsCreate.length, 2);
  } finally {
    restore();
  }
});

test('service-worker: restoreSession opens a new window when newWindow is true', async () => {
  const { mock, restore } = await loadServiceWorker({
    local: {
      sessions: [{
        id: 's1',
        name: 'Work',
        createdAt: 1700000000000,
        tabs: [
          { url: 'https://a.com/' },
          { url: 'chrome://extensions' },
          { url: 'https://b.com/' },
          { url: 'https://c.com/' }
        ]
      }]
    }
  });
  try {
    const response = await sendRuntimeMessage(mock, { action: 'restoreSession', sessionId: 's1', newWindow: true });
    assert.deepEqual(response, { success: true, restored: 3, skipped: 1 });
    assert.deepEqual(mock.calls.windowsCreate, [{ url: 'https://a.com/', focused: true }]);
    assert.deepEqual(mock.calls.tabsCreate, [
      { url: 'https://b.com/', windowId: 10, active: false },
      { url: 'https://c.com/', windowId: 10, active: false }
    ]);
    assert.deepEqual(mock.state.tabs.map((tab) => tab.url), ['https://a.com/', 'https://b.com/', 'https://c.com/']);
    assert.ok(mock.state.tabs.every((tab) => tab.windowId === 10));
  } finally {
    restore();
  }
});

test('service-worker: restoreSession restores into the current window by default', async () => {
  const { mock, restore } = await loadServiceWorker({
    local: {
      sessions: [{
        id: 's1',
        name: 'Default',
        createdAt: 1700000000000,
        tabs: [
          { url: 'https://a.com/' },
          { url: 'https://b.com/' },
          { url: 'file:///tmp/x' }
        ]
      }]
    }
  });
  try {
    const response = await sendRuntimeMessage(mock, { action: 'restoreSession', sessionId: 's1' });
    assert.deepEqual(response, { success: true, restored: 2, skipped: 1 });
    assert.equal(mock.calls.windowsCreate.length, 0);
    assert.deepEqual(mock.calls.tabsCreate, [
      { url: 'https://a.com/', active: false },
      { url: 'https://b.com/', active: false }
    ]);
    assert.ok(mock.state.tabs.every((tab) => tab.windowId === 1));

    const missing = await sendRuntimeMessage(mock, { action: 'restoreSession', sessionId: 'missing' });
    assert.deepEqual(missing, { success: false, error: 'Session not found' });
  } finally {
    restore();
  }
});

test('service-worker: suspendTabs discards only eligible tabs and reports counts', async () => {
  const { mock, restore } = await loadServiceWorker({
    tabs: [
      { id: 1, windowId: 1, url: 'https://inactive.com/' },
      { id: 2, windowId: 1, url: 'https://active.com/', active: true },
      { id: 3, windowId: 1, url: 'https://pinned.com/', pinned: true },
      { id: 4, windowId: 1, url: 'chrome://extensions' }
    ]
  });
  try {
    const response = await sendRuntimeMessage(mock, { action: 'suspendTabs', tabIds: [1, 2, 3, 4, 999] });
    assert.deepEqual(response, { success: true, suspended: 1, skipped: 3, failed: 1 });
    assert.deepEqual(mock.calls.tabsDiscard, [1]);
  } finally {
    restore();
  }
});
