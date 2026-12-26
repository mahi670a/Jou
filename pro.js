(() => {
  const root = document.documentElement, $ = id => document.getElementById(id);
  const embed = new URLSearchParams(location.search).has('embed');
  const isCalc = document.body.classList.contains('calc-page');
  if (embed) root.classList.add('embed');
  let frame, drawer, lastFocus;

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
    frame?.contentWindow.postMessage({ jm: 'theme', t }, '*');
    paintCharts();
  }
  function themeButton(where) {
    if (!where) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'theme-btn';
    b.onclick = () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark', true);
    where.append(b);
  }

  function calculatorPage() {
    themeButton(document.querySelector('.calc-topbar-actions'));
    const changed = id => $(id).dispatchEvent(new Event('input', { bubbles: true }));
    [['stop', [0.25, 0.5, 1, 2], '%'], ['rr', [1, 2, 3, 5], 'R'], ['leverage', [3, 5, 10, 20], 'x']].forEach(([id, vals, unit]) => {
      const row = document.createElement('div'); row.className = 'chips';
      vals.forEach(v => {
        const b = document.createElement('button'); b.type = 'button'; b.dir = 'ltr';
        b.textContent = v + unit; b.dataset.v = v;
        b.onclick = () => { $(id).value = v; changed(id); };
        row.append(b);
      });
      const mark = () => [...row.children].forEach(b => b.classList.toggle('on', parseStrictNumber($(id).value) === +b.dataset.v));
      $(id).addEventListener('input', mark); $(id).after(row); setTimeout(mark);
    });
    ['position-value', 'margin-value', 'quantity-value'].forEach(id => {
      const el = $(id); el.classList.add('copyable'); el.title = 'برای کپی بزنید'; el.tabIndex = 0;
      el.onclick = () => navigator.clipboard?.writeText(el.textContent.replace(/[$,]/g, '')).then(() => showNotification('کپی شد'));
      el.onkeydown = e => { if (e.key === 'Enter') el.click(); };
    });
    if (!embed) return;
    const bar = document.createElement('div'); bar.className = 'send-bar';
    bar.innerHTML = '<span>انتقال به فرم ثبت معامله</span><button type="button" data-d="buy">خرید (Long)</button><button type="button" data-d="sell">فروش (Short)</button>';
    bar.onclick = e => {
      const d = e.target.dataset.d; if (!d) return;
      const [entry, stop, rr, risk] = ['entry', 'stop', 'rr', 'riskPercent'].map(i => parseStrictNumber($(i).value));
      if (!(entry > 0 && stop > 0 && stop < 100 && rr >= 0 && risk > 0 && risk <= 100)) return showNotification('اول مقادیر را کامل و درست وارد کنید');
      const s = d === 'buy' ? 1 : -1, num = n => String(+n.toPrecision(10));
      parent.postMessage({ jm: 'fill', d, entry: num(entry), sl: num(entry * (1 - s * stop / 100)), tp: num(entry * (1 + s * stop * rr / 100)), risk: num(risk) }, '*');
    };
    document.body.append(bar);
    addEventListener('keydown', e => { if (e.key === 'Escape') parent.postMessage({ jm: 'close' }, '*'); });
    parent.postMessage({ jm: 'ready' }, '*');
  }

  function syncAccount() {
    if (typeof getEquity !== 'function') return;
    frame.contentWindow.postMessage({ jm: 'account', capital: Math.round(getEquity() * 100) / 100,
      vip: (typeof activeAccount !== 'undefined' && activeAccount && (activeAccount.vipLevel || activeAccount.vip)) || null }, '*');
  }
  function openCalc() {
    lastFocus = document.activeElement;
    if (!drawer) {
      drawer = document.createElement('div'); drawer.className = 'calc-drawer';
      drawer.innerHTML = '<div class="scrim"></div><div class="panel" role="dialog" aria-modal="true" aria-label="ماشین‌حساب"><header><b>ماشین‌حساب ریسک</b><button type="button" aria-label="بستن"><i class="fas fa-xmark"></i></button></header><iframe title="ماشین‌حساب ریسک" src="calculator/index.html?embed=1"></iframe></div>';
      document.body.append(drawer);
      frame = drawer.querySelector('iframe');
      drawer.querySelector('.scrim').onclick = drawer.querySelector('header button').onclick = closeCalc;
      drawer.offsetWidth;
    } else syncAccount();
    drawer.classList.add('open'); document.body.style.overflow = 'hidden';
    drawer.querySelector('header button').focus();
  }
  function closeCalc() {
    drawer?.classList.remove('open'); document.body.style.overflow = ''; lastFocus?.focus();
  }

  addEventListener('message', e => {
    const m = e.data || {};
    if (isCalc) {
      if (!embed || e.source !== parent) return;
      if (m.jm === 'theme') setTheme(m.t);
      if (m.jm === 'account') [['capital', m.capital > 0 && m.capital], ['vipLevel', m.vip]].forEach(([id, v]) => {
        if (v) { $(id).value = v; $(id).dispatchEvent(new Event('input')); }
      });
      return;
    }
    if (!frame || e.source !== frame.contentWindow) return;
    if (m.jm === 'ready') { setTheme(root.dataset.theme); syncAccount(); }
    if (m.jm === 'close') closeCalc();
    if (m.jm === 'fill') {
      closeCalc(); switchSection('trade-form'); setTradeType(m.d);
      Object.entries({ entryPrice: m.entry, stopLoss: m.sl, takeProfit: m.tp, riskPercent: m.risk }).forEach(([id, v]) => {
        const el = $(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.classList.add('filled');
        setTimeout(() => el.classList.remove('filled'), 2500);
      });
      calculateRisk(); $('symbol').focus();
      showNotification('اعداد وارد فرم شد؛ نماد را بنویسید و ثبت کنید.', 'success');
    }
  });

  if (isCalc) calculatorPage();
  else {
    themeButton(document.querySelector('.topbar-tools'));
    themeButton(document.querySelector('.mobile-calc-link')?.parentElement);
    document.querySelectorAll('a[href="calculator/"]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); openCalc(); }));
    addEventListener('keydown', e => {
      if (e.key === 'Escape' && drawer?.classList.contains('open')) closeCalc();
      if (e.altKey && e.code === 'KeyC') { e.preventDefault(); openCalc(); }
    });
    if (window.Chart) Chart.register({ id: 'jmTheme', afterInit: () => queueMicrotask(paintCharts) });
  }
  setTheme(root.dataset.theme || 'light');
})();
