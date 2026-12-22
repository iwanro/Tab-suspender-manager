// In-memory Chrome API mock for unit tests (storage, alarms, tabs, tabGroups, windows, notifications).

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

export function createChromeMock(options = {}) {
  const state = {
    local: clone(options.local || {}),
    session: clone(options.session || {}),
    tabs: (options.tabs || []).map((tab) => ({
      pinned: false,
      active: false,
      discarded: false,
      audible: false,
      autoDiscardable: true,
      groupId: -1,
      ...clone(tab)
    })),
    groups: clone(options.groups || []),
    windows: clone(options.windows || [{ id: 1 }]),
    alarms: new Map(),
    currentWindowId: options.currentWindowId ?? 1,
    nextTabId: options.nextTabId ?? 100,
    nextGroupId: options.nextGroupId ?? 100,
    nextWindowId: options.nextWindowId ?? 10,
    notifications: []
  };

  const calls = {
    alarmsCreate: [],
    alarmsClear: [],
    tabsGroup: [],
    tabsUngroup: [],
    tabGroupsUpdate: [],
    tabsCreate: [],
    tabsDiscard: [],
    windowsCreate: [],
    windowsUpdate: [],
    notificationsCreate: [],
    openPopup: 0
  };

  const listeners = [];
  const handlers = {
    storageChanged: listeners,
    message: [],
    command: [],
    alarm: [],
    installed: [],
    startup: [],
    actionClicked: []
  };

  function fireChanges(area, changes) {
    for (const listener of listeners) listener(clone(changes), area);
  }

  function createStorageArea(area) {
    const store = state[area];
    return {
      async get(keys) {
        if (keys == null) return clone(store);
        const list = Array.isArray(keys) ? keys : [keys];
        const result = {};
        for (const key of list) {
          if (Object.prototype.hasOwnProperty.call(store, key)) result[key] = clone(store[key]);
        }
        return result;
      },
      async set(items) {
        const changes = {};
        for (const [key, value] of Object.entries(items)) {
          changes[key] = { oldValue: clone(store[key]), newValue: clone(value) };
          store[key] = clone(value);
        }
        fireChanges(area, changes);
      },
      async remove(keys) {
        const list = Array.isArray(keys) ? keys : [keys];
        const changes = {};
        for (const key of list) {
          if (Object.prototype.hasOwnProperty.call(store, key)) {
            changes[key] = { oldValue: clone(store[key]) };
            delete store[key];
          }
        }
        if (Object.keys(changes).length) fireChanges(area, changes);
      }
    };
  }

  const chrome = {
    storage: {
      local: createStorageArea('local'),
      session: createStorageArea('session'),
      onChanged: {
        addListener(listener) {
          listeners.push(listener);
        }
      }
    },
    alarms: {
      async clear(name) {
        calls.alarmsClear.push(name);
        return state.alarms.delete(name);
      },
      async create(name, info) {
        calls.alarmsCreate.push({ name, ...info });
        state.alarms.set(name, { name, ...info });
      },
      async get(name) {
        const alarm = state.alarms.get(name);
        return alarm ? { ...alarm } : undefined;
      },
      async getAll() {
        return Array.from(state.alarms.values(), (alarm) => ({ ...alarm }));
      },
      onAlarm: {
        addListener(listener) {
          handlers.alarm.push(listener);
        }
      }
    },
    tabs: {
      async query(queryInfo = {}) {
        return state.tabs
          .filter((tab) => queryInfo.windowId == null || tab.windowId === queryInfo.windowId)
          .filter((tab) => !queryInfo.currentWindow || tab.windowId === state.currentWindowId)
          .map(clone);
      },
      async get(tabId) {
        const tab = state.tabs.find((item) => item.id === tabId);
        if (!tab) throw new Error(`No tab with id ${tabId}`);
        return clone(tab);
      },
      async create(properties = {}) {
        const windowId = properties.windowId ?? state.currentWindowId;
        const tab = {
          id: state.nextTabId++,
          windowId,
          url: properties.url || '',
          title: properties.url || '',
          active: Boolean(properties.active),
          pinned: false,
          discarded: false,
          audible: false,
          groupId: -1
        };
        state.tabs.push(tab);
        calls.tabsCreate.push(clone(properties));
        return clone(tab);
      },
      async discard(tabId) {
        const tab = state.tabs.find((item) => item.id === tabId);
        if (!tab) throw new Error(`No tab with id ${tabId}`);
        tab.discarded = true;
        calls.tabsDiscard.push(tabId);
        return clone(tab);
      },
      async update(tabId, properties) {
        const tab = state.tabs.find((item) => item.id === tabId);
        if (!tab) throw new Error(`No tab with id ${tabId}`);
        Object.assign(tab, properties);
        return clone(tab);
      },
      async group(groupOptions) {
        const { tabIds } = groupOptions;
        calls.tabsGroup.push(clone(groupOptions));
        let groupId = groupOptions.groupId;
        if (groupId == null) {
          groupId = state.nextGroupId++;
          const windowId = state.tabs.find((tab) => tab.id === tabIds[0])?.windowId ?? state.currentWindowId;
          state.groups.push({ id: groupId, title: '', color: 'grey', windowId });
        }
        for (const tabId of tabIds) {
          const tab = state.tabs.find((item) => item.id === tabId);
          if (tab) tab.groupId = groupId;
        }
        return groupId;
      },
      async ungroup(tabIds) {
        calls.tabsUngroup.push([...tabIds]);
        for (const tabId of tabIds) {
          const tab = state.tabs.find((item) => item.id === tabId);
          if (tab) tab.groupId = -1;
        }
      },
      onActivated: { addListener() {} },
      onCreated: { addListener() {} },
      onUpdated: { addListener() {} },
      onRemoved: { addListener() {} },
      onReplaced: { addListener() {} },
      onMoved: { addListener() {} },
      onAttached: { addListener() {} },
      onDetached: { addListener() {} }
    },
    tabGroups: {
      TAB_GROUP_ID_NONE: -1,
      async query(queryInfo = {}) {
        return state.groups
          .filter((group) => queryInfo.windowId == null || group.windowId === queryInfo.windowId)
          .map(clone);
      },
      async update(groupId, properties) {
        const group = state.groups.find((item) => item.id === groupId);
        if (!group) throw new Error(`No group with id ${groupId}`);
        Object.assign(group, properties);
        calls.tabGroupsUpdate.push({ groupId, ...clone(properties) });
        return clone(group);
      }
    },
    windows: {
      async create(properties = {}) {
        const id = state.nextWindowId++;
        state.windows.push({ id });
        const tab = {
          id: state.nextTabId++,
          windowId: id,
          url: properties.url || '',
          title: properties.url || '',
          active: true,
          pinned: false,
          discarded: false,
          audible: false,
          groupId: -1
        };
        state.tabs.push(tab);
        calls.windowsCreate.push(clone(properties));
        return { id, tabs: [clone(tab)] };
      },
      async update(windowId, properties) {
        calls.windowsUpdate.push({ windowId, ...clone(properties) });
        const win = state.windows.find((item) => item.id === windowId);
        if (!win) throw new Error(`No window with id ${windowId}`);
        return { ...win, ...properties };
      }
    },
    notifications: {
      async create(id, notificationOptions) {
        calls.notificationsCreate.push({ id, ...clone(notificationOptions) });
        state.notifications.push({ id, ...clone(notificationOptions) });
        return id;
      }
    },
    runtime: {
      getURL(path) {
        return `chrome-extension://test/${path}`;
      },
      onMessage: {
        addListener(listener) {
          handlers.message.push(listener);
        }
      },
      onInstalled: {
        addListener(listener) {
          handlers.installed.push(listener);
        }
      },
      onStartup: {
        addListener(listener) {
          handlers.startup.push(listener);
        }
      }
    },
    action: {
      async openPopup() {
        calls.openPopup += 1;
      },
      onClicked: {
        addListener(listener) {
          handlers.actionClicked.push(listener);
        }
      }
    },
    commands: {
      onCommand: {
        addListener(listener) {
          handlers.command.push(listener);
        }
      }
    }
  };

  return { chrome, state, calls, handlers };
}
