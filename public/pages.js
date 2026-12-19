const $ = (id) => document.getElementById(id);
const say = (t) => { $('msg').textContent = t; };
async function api(path, body, method = body ? 'POST' : 'GET') {
  const token = localStorage.getItem('token');
  const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Request failed');
  return d;
}
const on = (id, f) => $(id)?.addEventListener('click', () => f().catch((e) => say(e.message)));
const val = (id) => $(id).value.trim();
async function sign(path, body) {
  const d = await api(path, body);
  localStorage.setItem('token', d.token);
  localStorage.setItem('name', d.user.name);
  location.href = val('plan') === 'family' ? '/family.html' : '/';
}
on('signup', () => sign('/auth/register', { name: val('name'), email: val('email'), password: $('password').value }));
on('login', () => sign('/auth/login', { email: val('email'), password: $('password').value }));
on('pay', async () => {
  const email = val('email');
  if (!email) return say('Enter the email you signed up with first.');
  const { whatsapp } = await api('/contact');
  if (!whatsapp) return say('Payments are not set up yet.');
  const text = `Hello, I want to pay for the ${val('plan')} plan. My account email is ${email}.`;
  location.href = `https://wa.me/${whatsapp}?text=${encodeURIComponent(text)}`;
});
on('forgot', async () => say((await api('/password/forgot', { email: val('email') })).message));
on('reset', async () => say((await api('/password/reset', { token: location.hash.slice(1), password: $('password').value })).message));
on('create', async () => { await api('/family', { name: val('fname') }); await family(); });
on('join', async () => { await api('/family/join', { code: val('code') }); await family(); });

function el(tag, text, click) {
  const e = document.createElement(tag);
  e.textContent = text;
  if (click) e.onclick = () => click().catch((x) => say(x.message));
  return e;
}
async function family() {
  const d = await api('/family');
  $('start').hidden = !!d.role;
  $('list').replaceChildren();
  if (!d.role) return;
  if (d.role !== 'admin') return say(`You are in a family as ${d.role}.`);
  $('list').append(el('p', `Invite code: ${d.code}`));
  for (const m of d.members) {
    const base = `/family/members/${m.id}`;
    $('list').append(el('h3', `${m.name} (${m.role})`), el('button', m.role === 'child' ? 'Make parent' : 'Make child', async () => { await api(`${base}/role`, { role: m.role === 'child' ? 'parent' : 'child' }, 'PUT'); await family(); }));
    if (m.role !== 'child') continue;
    const list = (a, k) => a.map((x) => `${x.category} ${x[k]}m`).join(', ') || 'none';
    $('list').append(el('p', `Today: ${list(m.usage, 'minutes')}. Rules: ${list(m.rules, 'max_minutes')}`), el('button', 'Set rule', async () => {
      const category = prompt('Category, e.g. social_media');
      const max = category && prompt('Minutes per day (0 = blocked)');
      if (!max) return;
      await api(`${base}/rules`, { category, max_minutes: Number(max) }, 'PUT');
      await family();
    }));
  }
}
if (document.body.dataset.page === 'family') family().catch((e) => say(e.message));
