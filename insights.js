/* JournalMe 16.1: read-only dashboard, calendar, analysis and history sorting. */
(() => {
  const $ = id => document.getElementById(id);
  const esc = s => escapeHTML(String(s));
  const day = d => new Date(d).toDateString();
  const closed = () => trades.filter(t => t.status === 'closed')
    .map(t => ({ t, p: calculateTradePnL(t), d: new Date(getTradeRecognitionDate(t)) }))
    .sort((a, b) => a.d - b.d);
  const sum = a => a.reduce((s, x) => s + x.p, 0);
  const card = (label, val, cls = '') => `<div class="stat-card"><small>${label}</small><b class="${cls}" dir="ltr">${val}</b></div>`;
  const tone = n => n > 0 ? 'up' : n < 0 ? 'down' : '';
  const add = (parent, id) => { const e = document.createElement('div'); e.id = id; const h = parent.querySelector('.section-title'); h.after(e); return e; };
  const dash = add($('dashboard-section'), 'overview');
  const stats = $('stats-section');
  const periods = document.createElement('div'); periods.id = 'periods'; stats.append(periods);
  const charts = {};
  let offset = 0;

  function chart(id, type, labels, data, colors) {
    if (charts[id]) charts[id].destroy();
    if (!window.Chart || !$(id)) return;
    charts[id] = new Chart($(id), { type, data: { labels, datasets: [{ data, backgroundColor: colors, maxBarThickness: 48, borderColor: type === 'line' ? '#2dfb91' : '#0e1714', tension: .25, pointRadius: 2 }] },
      options: { maintainAspectRatio: false, animation: false, plugins: { legend: { display: type === 'doughnut' } } } });
  }

  function calendar(rows) {
    const fmt = new Intl.DateTimeFormat('en-u-ca-persian', { day: 'numeric' });
    const dom = d => parseInt(fmt.format(d), 10);
    let first = new Date(); first.setHours(12, 0, 0, 0);
    first.setDate(first.getDate() - dom(first) + 1);
    for (let i = 0; i < Math.abs(offset); i++) {
      first.setDate(first.getDate() + (offset < 0 ? -1 : 32));
      first.setDate(first.getDate() - dom(first) + 1);
    }
    const title = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { month: 'long', year: 'numeric' }).format(first);
    let cells = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'].map(x => `<i>${x}</i>`).join('') + '<span></span>'.repeat((first.getDay() + 1) % 7);
    const d = new Date(first);
    do {
      const list = rows.filter(x => day(x.d) === day(d)), p = sum(list);
      cells += `<div class="${list.length ? tone(p) : ''}"><span>${dom(d).toLocaleString('fa-IR')}</span>${list.length ? `<b dir="ltr">${formatSigned(p)}</b>` : ''}</div>`;
      d.setDate(d.getDate() + 1);
    } while (dom(d) !== 1);
    return `<div class="cal-head"><button type="button" class="month-btn" data-cal="-1">ماه قبل</button><h3>${title}</h3><button type="button" class="month-btn" data-cal="1">ماه بعد</button></div><div class="cal">${cells}</div>`;
  }

  function renderDash() {
    const rows = closed(), wins = rows.filter(x => x.p > 0), losses = rows.filter(x => x.p < 0);
    const gl = -sum(losses), net = sum(rows);
    const rr = trades.map(t => parseFloat(String(t.riskRewardRatio).split(':').pop())).filter(n => n > 0);
    const side = type => { const l = rows.filter(x => x.t.type === type); return `${l.length} | ${formatSigned(sum(l))}`; };
    const recent = [...trades].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 5);
    dash.innerHTML = `<div class="kpis">${
      card('موجودی حساب', formatCurrency(initialAccountBalance + net)) +
      card('سود و زیان خالص', formatSigned(net), tone(net)) +
      card('Win Rate', rows.length ? (wins.length / rows.length * 100).toFixed(1) + '%' : '-') +
      card('کل معاملات', trades.length) +
      card('Profit Factor', gl ? (sum(wins) / gl).toFixed(2) : wins.length ? '∞' : '-') +
      card('میانگین R/R برنامه‌ریزی‌شده', rr.length ? '1:' + (rr.reduce((a, b) => a + b, 0) / rr.length).toFixed(2) : '-') +
      card('Long', side('buy')) + card('Short', side('sell'))}</div>
      <h3>منحنی سرمایه</h3><div class="chart-box"><canvas id="equityChart"></canvas></div>${calendar(rows)}
      <h3>آخرین معاملات</h3>${recent.map(t => `<button type="button" class="recent" data-id="${Number(t.id)}"><span dir="ltr">${esc(t.symbol)}</span><span>${t.type === 'buy' ? 'لانگ' : 'شورت'}</span><b class="${tone(calculateTradePnL(t))}" dir="ltr">${t.status === 'open' ? 'باز' : formatSigned(calculateTradePnL(t))}</b></button>`).join('') || '<p>هنوز معامله‌ای ثبت نشده است.</p>'}
      <h3>جزئیات ماه</h3>`;
    let eq = initialAccountBalance;
    chart('equityChart', 'line', ['شروع', ...rows.map((x, i) => i + 1)], [eq, ...rows.map(x => eq += x.p)], '#2dfb91');
  }

  function renderPeriods() {
    const rows = closed();
    const group = key => rows.reduce((m, x) => m.set(key(x.d), (m.get(key(x.d)) || 0) + x.p), new Map());
    const month = group(d => new Intl.DateTimeFormat('fa-IR-u-ca-persian', { month: 'long', year: 'numeric' }).format(d));
    const week = group(d => { const s = new Date(d); s.setDate(s.getDate() - (s.getDay() + 1) % 7); return s.toLocaleDateString('fa-IR'); });
    periods.innerHTML = ['عملکرد ماهانه:monthChart', 'عملکرد هفتگی:weekChart', 'سودده و زیان‌ده:splitChart']
      .map(x => x.split(':')).map(([n, id]) => `<h3>${n}</h3><div class="chart-box"><canvas id="${id}"></canvas></div>`).join('');
    for (const [id, m] of [['monthChart', month], ['weekChart', week]]) {
      const v = [...m.values()].slice(-12);
      chart(id, 'bar', [...m.keys()].slice(-12), v, v.map(n => n >= 0 ? '#2dfb91' : '#ff5d6c'));
    }
    chart('splitChart', 'doughnut', ['سودده', 'زیان‌ده'], [rows.filter(x => x.p > 0).length, rows.filter(x => x.p < 0).length], ['#2dfb91', '#ff5d6c']);
  }

  const refresh = () => {
    if ($('dashboard-section').classList.contains('active-section')) renderDash();
    if (stats.classList.contains('active-section')) renderPeriods();
  };
  dash.addEventListener('click', e => {
    const cal = e.target.closest('[data-cal]'), rec = e.target.closest('[data-id]');
    if (cal) { offset += Number(cal.dataset.cal); renderDash(); }
    if (rec) showTradeDetails(Number(rec.dataset.id));
  });

  const sel = document.createElement('select');
  sel.id = 'histSort'; sel.setAttribute('aria-label', 'مرتب‌سازی');
  sel.innerHTML = '<option value="">جدیدترین</option><option value="old">قدیمی‌ترین</option><option value="best">بیشترین سود</option><option value="worst">بیشترین ضرر</option><option value="sym">نماد</option>';
  $('histCount').before(sel);
  const sorters = { old: (a, b) => new Date(a.date) - new Date(b.date), best: (a, b) => calculateTradePnL(b) - calculateTradePnL(a), worst: (a, b) => calculateTradePnL(a) - calculateTradePnL(b), sym: (a, b) => a.symbol.localeCompare(b.symbol) };
  window.sortHistory = list => sorters[sel.value] ? [...list].sort(sorters[sel.value]) : list;
  sel.onchange = () => loadTrades();

  for (const name of ['switchSection', 'loadTrades']) {
    const original = window[name];
    window[name] = function (...args) { const r = original.apply(this, args); refresh(); return r; };
  }

  const acc = document.createElement('button');
  acc.type = 'button'; acc.className = 'toolbar-btn'; acc.title = 'مدیریت حساب‌ها';
  acc.innerHTML = '<i class="fas fa-university" aria-hidden="true"></i><span>مدیریت حساب‌ها</span>';
  acc.onclick = () => toggleModal('accountModal');
  document.querySelector('.toolbar-menu').append(acc);
})();
