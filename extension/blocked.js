const params = new URLSearchParams(location.search);
const mode = params.get('mode');
let back = null;
try { const u = new URL(params.get('back')); if (/^https?:$/.test(u.protocol)) back = u.href; } catch { /* ignore */ }

const text = document.getElementById('text');
const go = document.getElementById('go');
if (mode === 'block') {
  text.textContent = 'You set this site to be blocked once its daily limit is used up. Come back tomorrow.';
} else if (back) {
  let left = 15;
  text.textContent = `You are over your limit. Take a breath: ${left}s`;
  const t = setInterval(() => {
    left -= 1;
    if (left > 0) { text.textContent = `You are over your limit. Take a breath: ${left}s`; return; }
    clearInterval(t);
    text.textContent = 'Do you really need to continue?';
    go.hidden = false; go.textContent = 'Continue anyway';
    go.addEventListener('click', () => { location.href = back; });
  }, 1000);
}
