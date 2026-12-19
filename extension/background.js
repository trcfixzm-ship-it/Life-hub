// Every minute: if you're actively on a site in one of your categories, log 1 minute to the API.
// The API decides OK / warning / exceeded. This extension performs the action (notify, delay, block).
const DEFAULTS = {
  apiUrl: '',
  token: '',
  action: 'delay', // notify | delay | block  (what to do when a limit is exceeded or quiet hours are on)
  categories: {
    social_media: ['facebook.com', 'instagram.com', 'tiktok.com', 'x.com', 'twitter.com', 'snapchat.com', 'reddit.com'],
    video: ['youtube.com', 'netflix.com'],
  },
};

async function cfg() {
  return { ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) };
}

function categoryFor(url, categories) {
  let host;
  try { const u = new URL(url); if (!/^https?:$/.test(u.protocol)) return null; host = u.hostname; } catch { return null; }
  for (const [cat, domains] of Object.entries(categories)) {
    if (domains.some((d) => host === d || host.endsWith(`.${d}`))) return cat;
  }
  return null;
}

async function api(c, path, body) {
  const res = await fetch(`${c.apiUrl.replace(/\/$/, '')}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) { await chrome.storage.local.set({ token: '' }); throw new Error('Logged out: sign in again in the extension options'); }
  if (!res.ok) throw new Error(`API ${res.status}`);
  return res.json();
}

// Remember which categories are currently over their limit so new tabs can be handled instantly.
async function applyStatuses(c, limits) {
  const blocked = limits.filter((l) => l.action === 'delay_or_block').map((l) => l.category);
  await chrome.storage.local.set({ blockedCategories: [...new Set(blocked)] });
  const day = new Date().toISOString().slice(0, 10);
  const { warned = {} } = await chrome.storage.local.get('warned');
  for (const l of limits) {
    const key = `${day}:${l.id}`;
    if (l.status === 'warning' && !warned[key]) {
      warned[key] = 1;
      chrome.notifications.create({ type: 'basic', iconUrl: 'icon.png', title: `${l.name}: ${l.percent}% used`, message: `${l.remaining_minutes} minutes left today.` });
    }
  }
  for (const k of Object.keys(warned)) if (!k.startsWith(day)) delete warned[k];
  await chrome.storage.local.set({ warned });
}

async function tick() {
  const c = await cfg();
  if (!c.apiUrl || !c.token) return;
  if ((await chrome.idle.queryState(60)) !== 'active') return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab || !tab.url) return;
  const category = categoryFor(tab.url, c.categories);
  try {
    if (category) {
      const r = await api(c, '/usage', { category, minutes: 1 });
      await applyStatuses(c, r.limits);
      if (r.limits.some((l) => l.action === 'delay_or_block')) enforce(tab.id, tab.url, c);
    } else {
      await applyStatuses(c, (await api(c, '/limits/status')).limits); // keep the blocked list fresh
    }
  } catch (e) { console.warn(e.message); }
}

function enforce(tabId, url, c) {
  if (c.action === 'notify') return;
  const page = chrome.runtime.getURL('blocked.html');
  if (url.startsWith(page)) return;
  chrome.tabs.update(tabId, { url: `${page}?mode=${c.action}&back=${encodeURIComponent(url)}` });
}

// Navigating to a site whose category is already over its limit.
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== 'loading' || !tab.url) return;
  const c = await cfg();
  const category = categoryFor(tab.url, c.categories);
  if (!category) return;
  const { blockedCategories = [] } = await chrome.storage.local.get('blockedCategories');
  if (blockedCategories.includes(category)) enforce(tabId, tab.url, c);
});

chrome.alarms.create('tick', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'tick') tick(); });
chrome.runtime.onInstalled.addListener(() => chrome.runtime.openOptionsPage());
