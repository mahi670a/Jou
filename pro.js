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
  // The calculator starts from the active account's base capital in the journal (read only).
  function journalCapital() {
    const input = document.getElementById('capital');
    if (!document.body.classList.contains('calc-page') || !input || !window.indexedDB) return;
    const open = indexedDB.open('CryptoJournal');
    open.onupgradeneeded = () => open.transaction.abort(); // no journal yet: create nothing
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction(['accounts', 'settings']);
        const accounts = tx.objectStore('accounts').getAll(), active = tx.objectStore('settings').get('activeAccountId');
        tx.oncomplete = () => {
          const id = parseInt(active.result?.value) || 1;
          const acc = accounts.result.find(a => a.id === id) || accounts.result[0];
          if (acc && acc.balance > 0) { input.value = acc.balance; input.dispatchEvent(new Event('input')); }
          const vip = document.getElementById('vipLevel');
          if (acc?.vipLevel) { vip.value = acc.vipLevel; vip.dispatchEvent(new Event('change')); }
          db.close();
        };
      } catch (e) { db.close(); }
    };
  }
  addEventListener('load', journalCapital);
  addEventListener('pageshow', e => { if (e.persisted) journalCapital(); });
  document.querySelector('.calc-reset')?.addEventListener('click', () => setTimeout(journalCapital));
  if (window.Chart) Chart.register({ id: 'jmTheme', afterInit: () => queueMicrotask(paintCharts) });
  setTheme(root.dataset.theme || 'light');
  // Pulse a figure when it changes, so live updates are visible.
  document.querySelectorAll('#currentBalance,#totalPnL,#historyNetPnl,#position-value,#margin-value,#quantity-value,#loss-value').forEach(el => {
    let last = el.textContent;
    new MutationObserver(() => {
      if (el.textContent === last) return;
      last = el.textContent;
      el.classList.remove('jm-pop'); void el.offsetWidth; el.classList.add('jm-pop');
    }).observe(el, { childList: true, characterData: true, subtree: true });
  });
  // One modern look for every line chart.
  const styleCharts = () => {
    if (!window.Chart) return;
    const neon = () => document.documentElement.dataset.theme === 'dark';
    const rgb = () => neon() ? '182,255,59' : '0,158,110';
    Chart.register({
      id: 'jmModern',
      beforeUpdate(chart) {
        if (chart.config.type !== 'line') return;
        chart.data.datasets.forEach(d => {
          const color = `rgb(${rgb()})`;
          Object.assign(d, {
            borderColor: color, borderWidth: 3, fill: true, cubicInterpolationMode: 'monotone',
            pointRadius: c => c.dataIndex === c.dataset.data.length - 1 ? 5 : 0,
            pointHoverRadius: 7, pointHitRadius: 16, pointBackgroundColor: color,
            pointBorderColor: neon() ? '#151a17' : '#fff', pointBorderWidth: 2,
            backgroundColor: c => {
              const area = c.chart.chartArea;
              if (!area) return `rgba(${rgb()},.12)`;
              const g = c.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
              g.addColorStop(0, `rgba(${rgb()},.38)`);
              g.addColorStop(1, `rgba(${rgb()},0)`);
              return g;
            }
          });
        });
        const o = chart.options;
        o.interaction = { mode: 'index', intersect: false };
        o.scales.x.grid.display = false;
        o.scales.y.grid.color = neon() ? 'rgba(255,255,255,.07)' : 'rgba(10,60,45,.08)';
        o.scales.x.border.display = false;
        o.scales.y.border.display = false;
        o.scales.y.border.dash = [4, 5];
        o.plugins.legend.display = false;
        Object.assign(o.plugins.tooltip, { backgroundColor: '#111512', titleColor: '#98a69b', bodyColor: '#fff', padding: 12, cornerRadius: 12, displayColors: false });
      },
      beforeDatasetDraw(chart) {
        if (chart.config.type !== 'line') return;
        chart.ctx.save();
        chart.ctx.shadowColor = `rgba(${rgb()},.45)`;
        chart.ctx.shadowBlur = 12;
        chart.ctx.shadowOffsetY = 4;
      },
      afterDatasetDraw(chart) {
        if (chart.config.type === 'line') chart.ctx.restore();
      }
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', styleCharts);
  else styleCharts();
})();
