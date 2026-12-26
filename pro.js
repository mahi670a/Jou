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
    const rgb = () => neon() ? '134,191,176' : '0,158,110';
    Chart.register({
      id: 'jmModern',
      beforeUpdate(chart) {
        if (chart.config.type !== 'line') return;
        chart.data.datasets.forEach(d => {
          const up = rgb(), down = neon() ? '224,146,154' : '224,49,75';
          const falls = i => i > 0 && Number(d.data[i]?.y ?? d.data[i]) < Number(d.data[i - 1]?.y ?? d.data[i - 1]);
          const color = `rgb(${up})`;
          const dot = c => `rgb(${falls(c.dataIndex) ? down : up})`;
          // green while the curve rises, red on every losing leg
          d.segment = {
            borderColor: c => `rgb(${c.p1.parsed.y < c.p0.parsed.y ? down : up})`,
            backgroundColor: c => `rgba(${c.p1.parsed.y < c.p0.parsed.y ? down : up},.22)`
          };
          Object.assign(d, {
            borderColor: color, borderWidth: 3, fill: true, cubicInterpolationMode: 'monotone',
            pointRadius: c => c.dataIndex === c.dataset.data.length - 1 ? 5 : 0,
            pointHoverRadius: 7, pointHitRadius: 16, pointBackgroundColor: dot, pointHoverBackgroundColor: dot,
            pointBorderColor: neon() ? '#1d2129' : '#fff', pointBorderWidth: 2,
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
        Object.assign(o.plugins.tooltip, { backgroundColor: '#232833', titleColor: '#98a69b', bodyColor: '#fff', padding: 12, cornerRadius: 12, displayColors: false });
      }
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', styleCharts);
  else styleCharts();
})();

/* v16.12: risk/reward bar, Shamsi date picker, "saved" feedback */
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('tradeForm');
  const $ = id => document.getElementById(id);
  if (!form) return;
  const num = id => parseStrictNumber($(id).value);
  const make = (tag, cls, html) => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html || ''; return e; };

  // 1) risk / reward bar
  const bar = make('div', 'rr', '<b class="rr-risk"></b><b class="rr-reward"></b><span></span>');
  $('entryPrice').closest('.form-card').appendChild(bar);
  const drawBar = () => {
    const e = num('entryPrice'), s = num('stopLoss'), t = num('takeProfit'), short = $('type').value === 'sell';
    const [risk, reward, text] = [bar.children[0], bar.children[1], bar.children[2]];
    const filled = e > 0 && s > 0 && t > 0;
    const ok = filled && (short ? t < e && e < s : s < e && e < t);
    bar.className = 'rr' + (ok ? ' rr--ok' : filled ? ' rr--bad' : '') + (short ? ' rr--short' : '');
    if (!ok) {
      risk.style.flexGrow = reward.style.flexGrow = 1;
      text.textContent = filled ? 'ترتیب قیمت‌ها با نوع معامله نمی‌خواند' : 'ریسک و ریوارد';
      return;
    }
    const a = Math.abs(e - s), b = Math.abs(t - e);
    risk.style.flexGrow = a / (a + b);
    reward.style.flexGrow = b / (a + b);
    const pct = v => (v / e * 100).toFixed(2) + '%';
    const loss = `ضرر ${pct(a)}`, gain = `سود ${pct(b)}`;
    text.textContent = (short ? [loss, gain] : [gain, loss]).join('   •   ');
  };

  // 2) Shamsi date on top of the original (hidden) input
  const input = $('date');
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const parts = d => {
    const o = {};
    new Intl.DateTimeFormat('en-US-u-ca-persian', { year: 'numeric', month: 'numeric', day: 'numeric' })
      .formatToParts(d).forEach(p => { o[p.type] = parseInt(p.value, 10); });
    return o;
  };
  const toGregorian = (y, m, day) => {
    const d = new Date(y + 621, 2, 18, 12);
    while (!(parts(d).month === 1 && parts(d).day === 1)) d.setDate(d.getDate() + 1);
    d.setDate(d.getDate() + (m <= 6 ? (m - 1) * 31 : 186 + (m - 7) * 30) + day - 1);
    return d;
  };
  const fa = n => Number(n).toLocaleString('fa-IR', { useGrouping: false });
  const months = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  const btn = make('button', 'jdate-btn');
  btn.type = 'button';
  const pop = make('div', 'jdate-pop', '<select aria-label="روز"></select><select aria-label="ماه"></select><select aria-label="سال"></select><input type="time" aria-label="ساعت"><button type="button">تأیید</button>');
  pop.hidden = true;
  input.classList.add('jdate-source');
  input.after(btn, pop);
  const [dSel, mSel, ySel, time, done] = pop.children;
  const fill = (sel, list) => { sel.replaceChildren(...list.map(([v, l]) => new Option(l, v))); };
  fill(mSel, months.map((m, i) => [i + 1, m]));
  const read = () => input.value ? new Date(input.value) : new Date();
  const show = () => {
    const d = read(), p = parts(d);
    btn.textContent = `${fa(p.day)} ${months[p.month - 1]} ${fa(p.year)}  •  ${d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}`;
  };
  const fillDays = day => {
    const m = +mSel.value, y = +ySel.value;
    const max = m <= 6 ? 31 : m < 12 ? 30 : parts(toGregorian(y, 12, 30)).month === 12 ? 30 : 29;
    fill(dSel, Array.from({ length: max }, (_, i) => [i + 1, fa(i + 1)]));
    dSel.value = Math.min(day, max);
  };
  const open = () => {
    const d = read(), p = parts(d), now = parts(new Date()).year;
    const from = Math.min(p.year, now - 5), to = Math.max(p.year, now);
    fill(ySel, Array.from({ length: to - from + 1 }, (_, i) => [from + i, fa(from + i)]));
    ySel.value = p.year;
    mSel.value = p.month;
    fillDays(p.day);
    time.value = d.toTimeString().slice(0, 5);
    pop.hidden = false;
  };
  const save = () => {
    const d = toGregorian(+ySel.value, +mSel.value, +dSel.value);
    const two = n => String(n).padStart(2, '0');
    input.value = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${time.value || '00:00'}`;
  };
  Object.defineProperty(input, 'value', {
    get() { return proto.get.call(this); },
    set(v) { proto.set.call(this, v); show(); setTimeout(drawBar); }
  });
  btn.addEventListener('click', () => { pop.hidden ? open() : (pop.hidden = true); });
  mSel.addEventListener('change', () => { fillDays(+dSel.value); save(); });
  ySel.addEventListener('change', () => { fillDays(+dSel.value); save(); });
  dSel.addEventListener('change', save);
  time.addEventListener('change', save);
  done.addEventListener('click', () => { save(); pop.hidden = true; });
  document.addEventListener('click', e => { if (!pop.hidden && !pop.contains(e.target) && e.target !== btn) pop.hidden = true; });

  const refresh = () => setTimeout(() => { drawBar(); show(); });
  ['input', 'click', 'reset'].forEach(ev => form.addEventListener(ev, refresh));
  refresh();

  // 3) confirmation once a new trade is really stored
  let watch;
  form.addEventListener('submit', () => {
    clearInterval(watch);
    const known = new Set(trades.map(t => t.id));
    let tries = 0;
    watch = setInterval(() => {
      const t = trades.find(x => !known.has(x.id));
      if (++tries > 50) clearInterval(watch);
      if (!t) return;
      clearInterval(watch);
      const toast = make('div', 'saved', '<i>✓</i><div><strong>ثبت شد</strong><small></small></div><button type="button">دیدن</button>');
      toast.setAttribute('role', 'status');
      toast.querySelector('small').textContent = `${t.symbol} • ${t.type === 'sell' ? 'شورت' : 'لانگ'} • ورود ${t.entryPrice}`;
      toast.querySelector('button').onclick = () => {
        document.querySelector('.open-trade-date')?.closest('[class*="open-trade"]:not(span)')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        toast.remove();
      };
      document.body.appendChild(toast);
      setTimeout(() => toast.remove(), 4000);
    }, 100);
  }, true);
});

/* v16.17: a ring where a button is tapped */
document.addEventListener('pointerdown', e => {
  if (!e.target.closest('button, a.toolbar-btn')) return;
  const ring = document.createElement('span');
  ring.className = 'jm-ripple';
  const z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
  ring.style.left = `${e.clientX / z}px`;
  ring.style.top = `${e.clientY / z}px`;
  document.body.appendChild(ring);
  setTimeout(() => ring.remove(), 550);
});
