// Settings management for Tab Suspender & Manager.

export const DEFAULT_SETTINGS = {
  autoSuspendEnabled: false,
  autoSuspendMinutes: 5,
  autoSaveEnabled: true,
  autoSaveLimit: 10,
  showStatistics: true,
  darkMode: false,
  compactView: false,
  showNotifications: true,
  whitelistDomains: ['gmail.com', 'outlook.com', 'slack.com']
};

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function normalizeSettings(settings) {
  const merged = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  merged.autoSuspendEnabled = Boolean(merged.autoSuspendEnabled);
  merged.autoSuspendMinutes = clampNumber(merged.autoSuspendMinutes, 0.5, 1440, DEFAULT_SETTINGS.autoSuspendMinutes);
  merged.autoSaveEnabled = Boolean(merged.autoSaveEnabled);
  merged.autoSaveLimit = Math.round(clampNumber(merged.autoSaveLimit, 1, 10, DEFAULT_SETTINGS.autoSaveLimit));
  merged.showStatistics = Boolean(merged.showStatistics);
  merged.darkMode = Boolean(merged.darkMode);
  merged.compactView = Boolean(merged.compactView);
  merged.showNotifications = Boolean(merged.showNotifications);
  merged.whitelistDomains = (Array.isArray(merged.whitelistDomains) ? merged.whitelistDomains : [])
    .map((domain) => String(domain || '').trim().toLowerCase())
    .filter(Boolean);
  return merged;
}

export async function getSettings() {
  try {
    const result = await chrome.storage.local.get(['settings']);
    return normalizeSettings(result.settings);
  } catch (error) {
    console.error('Failed to load settings:', error);
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(newSettings) {
  const currentSettings = await getSettings();
  const updatedSettings = normalizeSettings({ ...currentSettings, ...(newSettings || {}) });
  await chrome.storage.local.set({ settings: updatedSettings });
  await applySettings(updatedSettings, currentSettings);
  return updatedSettings;
}

export async function applySettings(settings, previousSettings) {
  try {
    await chrome.storage.local.set({ darkMode: Boolean(settings.darkMode) });

    const previous = previousSettings || null;
    const alarmChanged = !previous
      || previous.autoSuspendEnabled !== settings.autoSuspendEnabled
      || previous.autoSuspendMinutes !== settings.autoSuspendMinutes;
    if (alarmChanged) {
      if (settings.autoSuspendEnabled) {
        await setupAutoSuspension(settings.autoSuspendMinutes);
      } else {
        await disableAutoSuspension();
      }
    }
  } catch (error) {
    console.error('Failed to apply settings:', error);
  }
}

export async function setupAutoSuspension(minutes) {
  await chrome.alarms.clear('autoSuspend');
  await chrome.alarms.create('autoSuspend', {
    delayInMinutes: minutes,
    periodInMinutes: minutes
  });
}

export async function disableAutoSuspension() {
  await chrome.alarms.clear('autoSuspend');
}

export async function resetSettings() {
  const previous = await getSettings();
  const defaults = normalizeSettings(DEFAULT_SETTINGS);
  await chrome.storage.local.set({ settings: defaults });
  await applySettings(defaults, previous);
  return defaults;
}
