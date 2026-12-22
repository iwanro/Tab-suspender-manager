// Tab grouping module.

const GROUP_COLORS = ['blue', 'green', 'yellow', 'orange', 'red', 'pink', 'purple', 'cyan', 'grey'];

export async function createTabGroup(name, tabIds, color) {
  if (!Array.isArray(tabIds) || tabIds.length === 0) return null;
  const groupId = await chrome.tabs.group({ tabIds });
  return chrome.tabGroups.update(groupId, {
    title: String(name || '').slice(0, 40),
    ...(color ? { color } : {})
  });
}

export async function groupTabsByDomain() {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const domainGroups = new Map();

  tabs.forEach((tab) => {
    if (!tab.url || tab.pinned) return;
    if (!/^https?:\/\//i.test(tab.url)) return;
    try {
      const domain = new URL(tab.url).hostname.replace(/^www\./, '');
      if (!domain) return;
      if (!domainGroups.has(domain)) domainGroups.set(domain, []);
      domainGroups.get(domain).push(tab.id);
    } catch (error) {
      /* Invalid URL: skip. */
    }
  });

  const windowId = tabs.length ? tabs[0].windowId : undefined;
  const existingGroups = await chrome.tabGroups.query(windowId != null ? { windowId } : {});
  const groupIdByTitle = new Map();
  existingGroups.forEach((group) => {
    if (group.title && !groupIdByTitle.has(group.title)) groupIdByTitle.set(group.title, group.id);
  });

  let groupsCreated = 0;
  let groupsMoved = 0;
  let colorIndex = 0;
  for (const [domain, tabIds] of domainGroups.entries()) {
    if (tabIds.length < 2) continue;
    const existingId = groupIdByTitle.get(domain);
    if (existingId != null) {
      await chrome.tabs.group({ groupId: existingId, tabIds });
      groupsMoved += 1;
    } else {
      await createTabGroup(domain, tabIds, GROUP_COLORS[colorIndex % GROUP_COLORS.length]);
      colorIndex += 1;
      groupsCreated += 1;
    }
  }
  return { groupsCreated, groupsMoved };
}

export async function ungroupAllTabs(tabs) {
  const tabIds = (Array.isArray(tabs) ? tabs : [])
    .filter((tab) => tab && tab.id != null && tab.groupId != null && tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE)
    .map((tab) => tab.id);
  if (tabIds.length === 0) return 0;
  await chrome.tabs.ungroup(tabIds);
  return tabIds.length;
}
