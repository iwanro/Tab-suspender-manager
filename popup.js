// Popup script for Tab Suspender & Manager.

import {
  detectDuplicateTabs,
  calculateTabStatistics,
  calculateGroupStatistics,
  toggleDarkMode,
  isRestorableUrl,
  isSuspendableUrl,
  hostnameOf,
  isWhitelisted,
  normalizeWhitelist
} from './utils.js';
import { getSettings, saveSettings, resetSettings } from './settings.js';

const PENDING_DUPLICATES_KEY = 'pendingFindDuplicates';

document.addEventListener('DOMContentLoaded', () => {
  const els = {
    tabsList: document.getElementById('tabsList'),
    sessionsList: document.getElementById('sessionsList'),
    suspendAll: document.getElementById('suspendAll'),
    suspendSelected: document.getElementById('suspendSelected'),
    saveSession: document.getElementById('saveSession'),
    groupTabs: document.getElementById('groupTabs'),
    ungroupTabs: document.getElementById('ungroupTabs'),
    tabSearch: document.getElementById('tabSearch'),
    whitelistToggle: document.getElementById('whitelistToggle'),
    whitelistToggleLabel: document.getElementById('whitelistToggleLabel'),
    whitelistToggleHost: document.getElementById('whitelistToggleHost'),
    sessionForm: document.getElementById('sessionForm'),
    sessionName: document.getElementById('sessionName'),
    sessionFormCancel: document.getElementById('sessionFormCancel'),
    statsDashboard: document.getElementById('statsDashboard'),
    totalTabs: document.getElementById('totalTabs'),
    suspendedTabs: document.getElementById('suspendedTabs'),
    totalGroups: document.getElementById('totalGroups'),
    duplicateBtn: document.getElementById('findDuplicates'),
    darkModeToggle: document.getElementById('darkModeToggle'),
    settingsBtn: document.getElementById('settingsBtn'),
    settingsPanel: document.getElementById('settingsPanel'),
    closeSettings: document.getElementById('closeSettings'),
    saveSettingsBtn: document.getElementById('saveSettings'),
    resetSettingsBtn: document.getElementById('resetSettings')
  };

  const state = {
    settings: null,
    tabs: [],
    selected: new Set(),
    duplicateUrls: new Set(),
    query: ''
  };

  function sendMessage(message) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(message, (response) => {
        void chrome.runtime.lastError;
        resolve(response || null);
      });
    });
  }

  function icon(id) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#icon-' + id);
    svg.appendChild(use);
    return svg;
  }

  function showToast(message, duration = 2600) {
    const existingToast = document.querySelector('.toast');
    if (existingToast) existingToast.remove();

    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    document.body.appendChild(toast);

    setTimeout(() => toast.classList.add('show'), 50);
    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 300);
    }, duration);
  }

  function applyDisplaySettings(settings) {
    toggleDarkMode(settings.darkMode);
    els.statsDashboard.hidden = !settings.showStatistics;
    document.body.classList.toggle('compact-view', Boolean(settings.compactView));
    els.darkModeToggle.setAttribute('aria-pressed', settings.darkMode ? 'true' : 'false');
    els.darkModeToggle.title = settings.darkMode ? 'Switch to light mode' : 'Switch to dark mode';
  }

  /* ------------------------------------------------------------- tabs */

  function tabCanBeSuspended(tab) {
    if (tab.active || tab.pinned || tab.discarded) return false;
    if (tab.audible || tab.autoDiscardable === false) return false;
    return isSuspendableUrl(tab.url);
  }

  function whitelist() {
    return normalizeWhitelist((state.settings && state.settings.whitelistDomains) || []);
  }

  function activeSite() {
    const tab = state.tabs.find((item) => item.active);
    if (!tab || !isRestorableUrl(tab.url)) return null;
    const host = hostnameOf(tab.url).replace(/^www\./, '');
    return host ? { tab, host } : null;
  }

  function updateWhitelistToggle() {
    const site = activeSite();
    if (!site) {
      els.whitelistToggle.hidden = true;
      return;
    }
    const whitelisted = isWhitelisted(site.tab.url, whitelist());
    els.whitelistToggle.hidden = false;
    els.whitelistToggle.classList.toggle('is-active', whitelisted);
    els.whitelistToggle.setAttribute('aria-pressed', whitelisted ? 'true' : 'false');
    els.whitelistToggleLabel.textContent = whitelisted ? 'Whitelisted' : "Don't auto-suspend";
    els.whitelistToggleHost.textContent = site.host;
    els.whitelistToggle.title = whitelisted
      ? `Remove ${site.host} from whitelist`
      : `Add ${site.host} to whitelist`;
  }

  function updateSuspendSelectedButton() {
    els.suspendSelected.disabled = state.selected.size === 0;
    els.suspendSelected.textContent = state.selected.size > 0
      ? `Suspend Selected (${state.selected.size})`
      : 'Suspend Selected';
  }

  function updateStatistics() {
    const stats = calculateTabStatistics(state.tabs);
    const groups = calculateGroupStatistics(state.tabs);
    els.totalTabs.textContent = stats.totalTabs;
    els.suspendedTabs.textContent = stats.suspendedTabs;
    els.totalGroups.textContent = groups.totalGroups;
  }

  function faviconFallback(tab) {
    const fallback = document.createElement('span');
    fallback.className = 'tab-favicon tab-favicon--fallback';
    fallback.setAttribute('aria-hidden', 'true');
    const source = hostnameOf(tab.url).replace(/^www\./, '') || tab.title || '';
    fallback.textContent = (source.trim().charAt(0) || '?').toUpperCase();
    return fallback;
  }

  function createFavicon(tab) {
    const url = typeof tab.favIconUrl === 'string' ? tab.favIconUrl : '';
    if (!/^(https?:|data:)/i.test(url)) return faviconFallback(tab);
    const img = document.createElement('img');
    img.className = 'tab-favicon';
    img.alt = '';
    img.width = 16;
    img.height = 16;
    img.referrerPolicy = 'no-referrer';
    img.src = url;
    img.addEventListener('error', () => { img.replaceWith(faviconFallback(tab)); }, { once: true });
    return img;
  }

  function visibleTabs() {
    const query = state.query.trim().toLowerCase();
    if (!query) return state.tabs;
    return state.tabs.filter((tab) => {
      const haystack = `${tab.title || ''} ${tab.url || ''} ${hostnameOf(tab.url || '')}`.toLowerCase();
      return haystack.includes(query);
    });
  }

  async function activateTab(tab) {
    try {
      await chrome.tabs.update(tab.id, { active: true });
      if (tab.windowId != null) await chrome.windows.update(tab.windowId, { focused: true });
      window.close();
    } catch (error) {
      console.error('Failed to activate tab:', error);
      showToast('Failed to switch to tab');
    }
  }

  function renderTabs() {
    els.tabsList.replaceChildren();
    updateStatistics();
    updateSuspendSelectedButton();
    updateWhitelistToggle();

    if (state.tabs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No open tabs';
      els.tabsList.appendChild(empty);
      return;
    }

    const tabs = visibleTabs();
    if (tabs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No tabs match the filter';
      els.tabsList.appendChild(empty);
      return;
    }

    for (const tab of tabs) {
      const item = document.createElement('div');
      item.className = 'tab-item';
      if (tab.discarded) item.classList.add('is-suspended');
      if (tab.url && state.duplicateUrls.has(tab.url)) item.classList.add('is-duplicate');

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.dataset.tabId = String(tab.id);
      checkbox.disabled = !tabCanBeSuspended(tab);
      checkbox.checked = state.selected.has(tab.id);
      checkbox.setAttribute('aria-label', 'Select ' + (tab.title || 'tab'));
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) state.selected.add(tab.id);
        else state.selected.delete(tab.id);
        updateSuspendSelectedButton();
      });

      const body = document.createElement('button');
      body.type = 'button';
      body.className = 'tab-item__body';
      body.title = 'Switch to this tab';
      body.addEventListener('click', () => { activateTab(tab); });

      const text = document.createElement('span');
      text.className = 'tab-item__text';

      const title = document.createElement('span');
      title.className = 'tab-item__title';
      title.textContent = tab.title || tab.url || 'Untitled';

      const meta = document.createElement('span');
      meta.className = 'tab-item__meta';
      const parts = [];
      if (tab.active) parts.push('Active');
      if (tab.pinned) parts.push('Pinned');
      if (tab.discarded) parts.push('Suspended');
      if (tab.audible) parts.push('Playing audio');
      if (tab.url && state.duplicateUrls.has(tab.url)) parts.push('Duplicate');
      if (isWhitelisted(tab.url, whitelist())) parts.push('Whitelisted');
      if (!parts.length && tab.url) {
        try {
          parts.push(new URL(tab.url).hostname.replace(/^www\./, ''));
        } catch (error) {
          /* ignore invalid URL */
        }
      }
      meta.textContent = parts.join(' · ');

      text.append(title, meta);
      body.append(createFavicon(tab), text);
      item.append(checkbox, body);

      if (tabCanBeSuspended(tab)) {
        const suspendBtn = document.createElement('button');
        suspendBtn.type = 'button';
        suspendBtn.className = 'icon-button tab-item__suspend';
        suspendBtn.title = 'Suspend tab';
        suspendBtn.setAttribute('aria-label', 'Suspend ' + (tab.title || 'tab'));
        suspendBtn.append(icon('pause-solid'));
        suspendBtn.addEventListener('click', () => {
          suspendTabIds([tab.id], { clearSelection: false });
        });
        item.append(suspendBtn);
      }

      els.tabsList.appendChild(item);
    }
  }

  async function loadTabs() {
    state.tabs = await chrome.tabs.query({ currentWindow: true });
    const validIds = new Set(state.tabs.filter(tabCanBeSuspended).map((tab) => tab.id));
    for (const id of Array.from(state.selected)) {
      if (!validIds.has(id)) state.selected.delete(id);
    }
    renderTabs();
  }

  /* --------------------------------------------------------- sessions */

  function formatSessionDate(session) {
    const timestamp = Number(session.createdAt) || 0;
    if (!timestamp) return '';
    try {
      return new Date(timestamp).toLocaleString();
    } catch (error) {
      return '';
    }
  }

  function makeSessionButton(label, className, sessionId, iconId) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.dataset.sessionId = sessionId;
    button.append(icon(iconId), document.createTextNode(label));
    return button;
  }

  function makeSessionIconButton(label, className, sessionId, iconId) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.dataset.sessionId = sessionId;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.append(icon(iconId));
    return button;
  }

  async function loadSessions() {
    const result = await chrome.storage.local.get(['sessions']);
    const sessions = Array.isArray(result.sessions) ? result.sessions.slice() : [];
    sessions.sort((a, b) => (Number(b.createdAt) || Number(b.timestamp) || 0) - (Number(a.createdAt) || Number(a.timestamp) || 0));

    els.sessionsList.replaceChildren();

    if (sessions.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No saved sessions';
      els.sessionsList.appendChild(empty);
      return;
    }

    for (const session of sessions) {
      const item = document.createElement('div');
      item.className = 'session-item';

      const info = document.createElement('div');
      info.className = 'session-item__info';

      const name = document.createElement('span');
      name.className = 'session-item__name';
      name.textContent = session.name || 'Untitled session';

      const meta = document.createElement('span');
      meta.className = 'session-item__meta';
      const count = Array.isArray(session.tabs) ? session.tabs.length : 0;
      const date = formatSessionDate(session);
      meta.textContent = `${count} tab${count === 1 ? '' : 's'}${session.auto ? ' · Auto-saved' : ''}${date ? ' · ' + date : ''}`;

      info.append(name, meta);

      const actions = document.createElement('div');
      actions.className = 'session-item__actions';
      actions.append(
        makeSessionButton('Restore', 'restore-btn', session.id, 'undo'),
        makeSessionIconButton('Restore in new window', 'new-window-btn', session.id, 'window'),
        makeSessionButton('Delete', 'delete-btn', session.id, 'trash')
      );

      item.append(info, actions);
      els.sessionsList.appendChild(item);
    }
  }

  function showSessionForm() {
    els.sessionForm.hidden = false;
    els.saveSession.hidden = true;
    els.sessionName.value = 'Session ' + new Date().toLocaleString();
    els.sessionName.focus();
    els.sessionName.select();
  }

  function hideSessionForm() {
    els.sessionForm.hidden = true;
    els.saveSession.hidden = false;
    els.sessionName.value = '';
  }

  /* --------------------------------------------------------- actions */

  async function suspendTabIds(tabIds, { clearSelection = true } = {}) {
    if (!tabIds.length) {
      showToast('No tabs to suspend');
      return;
    }
    const response = await sendMessage({ action: 'suspendTabs', tabIds });
    if (!response || !response.success) {
      showToast('Failed to suspend tabs');
      return;
    }
    if (clearSelection) state.selected.clear();
    else tabIds.forEach((id) => state.selected.delete(id));
    const suspended = response.suspended || 0;
    showToast(suspended > 0 ? `Suspended ${suspended} tab${suspended === 1 ? '' : 's'}` : 'No tabs were suspended');
    await loadTabs();
  }

  els.suspendAll.addEventListener('click', async () => {
    const tabs = await chrome.tabs.query({ currentWindow: true });
    await suspendTabIds(tabs.map((tab) => tab.id));
  });

  els.suspendSelected.addEventListener('click', async () => {
    await suspendTabIds(Array.from(state.selected));
  });

  els.saveSession.addEventListener('click', showSessionForm);
  els.sessionFormCancel.addEventListener('click', hideSessionForm);

  els.sessionForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = els.sessionName.value.trim();
    if (!name) {
      showToast('Session name cannot be empty');
      els.sessionName.focus();
      return;
    }
    if (name.length > 100) {
      showToast('Session name is too long (max 100 characters)');
      return;
    }
    const tabs = await chrome.tabs.query({ currentWindow: true });
    const restorable = tabs.filter((tab) => isRestorableUrl(tab.url));
    if (restorable.length === 0) {
      showToast('No restorable tabs to save');
      return;
    }
    const session = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name,
      createdAt: Date.now(),
      tabs: restorable.map((tab) => ({ url: tab.url, title: tab.title || '' }))
    };
    const response = await sendMessage({ action: 'saveSession', session });
    if (!response || !response.success) {
      showToast('Failed to save session');
      return;
    }
    hideSessionForm();
    await loadSessions();
    showToast('Session saved');
  });

  els.sessionsList.addEventListener('click', async (event) => {
    const restoreBtn = event.target.closest('.restore-btn');
    const newWindowBtn = event.target.closest('.new-window-btn');
    const deleteBtn = event.target.closest('.delete-btn');
    if (!restoreBtn && !newWindowBtn && !deleteBtn) return;

    if (restoreBtn || newWindowBtn) {
      const button = restoreBtn || newWindowBtn;
      const newWindow = Boolean(newWindowBtn);
      const response = await sendMessage({
        action: 'restoreSession',
        sessionId: button.dataset.sessionId,
        newWindow
      });
      if (!response || !response.success) {
        showToast('Failed to restore session');
        return;
      }
      const restored = response.restored || 0;
      const skipped = response.skipped || 0;
      const suffix = newWindow ? ' in a new window' : '';
      const skippedText = skipped ? ` (${skipped} skipped)` : '';
      showToast(restored > 0
        ? `Restored ${restored} tab${restored === 1 ? '' : 's'}${suffix}${skippedText}`
        : `No tabs restored${skippedText}`);
      return;
    }

    const sessionId = deleteBtn.dataset.sessionId;
    if (!confirm('Delete this saved session?')) return;
    const response = await sendMessage({ action: 'deleteSession', sessionId });
    if (!response || !response.success) {
      showToast('Failed to delete session');
      return;
    }
    await loadSessions();
    showToast('Session deleted');
  });

  /* ------------------------------------------------------ duplicates */

  async function findDuplicates() {
    await loadTabs();
    const result = detectDuplicateTabs(state.tabs);
    state.duplicateUrls = new Set(result.duplicates.map((group) => group.url));
    renderTabs();
    if (result.duplicateGroups === 0) {
      showToast('No duplicate tabs found');
    } else {
      showToast(`Found ${result.duplicateGroups} duplicate group(s) (${result.totalDuplicates} extra tab${result.totalDuplicates === 1 ? '' : 's'})`, 3600);
    }
  }

  async function consumePendingFindDuplicates() {
    try {
      const result = await chrome.storage.session.get(PENDING_DUPLICATES_KEY);
      if (!result[PENDING_DUPLICATES_KEY]) return;
      await chrome.storage.session.remove(PENDING_DUPLICATES_KEY);
      await findDuplicates();
    } catch (error) {
      console.error('Failed to handle pending duplicate search:', error);
    }
  }

  els.duplicateBtn.addEventListener('click', findDuplicates);

  /* -------------------------------------------------- search / whitelist */

  function applyTabFilter() {
    state.query = els.tabSearch.value;
    renderTabs();
  }

  els.tabSearch.addEventListener('input', applyTabFilter);
  els.tabSearch.addEventListener('search', applyTabFilter);

  els.whitelistToggle.addEventListener('click', async () => {
    const site = activeSite();
    if (!site) return;
    const domains = whitelist();
    const whitelisted = isWhitelisted(site.tab.url, domains);
    const nextDomains = whitelisted
      ? domains.filter((domain) => !(site.host === domain || site.host.endsWith('.' + domain)))
      : Array.from(new Set([...domains, site.host]));
    try {
      state.settings = await saveSettings({ whitelistDomains: nextDomains });
      renderTabs();
      if (els.settingsPanel.style.display !== 'none') await loadSettingsIntoForm();
      showToast(whitelisted
        ? `${site.host} removed from whitelist`
        : `${site.host} added to whitelist`);
    } catch (error) {
      console.error('Failed to update whitelist:', error);
      showToast('Failed to update whitelist');
    }
  });

  /* ----------------------------------------------------- group actions */

  els.groupTabs.addEventListener('click', async () => {
    try {
      const { groupTabsByDomain } = await import('./grouping.js');
      const { groupsCreated, groupsMoved } = await groupTabsByDomain();
      const parts = [];
      if (groupsCreated > 0) parts.push(`Created ${groupsCreated} tab group${groupsCreated === 1 ? '' : 's'}`);
      if (groupsMoved > 0) parts.push(`updated ${groupsMoved} existing group${groupsMoved === 1 ? '' : 's'}`);
      showToast(parts.length ? parts.join(', ') : 'No domains with multiple tabs to group');
    } catch (error) {
      console.error('Failed to group tabs:', error);
      showToast('Failed to group tabs');
    }
  });

  els.ungroupTabs.addEventListener('click', async () => {
    try {
      const { ungroupAllTabs } = await import('./grouping.js');
      const tabs = await chrome.tabs.query({ currentWindow: true });
      const count = await ungroupAllTabs(tabs);
      showToast(count > 0 ? `Ungrouped ${count} tab${count === 1 ? '' : 's'}` : 'No grouped tabs to ungroup');
    } catch (error) {
      console.error('Failed to ungroup tabs:', error);
      showToast('Failed to ungroup tabs');
    }
  });

  /* -------------------------------------------------------- dark mode */

  els.darkModeToggle.addEventListener('click', async () => {
    const next = !document.body.classList.contains('dark-mode');
    toggleDarkMode(next);
    state.settings = await saveSettings({ darkMode: next });
    applyDisplaySettings(state.settings);
  });

  /* --------------------------------------------------------- settings */

  async function loadSettingsIntoForm() {
    const settings = state.settings || await getSettings();
    state.settings = settings;
    document.getElementById('showStatistics').checked = settings.showStatistics;
    document.getElementById('showNotifications').checked = settings.showNotifications;
    document.getElementById('compactView').checked = settings.compactView;
    document.getElementById('autoSuspendEnabled').checked = settings.autoSuspendEnabled;
    document.getElementById('autoSuspendMinutes').value = String(settings.autoSuspendMinutes);
    document.getElementById('autoSaveEnabled').checked = settings.autoSaveEnabled;
    document.getElementById('autoSaveLimit').value = String(settings.autoSaveLimit);
    document.getElementById('whitelistDomains').value = settings.whitelistDomains.join('\n');
  }

  async function showSettingsPanel() {
    await loadSettingsIntoForm();
    els.settingsPanel.style.display = 'flex';
    document.body.style.overflow = 'hidden';
  }

  function hideSettingsPanel() {
    els.settingsPanel.style.display = 'none';
    document.body.style.overflow = '';
  }

  els.settingsBtn.addEventListener('click', showSettingsPanel);
  els.closeSettings.addEventListener('click', hideSettingsPanel);
  els.settingsPanel.addEventListener('click', (event) => {
    if (event.target === els.settingsPanel) hideSettingsPanel();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && els.settingsPanel.style.display !== 'none') {
      hideSettingsPanel();
    }
  });

  els.saveSettingsBtn.addEventListener('click', async () => {
    try {
      const minutes = parseFloat(document.getElementById('autoSuspendMinutes').value);
      const limit = parseInt(document.getElementById('autoSaveLimit').value, 10);
      const newSettings = {
        showStatistics: document.getElementById('showStatistics').checked,
        showNotifications: document.getElementById('showNotifications').checked,
        compactView: document.getElementById('compactView').checked,
        autoSuspendEnabled: document.getElementById('autoSuspendEnabled').checked,
        autoSuspendMinutes: Number.isFinite(minutes) ? minutes : 5,
        autoSaveEnabled: document.getElementById('autoSaveEnabled').checked,
        autoSaveLimit: Number.isFinite(limit) ? limit : 10,
        whitelistDomains: document.getElementById('whitelistDomains').value
          .split('\n')
          .map((domain) => domain.trim())
          .filter(Boolean)
      };
      state.settings = await saveSettings(newSettings);
      applyDisplaySettings(state.settings);
      hideSettingsPanel();
      showToast('Settings saved');
    } catch (error) {
      console.error('Failed to save settings:', error);
      showToast('Failed to save settings');
    }
  });

  els.resetSettingsBtn.addEventListener('click', async () => {
    if (!confirm('Reset all settings to defaults?')) return;
    state.settings = await resetSettings();
    await loadSettingsIntoForm();
    applyDisplaySettings(state.settings);
    showToast('Settings reset to defaults');
  });

  /* -------------------------------------------------------- storage sync */

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session') {
      if (changes[PENDING_DUPLICATES_KEY] && changes[PENDING_DUPLICATES_KEY].newValue) {
        consumePendingFindDuplicates();
      }
      return;
    }
    if (area !== 'local') return;
    if (changes.darkMode && !changes.settings) {
      toggleDarkMode(changes.darkMode.newValue);
    }
    if (changes.settings) {
      state.settings = { ...(state.settings || {}), ...(changes.settings.newValue || {}) };
      applyDisplaySettings(state.settings);
      renderTabs();
      if (els.settingsPanel.style.display !== 'none') loadSettingsIntoForm();
    }
    if (changes.sessions) {
      loadSessions();
    }
  });

  /* --------------------------------------------------------------- init */

  async function initialize() {
    state.settings = await getSettings();
    applyDisplaySettings(state.settings);
    await Promise.all([loadTabs(), loadSessions()]);
    await consumePendingFindDuplicates();
  }

  initialize().catch((error) => {
    console.error('Failed to initialize popup:', error);
    showToast('Failed to load tab data');
  });
});
