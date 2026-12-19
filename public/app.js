(() => {
  const root = document.getElementById('app');
  const AREAS = ['health', 'family', 'friends', 'career', 'money', 'faith', 'learning', 'fun', 'rest'];
  const state = { token: localStorage.getItem('token'), tab: 'today', name: localStorage.getItem('name') || '' };

  // Tiny DOM helper. Everything goes through textContent/createTextNode, so user data is never parsed as HTML.
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return el;
  }
  const bar = (pct, cls = '') => h('div', { class: `bar ${cls}` }, Object.assign(h('span'), { style: `width:${Math.max(0, Math.min(100, pct))}%` }));

  async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && state.token) { logout(); throw new Error('Session expired, please log in again'); }
    if (res.status === 402) location.href = '/home.html';
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.details ? data.details.map((d) => `${d.field}: ${d.message}`).join(', ') : data.error || 'Request failed');
    return data;
  }
  function logout() { localStorage.removeItem('token'); state.token = null; render(); }
  function showError(box, err) { box.replaceChildren(h('div', { class: 'err' }, err.message)); }
  const form = (fields, submitLabel, onSubmit, box) => {
    const inputs = fields.map((f) => f.el);
    const row = h('div', { class: 'row' }, inputs, h('button', { class: 'btn', onclick: async () => { try { box.replaceChildren(); await onSubmit(); } catch (e) { showError(box, e); } } }, submitLabel));
    return row;
  };
  const input = (placeholder, type = 'text', extra = {}) => h('input', { placeholder, type, class: 'grow', ...extra });

  // ---------- auth ----------
  function renderAuth() {
    const box = h('div');
    const email = input('Email', 'email'), password = input('Password (min 8 chars)', 'password'), name = input('Your name');
    let mode = 'login';
    const title = h('h2', {}, 'Log in');
    const nameRow = h('div', { class: 'row', style: 'display:none' }, name);
    const go = h('button', { class: 'btn' }, 'Log in');
    const toggle = h('button', { class: 'btn ghost' }, 'Create account instead');
    toggle.addEventListener('click', () => {
      mode = mode === 'login' ? 'register' : 'login';
      title.textContent = mode === 'login' ? 'Log in' : 'Create account';
      go.textContent = mode === 'login' ? 'Log in' : 'Register';
      toggle.textContent = mode === 'login' ? 'Create account instead' : 'I already have an account';
      nameRow.style.display = mode === 'login' ? 'none' : '';
    });
    go.addEventListener('click', async () => {
      try {
        box.replaceChildren();
        const body = mode === 'login' ? { email: email.value, password: password.value } : { email: email.value, password: password.value, name: name.value };
        const data = await api(`/auth/${mode}`, { method: 'POST', body });
        state.token = data.token; state.name = data.user.name;
        localStorage.setItem('token', data.token); localStorage.setItem('name', data.user.name);
        render();
      } catch (e) { showError(box, e); }
    });
    return h('div', { class: 'auth' }, h('div', { class: 'card' }, title, h('div', { class: 'row' }, email), h('div', { class: 'row' }, password), nameRow, box, h('div', { class: 'row' }, go, toggle)));
  }

  // ---------- Today: habits + tasks ----------
  async function viewToday() {
    const wrap = h('div'); const box = h('div');
    const [habits, tasks] = await Promise.all([api('/habits'), api('/tasks?done=false&limit=50')]);

    const habitCard = h('div', { class: 'card' }, h('h2', {}, 'Habits'));
    if (!habits.items.length) habitCard.append(h('p', { class: 'muted' }, 'No habits yet. Add one below.'));
    for (const hb of habits.items) {
      habitCard.append(h('div', { class: 'row' },
        h('button', { class: `btn ${hb.done_today ? '' : 'ghost'}`, onclick: async () => {
          try { await api(hb.done_today ? `/habits/${hb.id}/checkin/${habits.today}` : `/habits/${hb.id}/checkin`, { method: hb.done_today ? 'DELETE' : 'POST', body: {} }); render(); } catch (e) { showError(box, e); }
        } }, hb.done_today ? 'Done' : 'Check in'),
        h('span', { class: 'grow' }, hb.name), h('span', { class: 'pill' }, `${hb.current_streak} day streak`),
        h('div', { class: 'dots' }, hb.last_7_days.map((d) => h('i', { class: d ? 'on' : '' })))));
    }
    const hName = input('New habit');
    habitCard.append(form([{ el: hName }], 'Add', async () => { await api('/habits', { method: 'POST', body: { name: hName.value } }); render(); }, box));

    const taskCard = h('div', { class: 'card' }, h('h2', {}, 'Open tasks'));
    for (const t of tasks.items) {
      taskCard.append(h('div', { class: 'row' },
        h('input', { type: 'checkbox', onchange: async () => { await api(`/tasks/${t.id}`, { method: 'PATCH', body: { done: true } }); render(); } }),
        h('span', { class: 'grow' }, t.title), t.due_date ? h('span', { class: 'pill' }, t.due_date) : null));
    }
    const tTitle = input('New task'), tDue = input('Due', 'date', { class: '' });
    taskCard.append(form([{ el: tTitle }, { el: tDue }], 'Add', async () => { await api('/tasks', { method: 'POST', body: { title: tTitle.value, ...(tDue.value ? { due_date: tDue.value } : {}) } }); render(); }, box));
    wrap.append(box, habitCard, taskCard);
    return wrap;
  }

  // ---------- Balance ----------
  async function viewBalance() {
    const wrap = h('div'); const box = h('div');
    const [report, checkins] = await Promise.all([api('/balance/report?range=month'), api('/balance/checkins?limit=1')]);
    const last = (checkins.items[0] || { scores: {} }).scores;

    const sliders = {};
    const formCard = h('div', { class: 'card' }, h('h2', {}, 'Weekly check-in (1-10)'));
    for (const a of AREAS) {
      const out = h('span', { class: 'pill' }, last[a] ?? 5);
      const s = h('input', { type: 'range', min: 1, max: 10, value: last[a] ?? 5 });
      s.addEventListener('input', () => { out.textContent = s.value; });
      sliders[a] = s;
      formCard.append(h('div', {}, h('div', { class: 'row' }, h('span', { class: 'grow' }, a), out), s));
    }
    formCard.append(h('div', { class: 'row' }, h('button', { class: 'btn', onclick: async () => {
      try { box.replaceChildren(); await api('/balance/checkin', { method: 'POST', body: { scores: Object.fromEntries(AREAS.map((a) => [a, Number(sliders[a].value)])) } }); render(); } catch (e) { showError(box, e); }
    } }, 'Save check-in')));

    const rep = h('div', { class: 'card' }, h('h2', {}, 'Last 30 days'));
    for (const a of AREAS) {
      const r = report.areas[a];
      rep.append(h('div', {}, h('div', { class: 'row' }, h('span', { class: 'grow' }, a),
        h('span', { class: 'muted' }, [r.manual.average != null ? `you: ${r.manual.average}` : null, r.auto ? `data: ${r.auto.score}` : null].filter(Boolean).join('  ·  ')),
        h('strong', {}, r.combined ?? '-')), bar((r.combined || 0) * 10), r.auto ? h('div', { class: 'muted' }, r.auto.basis) : null));
    }
    if (report.weakest.length) rep.append(h('p', {}, `Weakest: ${report.weakest.map((w) => `${w.area} (${w.score})`).join(', ')}`));
    wrap.append(box, formCard, rep);
    return wrap;
  }

  // ---------- Limits ----------
  async function viewLimits() {
    const wrap = h('div'); const box = h('div');
    const [status, settings] = await Promise.all([api('/limits/status'), api('/settings')]);
    const card = h('div', { class: 'card' }, h('h2', {}, `Screen limits today${status.quiet_hours.active ? ' (quiet hours active)' : ''}`));
    if (!status.limits.length) card.append(h('p', { class: 'muted' }, 'No limits yet. Create one below, then use the Chrome extension to track usage.'));
    for (const l of status.limits) {
      card.append(h('div', {}, h('div', { class: 'row' }, h('span', { class: 'grow' }, `${l.name} (${l.category})`), h('span', { class: 'pill' }, l.status), h('span', { class: 'muted' }, `${l.used_minutes}/${l.max_minutes} min · ${l.streak_days} day streak`),
        h('button', { class: 'btn ghost', onclick: async () => { await api(`/limits/${l.id}`, { method: 'DELETE' }); render(); } }, 'Delete')), bar(l.percent, l.status)));
    }
    const nm = input('Name (Social media)'), cat = input('category (social_media)'), mins = input('Max min/day', 'number');
    card.append(form([{ el: nm }, { el: cat }, { el: mins }], 'Add limit', async () => { await api('/limits', { method: 'POST', body: { name: nm.value, category: cat.value, max_minutes: Number(mins.value) } }); render(); }, box));

    const logCard = h('div', { class: 'card' }, h('h2', {}, 'Log usage manually'));
    const lc = input('category'), lm = input('minutes', 'number');
    logCard.append(form([{ el: lc }, { el: lm }], 'Log', async () => { await api('/usage', { method: 'POST', body: { category: lc.value, minutes: Number(lm.value) } }); render(); }, box));

    const qCard = h('div', { class: 'card' }, h('h2', {}, 'Quiet hours'));
    const qs = input('start', 'time', { value: settings.quiet_start || '' }), qe = input('end', 'time', { value: settings.quiet_end || '' });
    qCard.append(form([{ el: qs }, { el: qe }], 'Save', async () => {
      await api('/settings', { method: 'PUT', body: { tz_offset_minutes: -new Date().getTimezoneOffset(), quiet_start: qs.value || null, quiet_end: qe.value || null } }); render();
    }, box), h('p', { class: 'muted' }, 'Your time zone is saved automatically from this browser.'));
    wrap.append(box, card, logCard, qCard);
    return wrap;
  }

  // ---------- Money ----------
  async function viewMoney() {
    const wrap = h('div'); const box = h('div');
    const s = await api('/expenses/summary');
    const card = h('div', { class: 'card' }, h('h2', {}, `Spending ${s.month}`),
      h('p', {}, h('strong', {}, s.total.toFixed(2)), `  (daily avg ${s.daily_average.toFixed(2)}${s.change_percent != null ? `, ${s.change_percent >= 0 ? '+' : ''}${s.change_percent}% vs last month` : ''})`));
    for (const c of s.by_category) {
      card.append(h('div', {}, h('div', { class: 'row' }, h('span', { class: 'grow' }, c.category), h('span', { class: 'muted' }, c.budget ? `${c.total.toFixed(2)} / ${c.budget}` : c.total.toFixed(2))), c.budget ? bar(c.percent_of_budget, c.status) : null));
    }
    const amt = input('Amount', 'number', { step: '0.01' }), cat = input('Category'), note = input('Note (optional)');
    const add = h('div', { class: 'card' }, h('h2', {}, 'Add expense'), form([{ el: amt }, { el: cat }, { el: note }], 'Add', async () => {
      await api('/expenses', { method: 'POST', body: { amount: Number(amt.value), category: cat.value, ...(note.value ? { note: note.value } : {}) } }); render();
    }, box));
    const bc = input('Category'), bl = input('Monthly limit', 'number');
    const bud = h('div', { class: 'card' }, h('h2', {}, 'Set a budget'), form([{ el: bc }, { el: bl }], 'Save', async () => { await api('/budgets', { method: 'PUT', body: { category: bc.value, monthly_limit: Number(bl.value) } }); render(); }, box));
    wrap.append(box, card, add, bud);
    return wrap;
  }

  // ---------- Insights ----------
  async function viewInsights() {
    const wrap = h('div');
    const w = await api('/insights/weekly');
    const tips = h('div', { class: 'card' }, h('h2', {}, 'This week'), h('ul', {}, w.tips.map((t) => h('li', {}, t))));
    const stats = h('div', { class: 'card' }, h('h2', {}, 'Numbers'),
      h('p', {}, `Habits: ${w.habits.completion_rate ?? '-'}% complete · Tasks done: ${w.tasks.completed}, overdue: ${w.tasks.overdue}`),
      h('p', {}, `Spending: ${w.spending.this_week} (last week ${w.spending.last_week}) · Limit days exceeded: ${w.screen_time.limit_days_exceeded}`));
    const coachBox = h('div', { class: 'card' }, h('h2', {}, 'AI coach'), h('button', { class: 'btn', onclick: async (ev) => {
      ev.target.disabled = true; ev.target.textContent = 'Thinking...';
      try { const c = await api('/insights/coach'); coachBox.replaceChildren(h('h2', {}, `Coach tips (${c.source === 'ai' ? 'AI' : 'rule-based'})`), h('ul', {}, c.tips.map((t) => h('li', {}, t)))); } catch (e) { showError(coachBox, e); }
    } }, 'Get coach tips'), h('p', { class: 'muted' }, 'Only aggregated numbers are used, never your task titles or notes.'));
    wrap.append(tips, stats, coachBox);
    return wrap;
  }

  const TABS = { today: ['Today', viewToday], balance: ['Balance', viewBalance], limits: ['Limits', viewLimits], money: ['Money', viewMoney], insights: ['Insights', viewInsights] };

  async function render() {
    if (!state.token) return root.replaceChildren(renderAuth());
    const main = h('main', {}, h('p', { class: 'muted' }, 'Loading...'));
    root.replaceChildren(
      h('header', { class: 'top' }, h('h1', {}, `Hi ${state.name || ''}`), h('button', { class: 'btn ghost', onclick: logout }, 'Log out')),
      main,
      h('nav', {}, Object.entries(TABS).map(([k, [label]]) => h('button', { class: state.tab === k ? 'on' : '', onclick: () => { state.tab = k; render(); } }, label))));
    api('/admin/stats').then(() => root.querySelector('header.top')?.append(h('a', { href: '/admin.html' }, 'Admin'))).catch(() => {});
    try { main.replaceChildren(await TABS[state.tab][1]()); } catch (e) { main.replaceChildren(h('div', { class: 'err' }, e.message)); }
  }
  render();
})();
