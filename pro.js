(() => {
  const root = document.documentElement;

  function paintCharts() {
    if (!window.Chart) return;
    const dark = root.dataset.theme === 'dark';
    Chart.defaults.color = dark ? '#a9bbb0' : '#657168';
    Object.values(Chart.instances).forEach(c => {
      Object.values(c.config.options?.scales || {}).forEach(s => {
        s.ticks ||= {}; s.grid ||= {};
        s.ticks.color = Chart.defaults.color;
        s.grid.color = dark ? 'rgba(255,255,255,.08)' : 'rgba(18,36,29,.07)';
      });
      c.update('none');
    });
  }
  function setTheme(t, save) {
    root.dataset.theme = t;
    if (save) try { localStorage.setItem('jm_theme', t); } catch (e) {}
    document.querySelectorAll('.theme-btn').forEach(b => {
      b.innerHTML = `<i class="fas fa-${t === 'dark' ? 'sun' : 'moon'}" aria-hidden="true"></i>`;
      b.setAttribute('aria-label', t === 'dark' ? 'حالت روشن' : 'حالت تاریک');
    });
    paintCharts();
  }
  function themeButton(where) {
    if (!where) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'theme-btn';
    b.onclick = () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true);
    where.append(b);
  }

  themeButton(document.querySelector('.topbar-tools'));
  themeButton(document.querySelector('.mobile-calc-link')?.parentElement);
  themeButton(document.querySelector('.calc-topbar-actions'));
  addEventListener('pageshow', () => { try { const t = localStorage.getItem('jm_theme'); if (t) setTheme(t); } catch (e) {} });
  if (window.Chart) Chart.register({ id: 'jmTheme', afterInit: () => queueMicrotask(paintCharts) });
  setTheme(root.dataset.theme || 'light');
})();
