(() => {
  const root = document.getElementById('admin');
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) k.startsWith('on') ? el.addEventListener(k.slice(2), v) : el.setAttribute(k, v);
    el.append(...kids.flat());
    return el;
  }
  async function api(path, body, method = body ? 'POST' : 'GET') {
    const res = await fetch(`/admin${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('token')}` }, body: body && JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(res.status === 401 ? 'Log in on the dashboard first' : data.error || 'Request failed'), { status: res.status });
    return data;
  }
  const error = h('div', { role: 'alert' });
  const fail = (e) => {
    if (e.status === 403) return root.replaceChildren(h('div', { class: 'err' }, 'Admin only'));
    error.replaceChildren(h('div', { class: 'err' }, e.message));
  };
  const select = (...opts) => h('select', {}, opts.map(([v, t]) => h('option', { value: v }, t)));
  const card = (title, ...kids) => h('div', { class: 'card' }, h('h2', {}, title), kids);

  const stats = h('div', { class: 'row' });
  const list = h('div');
  const payments = h('div');
  const q = h('input', { class: 'grow', placeholder: 'Search name or email', oninput: () => loadUsers().catch(fail) });
  const filter = select(['', 'Everyone'], ['paid', 'Paid'], ['trial', 'Trial'], ['expired', 'Expired'], ['personal', 'Personal'], ['family', 'Family']);
  filter.addEventListener('change', () => loadUsers().catch(fail));

  let chosen = null;
  const who = h('p', { class: 'muted' }, 'Pick a user below');
  const plan = select(['personal', 'Personal'], ['family', 'Family']);
  const days = h('input', { type: 'number', min: '1', max: '366', value: '30', 'aria-label': 'Days' });
  const amount = h('input', { type: 'number', min: '0', step: '0.01', placeholder: 'Amount (K)' });
  const method = h('input', { placeholder: 'Method, e.g. Airtel Money', maxlength: '40' });
  const note = h('input', { class: 'grow', placeholder: 'Note', maxlength: '500' });
  const approve = h('button', { class: 'btn', onclick: async () => {
    if (!chosen) return fail(new Error('Pick a user first'));
    if (amount.value === '') return fail(new Error('Enter the amount'));
    approve.disabled = true;
    try {
      await api(`/users/${chosen.id}/approve`, { plan: plan.value, days: Number(days.value), amount: Number(amount.value), method: method.value, note: note.value });
      amount.value = note.value = '';
      chosen = null; who.textContent = 'Approved. Pick a user below';
      await load();
    } catch (e) { fail(e); } finally { approve.disabled = false; }
  } }, 'Approve payment');

  async function loadUsers() {
    const users = await api(`/users?q=${encodeURIComponent(q.value)}&filter=${filter.value}`);
    list.replaceChildren(h('table', { width: '100%' }, users.map((u) => h('tr', {},
      h('td', {}, u.name, h('div', { class: 'muted' }, u.email)),
      h('td', {}, h('span', { class: 'pill' }, u.status), h('div', { class: 'muted' }, u.paid_until ? u.paid_until.slice(0, 10) : '')),
      h('td', {},
        h('button', { class: 'btn', onclick: () => { chosen = u; who.textContent = `Approving ${u.name} (${u.email})`; who.scrollIntoView(); } }, 'Select'), ' ',
        h('button', { class: 'btn ghost', onclick: async () => {
          if (!confirm(`Revoke access for ${u.email}?`)) return;
          try { await api(`/users/${u.id}/revoke`, {}); await load(); } catch (e) { fail(e); }
        } }, 'Revoke'))))));
    if (!users.length) list.replaceChildren(h('p', { class: 'muted' }, 'No users match'));
  }
  async function load() {
    error.replaceChildren();
    const [s, p] = await Promise.all([api('/stats'), api('/payments'), loadUsers()]);
    stats.replaceChildren(...[['Paid users', s.active_paid], ['Trials', s.trials], ['Expiring in 7 days', s.expiring_7_days], ['This month', `K${s.month_amount}`]]
      .map(([label, v]) => h('div', { class: 'card grow' }, h('div', { class: 'muted' }, label), h('h2', {}, String(v)))));
    payments.replaceChildren(...p.map((x) => h('p', {}, `${x.created_at.slice(0, 10)}: ${x.email}, K${x.amount}, ${x.plan}`, h('span', { class: 'muted' }, ` ${x.method || 'online'} ${x.note || ''}`))));
  }

  root.replaceChildren(h('p', {}, h('a', { href: '/' }, 'Back to dashboard')), error, stats,
    card('Approve a payment', who, h('div', { class: 'row' }, plan, days, amount, method, note, approve)),
    card('Users', h('div', { class: 'row' }, q, filter), h('div', { style: 'overflow-x:auto' }, list)),
    card('Payments', payments));
  load().catch(fail);
})();
