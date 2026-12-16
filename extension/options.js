const $ = (id) => document.getElementById(id);
const DEFAULT_CATEGORIES = { social_media: ['facebook.com', 'instagram.com', 'tiktok.com', 'x.com', 'twitter.com', 'snapchat.com', 'reddit.com'], video: ['youtube.com', 'netflix.com'] };

async function load() {
  const s = await chrome.storage.local.get(['apiUrl', 'token', 'action', 'categories']);
  $('apiUrl').value = s.apiUrl || '';
  $('action').value = s.action || 'delay';
  $('categories').value = JSON.stringify(s.categories || DEFAULT_CATEGORIES, null, 2);
  $('status').textContent = s.token ? 'Signed in' : 'Not signed in';
}

$('login').addEventListener('click', async () => {
  try {
    const base = $('apiUrl').value.trim().replace(/\/$/, '');
    const origin = new URL(base).origin;
    const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
    if (!granted) throw new Error('Permission to reach your API was not granted');
    const res = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('email').value, password: $('password').value }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Login failed');
    await chrome.storage.local.set({ apiUrl: base, token: data.token });
    $('password').value = '';
    $('status').textContent = 'Signed in';
  } catch (e) { $('status').textContent = e.message; }
});

$('save').addEventListener('click', async () => {
  try {
    const categories = JSON.parse($('categories').value);
    await chrome.storage.local.set({ action: $('action').value, categories, apiUrl: $('apiUrl').value.trim().replace(/\/$/, '') });
    $('msg').textContent = 'Saved.';
  } catch (e) { $('msg').textContent = `Invalid JSON: ${e.message}`; }
});
load();
