(() => {
  const bar = document.querySelector('.toolbar');
  const fit = () => document.documentElement.style.setProperty('--bar', bar.offsetHeight + 'px');
  if (bar) { fit(); addEventListener('resize', fit); document.fonts.ready.then(fit); }
  document.querySelectorAll('.toolbar-btn, .calculator-btn').forEach(x => x.title = x.textContent.trim());

  // دکمه‌های لانگ/شورت؛ select اصلی منبع داده باقی می‌ماند
  const sel = document.getElementById('type');
  if (!sel) return;
  const seg = document.createElement('div');
  seg.className = 'seg'; seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'نوع معامله');
  seg.innerHTML = '<button type="button" data-v="buy">لانگ</button><button type="button" data-v="sell">شورت</button>';
  sel.after(seg);
  sel.style.display = 'none';
  const paint = () => seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === sel.value)));
  seg.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    sel.value = b.dataset.v;
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    paint();
  };
  for (const name of ['editTrade', 'resetForm']) {
    const original = window[name];
    window[name] = function (...args) { const r = original.apply(this, args); paint(); return r; };
  }
  sel.form.addEventListener('reset', () => setTimeout(paint));
  paint();
})();
