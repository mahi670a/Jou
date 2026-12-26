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
})();
