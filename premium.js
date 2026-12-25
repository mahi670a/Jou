(() => {
  const head = document.querySelector('.toolbar-header');
  if (!head) return;
  const b = document.createElement('button');
  b.type = 'button'; b.id = 'sideToggle';
  b.innerHTML = '<i class="fas fa-bars" aria-hidden="true"></i>';
  head.appendChild(b);
  document.querySelectorAll('.toolbar-btn, .calculator-btn').forEach(x => x.title = x.textContent.trim());
  const set = mini => {
    document.body.classList.toggle('side-mini', mini);
    b.setAttribute('aria-expanded', String(!mini));
    b.setAttribute('aria-label', mini ? 'باز کردن منو' : 'جمع کردن منو');
    setTimeout(() => dispatchEvent(new Event('resize')), 200);
  };
  let saved = null;
  try { saved = localStorage.getItem('jm-side'); } catch {}
  set(saved ? saved === 'mini' : innerWidth < 1100);
  b.onclick = () => {
    const mini = !document.body.classList.contains('side-mini');
    set(mini);
    try { localStorage.setItem('jm-side', mini ? 'mini' : 'full'); } catch {}
  };
})();
