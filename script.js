function getPersianDateParts(date) {
    if (!date) return null;
    const d = new Date(date);
    if (isNaN(d)) return null;
    const formatter = new Intl.DateTimeFormat('fa-IR', { year: 'numeric', month: '2-digit', day: '2-digit' });
    const parts = formatter.formatToParts(d);
    let year = '', month = '', day = '';
    for (const p of parts) {
        if (p.type === 'year') year = p.value;
        else if (p.type === 'month') month = p.value;
        else if (p.type === 'day') day = p.value;
    }
    const map = { '۰':'0','۱':'1','۲':'2','۳':'3','۴':'4','۵':'5','۶':'6','۷':'7','۸':'8','۹':'9','٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9' };
    const conv = s => s.split('').map(c => map[c] || c).join('');
    const y = parseInt(conv(year));
    const m = parseInt(conv(month));
    const dd = parseInt(conv(day));
    if (isNaN(y) || isNaN(m) || isNaN(dd)) return null;
    return { year: y, month: m, day: dd };
}

function toPersianDateWithEnglishNumbers(date, withTime = true) {
    if (!date) return '';
    const d = new Date(date);
    if (isNaN(d)) return '';
    const fmt = new Intl.DateTimeFormat('fa-IR', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: withTime ? '2-digit' : undefined, minute: withTime ? '2-digit' : undefined, hour12: false
    });
    const parts = fmt.formatToParts(d);
    let y = '', m = '', dy = '', h = '', mi = '';
    for (const p of parts) {
        if (p.type === 'year') y = p.value;
        else if (p.type === 'month') m = p.value;
        else if (p.type === 'day') dy = p.value;
        else if (p.type === 'hour') h = p.value;
        else if (p.type === 'minute') mi = p.value;
    }
    const map = { '۰':'0','۱':'1','۲':'2','۳':'3','۴':'4','۵':'5','۶':'6','۷':'7','۸':'8','۹':'9','٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9' };
    const conv = s => s.split('').map(c => map[c] || c).join('');
    y = conv(y); m = conv(m); dy = conv(dy);
    return withTime ? `${y}/${m}/${dy} ${conv(h)}:${conv(mi)}` : `${y}/${m}/${dy}`;
}

function formatPersianDate(date, withTime = true) {
    return toPersianDateWithEnglishNumbers(date, withTime);
}

function toNumber(str) {
    const n = parseStrictNumber(str);
    return Number.isFinite(n) ? n : 0;
}

function toLocalDateTimeValue(dateInput) {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (isNaN(d)) return '';
    const off = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - off).toISOString().slice(0, 16);
}

// Realized results of a closed trade belong to the month it was closed.
// Open trades have no realized result yet and are shown in their opening month.
function getTradeRecognitionDate(t) {
    return t.status === 'closed' ? (t.closedDate || t.date) : t.date;
}

function generateUID() {
    return 'trade_' + Date.now() + '_' + Math.random().toString(36).slice(2, 11);
}

let lastTradeId = 0;
function generateTradeId() {
    // Stay within Number.MAX_SAFE_INTEGER so IndexedDB keys and inline handlers round-trip exactly.
    // The monotonic guard makes collisions impossible even when many ids are generated in one millisecond.
    const base = Date.now() * 4096 + Math.floor(Math.random() * 4096);
    lastTradeId = base > lastTradeId ? base : lastTradeId + 1;
    return lastTradeId;
}

function getMimeType(name) {
    if (!name || !name.includes('.')) return 'image/png';
    const ext = name.split('.').pop().toLowerCase();
    const types = { png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp', bmp:'image/bmp', svg:'image/svg+xml', ico:'image/x-icon' };
    return types[ext] || 'image/png';
}

// Exported screenshots are JPEG-compressed but keep their historical entry_*.png names.
// Detect the real type from the file signature so restored data URLs carry the correct MIME type.
function detectImageMimeFromBase64(content, fallbackName) {
    const s = String(content || '').slice(0, 24);
    if (s.startsWith('/9j/')) return 'image/jpeg';
    if (s.startsWith('iVBORw0KGgo')) return 'image/png';
    if (s.startsWith('R0lGOD')) return 'image/gif';
    if (s.startsWith('UklGR')) return 'image/webp';
    if (s.startsWith('Qk')) return 'image/bmp';
    return getMimeType(fallbackName);
}

let editingTradeId = null;
let editBaseBalance = null;
let entryScreenshotRemoved = false;
let exitScreenshotRemoved = false;
let entryImageToken = 0;
let exitImageToken = 0;
let entryPendingToken = null;
let exitPendingToken = null;
const PRESET_STRATEGIES = ['SL', 'Breakout', 'Candle Setup'];
let customStrategies = [];
let isImportCancelled = false;
let importStartTime = 0;
let accountGrowthChart = null;
let monthlyGrowthChart = null;

function escapeHTML(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

class TradingJournalDB {
    constructor() {
        this.dbName = 'CryptoJournal';
        this.version = 4;
        this.db = null;
        this.isReady = false;
    }

    open() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(this.dbName, this.version);
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
                this.db = req.result;
                this.isReady = true;
                console.log('✅ IndexedDB آماده است');
                resolve(this.db);
            };
            req.onupgradeneeded = (ev) => {
                const db = ev.target.result;
                const oldV = ev.oldVersion;
                if (oldV < 1) {
                    const ts = db.createObjectStore('trades', { keyPath: 'id' });
                    ts.createIndex('uid', 'uid', { unique: true });
                    ts.createIndex('accountId', 'accountId', { unique: false });
                    ts.createIndex('date', 'date', { unique: false });
                    ts.createIndex('status', 'status', { unique: false });
                    db.createObjectStore('accounts', { keyPath: 'id' });
                    db.createObjectStore('settings', { keyPath: 'key' });
                }
                if (oldV < 2) {
                    if (!db.objectStoreNames.contains('trades')) return;
                    const ts = ev.target.transaction.objectStore('trades');
                    if (!ts.indexNames.contains('uid')) ts.createIndex('uid', 'uid', { unique: true });
                }
            };
        });
    }

    saveTrade(trade) {
        this.checkReady();
        return new Promise((resolve, reject) => {
            let tx;
            try {
                tx = this.db.transaction(['trades'], 'readwrite');
                tx.objectStore('trades').put(trade);
            } catch (e) { return reject(e); }
            tx.oncomplete = () => resolve(trade.id);
            tx.onerror = () => {
                const err = tx.error;
                if (err && err.name === 'QuotaExceededError') reject(new Error('⚠️ فضای ذخیره‌سازی کافی نیست. لطفاً بکاپ بگیرید و داده‌های قدیمی را حذف کنید.'));
                else reject(err || new Error('خطا در ذخیره معامله'));
            };
            tx.onabort = () => reject(tx.error || new Error('تراکنش لغو شد'));
        });
    }

    saveTrades(tradesArray) {
        this.checkReady();
        return new Promise((resolve, reject) => {
            let tx;
            try {
                tx = this.db.transaction(['trades'], 'readwrite');
                const store = tx.objectStore('trades');
                for (const t of tradesArray) store.put(t);
            } catch (e) { return reject(e); }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => {
                const err = tx.error;
                if (err && err.name === 'QuotaExceededError') reject(new Error('⚠️ فضای ذخیره‌سازی کافی نیست'));
                else reject(err || new Error('تراکنش لغو شد'));
            };
        });
    }

    getTradesByAccount(accountId) {
        this.checkReady();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['trades'], 'readonly');
            const req = tx.objectStore('trades').index('accountId').getAll(parseInt(accountId));
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    }

    getAllTrades() {
        this.checkReady();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['trades'], 'readonly');
            const req = tx.objectStore('trades').getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    }

    getTradeById(tradeId) {
        this.checkReady();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['trades'], 'readonly');
            const req = tx.objectStore('trades').get(parseInt(tradeId));
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    deleteTrade(tradeId) {
        this.checkReady();
        return new Promise((resolve, reject) => {
            let tx;
            try {
                tx = this.db.transaction(['trades'], 'readwrite');
                tx.objectStore('trades').delete(parseInt(tradeId));
            } catch (e) { return reject(e); }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('aborted'));
        });
    }

    deleteTrades(tradeIds) {
        this.checkReady();
        return new Promise((resolve, reject) => {
            let tx;
            try {
                tx = this.db.transaction(['trades'], 'readwrite');
                const store = tx.objectStore('trades');
                for (const id of tradeIds) store.delete(parseInt(id));
            } catch (e) { return reject(e); }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('aborted'));
        });
    }

    saveAccounts(arr) {
        this.checkReady();
        return new Promise((resolve, reject) => {
            let tx;
            try {
                tx = this.db.transaction(['accounts'], 'readwrite');
                const store = tx.objectStore('accounts');
                for (const a of arr) store.put(a);
            } catch (e) { return reject(e); }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('aborted'));
        });
    }

    getAccounts() {
        this.checkReady();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['accounts'], 'readonly');
            const req = tx.objectStore('accounts').getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    }

    deleteAccount(accountId) {
        this.checkReady();
        return new Promise((resolve, reject) => {
            let tx;
            try {
                tx = this.db.transaction(['accounts'], 'readwrite');
                tx.objectStore('accounts').delete(parseInt(accountId));
            } catch (e) { return reject(e); }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('aborted'));
        });
    }

    saveSetting(key, value) {
        this.checkReady();
        return new Promise((resolve, reject) => {
            let tx;
            try {
                tx = this.db.transaction(['settings'], 'readwrite');
                tx.objectStore('settings').put({ key, value });
            } catch (e) { return reject(e); }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('aborted'));
        });
    }

    getSetting(key) {
        this.checkReady();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['settings'], 'readonly');
            const req = tx.objectStore('settings').get(key);
            req.onsuccess = () => resolve(req.result?.value);
            req.onerror = () => reject(req.error);
        });
    }

    getAllSettings() {
        this.checkReady();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['settings'], 'readonly');
            const req = tx.objectStore('settings').getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    }

    checkReady() {
        if (!this.isReady || !this.db) throw new Error('دیتابیس آماده نیست');
    }

    async backup() {
        const accounts = await this.getAccounts();
        const trades = await this.getAllTrades();
        const settings = (await this.getAllSettings()).filter(s => !String(s.key).startsWith('sync'));
        return { accounts, trades, settings, exportDate: new Date().toISOString(), version: '4.1' };
    }

    clearAll() {
        this.checkReady();
        const clear = (name) => new Promise((resolve, reject) => {
            const tx = this.db.transaction([name], 'readwrite');
            tx.objectStore(name).clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error || new Error('aborted'));
        });
        return Promise.all([clear('trades'), clear('accounts'), clear('settings')]);
    }

    // Replace everything in ONE transaction: if anything fails (or the app is closed
    // half-way) the browser rolls back and the previous data stays untouched.
    replaceAll(accountsArr, tradesArr, settingsArr) {
        this.checkReady();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(['trades', 'accounts', 'settings'], 'readwrite');
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(tx.error && tx.error.name === 'QuotaExceededError'
                ? new Error('⚠️ فضای ذخیره‌سازی کافی نیست؛ اطلاعات قبلی دست‌نخورده ماند.')
                : (tx.error || new Error('بازیابی انجام نشد؛ اطلاعات قبلی دست‌نخورده ماند.')));
            try {
                const put = (name, rows) => { const st = tx.objectStore(name); st.clear(); rows.forEach(r => st.put(r)); };
                put('accounts', accountsArr);
                put('trades', tradesArr);
                put('settings', settingsArr);
            } catch (e) { tx.abort(); reject(e); }
        });
    }

    async upgradeOldTrades() {
        try {
            const all = await this.getAllTrades();
            if (!all || all.length === 0) return;
            let changed = false;
            for (const t of all) {
                if (!t.uid) { t.uid = `trade_${t.id}`; changed = true; }
                if (t.baseBalanceAtEntry == null) {
                    if (t.riskPercent > 0 && t.totalRiskAmount > 0) t.baseBalanceAtEntry = t.totalRiskAmount * 100 / t.riskPercent;
                    changed = true;
                }
                if (t.entryScreenshot && !String(t.entryScreenshot).startsWith('data:image')) { t.entryScreenshot = null; t.entryScreenshotName = null; changed = true; }
                if (t.exitScreenshot && !String(t.exitScreenshot).startsWith('data:image')) { t.exitScreenshot = null; t.exitScreenshotName = null; changed = true; }
                if (t.entryScreenshot && !t.entryScreenshotName) { t.entryScreenshotName = `entry_${t.uid}.png`; changed = true; }
                if (t.exitScreenshot && !t.exitScreenshotName) { t.exitScreenshotName = `exit_${t.uid}.png`; changed = true; }
            }
            if (changed) { await this.saveTrades(all); console.log('✅ migration انجام شد'); }
        } catch (e) { console.error('migration error:', e); }
    }
}

const db = new TradingJournalDB();

let accounts = [];
let activeAccountId = 1;
let activeAccount = null;
let accountBalance = 0;
let initialAccountBalance = 0;
let trades = [];

let currentYear = null;
let currentMonth = null;
let currentTradeIdForClose = null;
let closeScreenshotData = null;

const persianMonths = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];

function switchSection(sectionId) {
    document.querySelectorAll('.section, .dashboard-section').forEach(s => s.classList.remove('active-section'));
    const target = document.getElementById(sectionId + '-section');
    if (target) target.classList.add('active-section');
    document.querySelectorAll('.toolbar-btn').forEach(b => {
        b.classList.remove('active');
        b.removeAttribute('aria-current');
    });
    const activeBtn = document.querySelector(`.toolbar-btn[data-section="${sectionId}"]`);
    if (activeBtn) {
        activeBtn.classList.add('active');
        activeBtn.setAttribute('aria-current', 'page');
    }
    const bal = document.getElementById('balanceSection');
    if (bal) {
        if (sectionId === 'trade-form') bal.classList.remove('hidden-section');
        else bal.classList.add('hidden-section');
    }
    if (sectionId === 'stats') { updateStats(); updateDetailedStats(); updateGrowthChart(); }
    if (sectionId === 'dashboard') { updateMonthlyDashboard(); updateMonthlyGrowthChart(); }
    if (sectionId === 'history') loadTrades();
    if (sectionId === 'trade-form') loadOpenTrades();
    closeAllModals();
}

function updateDetailedStats() {
    const el = id => document.getElementById(id);
    if (el('initialBalance')) el('initialBalance').textContent = formatCurrency(initialAccountBalance);
    const totalPnL = calculateTotalPnL();
    if (el('currentBalanceStats')) el('currentBalanceStats').textContent = formatCurrency(initialAccountBalance + totalPnL);
    const tpnl = el('totalPnLStats');
    if (tpnl) { tpnl.textContent = formatSigned(totalPnL); tpnl.style.color = totalPnL >= 0 ? '#10b981' : '#ef4444'; }
    const profitPct = initialAccountBalance > 0 ? (totalPnL / initialAccountBalance) * 100 : 0;
    const pp = el('profitPercentage');
    if (pp) { pp.textContent = (profitPct >= 0 ? '+' : '') + profitPct.toFixed(2) + '%'; pp.className = profitPct >= 0 ? 'stats-value percentage-box' : 'stats-value percentage-box negative'; }
    const np = el('netProfit');
    if (np) { np.textContent = formatCurrency(calculateTotalProfit()); np.className = 'stats-value positive-box'; }
    const nl = el('netLoss');
    if (nl) { nl.textContent = formatCurrency(calculateTotalLoss()); nl.className = 'stats-value negative-box'; }
    if (el('totalTradesStats')) el('totalTradesStats').textContent = trades.length;
    if (el('longTradesCount')) el('longTradesCount').textContent = trades.filter(t => t.type === 'buy').length;
    if (el('shortTradesCount')) el('shortTradesCount').textContent = trades.filter(t => t.type === 'sell').length;
}

function buildGrowthGradient(ctx, rgb) {
    const g = ctx.createLinearGradient(0, 0, 0, 300);
    g.addColorStop(0, `rgba(${rgb},0.28)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    return g;
}
function growthChartOptions(accentRgb) {
    return { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false },
            tooltip: { backgroundColor: 'rgba(15,22,38,0.96)', titleColor: '#f1f5f9', bodyColor: '#cbd5e1', borderColor: `rgba(${accentRgb},0.45)`, borderWidth: 1, padding: 12, cornerRadius: 10, titleFont: { family: 'Vazirmatn', weight: '700' }, bodyFont: { family: 'Vazirmatn' }, displayColors: false } },
        scales: {
            x: { grid: { color: 'rgba(38,51,82,0.35)', drawTicks: false }, border: { color: 'rgba(38,51,82,0.5)' }, ticks: { color: '#94a3b8', font: { family: 'Vazirmatn', size: 11 }, maxRotation: 0, autoSkipPadding: 18 }, title: { display: true, text: 'تعداد معاملات', color: '#64748b', font: { family: 'Vazirmatn', size: 11 } } },
            y: { grid: { color: 'rgba(38,51,82,0.35)', drawTicks: false }, border: { color: 'rgba(38,51,82,0.5)' }, ticks: { color: '#94a3b8', font: { family: 'Vazirmatn', size: 11 }, callback: v => '

function updateMonthlyGrowthChart() {
    const canvas = document.getElementById('monthlyGrowthChart');
    if (!canvas || typeof Chart === 'undefined') return;
    const ctx = canvas.getContext('2d');
    const closed = trades
        .filter(t => t.accountId === activeAccountId && t.status === 'closed')
        .filter(t => {
            const pd = getPersianDateParts(getTradeRecognitionDate(t));
            return pd && pd.year === currentYear && pd.month === currentMonth;
        })
        .sort((a, b) => new Date(getTradeRecognitionDate(a)) - new Date(getTradeRecognitionDate(b)));

    const monthStartBalance = initialAccountBalance + trades
        .filter(t => t.accountId === activeAccountId && t.status === 'closed')
        .filter(t => {
            const pd = getPersianDateParts(getTradeRecognitionDate(t));
            if (!pd) return false;
            return (pd.year < currentYear) || (pd.year === currentYear && pd.month < currentMonth);
        })
        .reduce((s, t) => s + calculateTradePnL(t), 0);

    let bal = monthStartBalance;
    const history = [bal];
    const labels = [0];
    closed.forEach((t, i) => { bal += calculateTradePnL(t); history.push(bal); labels.push(i + 1); });
    if (closed.length === 0) { history.push(monthStartBalance); labels.push(1); }
    if (monthlyGrowthChart) monthlyGrowthChart.destroy();
    monthlyGrowthChart = new Chart(ctx, {
        type: 'line',
        data: { labels, datasets: [{ label: 'رشد ماهانه ($)', data: history, borderColor: '#f59e0b', backgroundColor: 'rgba(245,158,11,0.1)', borderWidth: 4, pointBackgroundColor: '#fbbf24', pointBorderColor: '#1e293b', pointRadius: 5, pointHoverRadius: 8, tension: 0.1, fill: true }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { backgroundColor: '#1e293b', titleColor: '#f1f5f9', bodyColor: '#94a3b8', borderColor: '#f59e0b', borderWidth: 2 } }, scales: { x: { grid: { color: 'rgba(71,85,105,0.2)' }, ticks: { color: '#94a3b8' }, title: { display: true, text: 'تعداد معاملات', color: '#cbd5e1' } }, y: { grid: { color: 'rgba(71,85,105,0.2)' }, ticks: { color: '#94a3b8', callback: v => '$' + v }, title: { display: true, text: 'رشد سرمایه ($)', color: '#cbd5e1' } } } }
    });
}

function loadOpenTrades() {
    const list = document.getElementById('openTradesList');
    if (!list) return;
    const openTrades = trades.filter(t => t.status === 'open' && t.accountId === activeAccountId);
    if (openTrades.length === 0) {
        list.innerHTML = '<div class="no-open-trades"><i class="fas fa-check-circle"></i> هیچ معامله بازی وجود ندارد</div>';
        return;
    }
    let html = '';
    openTrades.forEach(t => {
        const typeText = t.type === 'buy' ? 'لانگ' : 'شورت';
        const icon = t.type === 'buy' ? 'fa-arrow-up' : 'fa-arrow-down';
        const color = t.type === 'buy' ? '#10b981' : '#ef4444';
        html += `<div class="open-trade-item">
            <div class="open-trade-info">
                <span class="open-trade-symbol">${escapeHTML(t.symbol)}</span>
                <div class="open-trade-detail"><i class="fas ${icon}" style="color:${color}"></i><span>${typeText}</span></div>
                <div class="open-trade-detail"><i class="fas fa-calendar"></i><span>${formatPersianDate(t.date, true)}</span></div>
                <div class="open-trade-detail"><i class="fas fa-arrow-right"></i><span>${escapeHTML(t.entryPriceStr || t.entryPrice)}</span></div>
                <div class="open-trade-detail"><i class="fas fa-shield-alt"></i><span>${escapeHTML(t.stopLossStr || t.stopLoss)}</span></div>
                <div class="open-trade-detail"><i class="fas fa-bullseye"></i><span>${escapeHTML(t.takeProfitStr || t.takeProfit)}</span></div>
            </div>
            <div class="open-trade-actions">
                <button class="btn-icon" onclick="openCloseModal(${t.id})" title="بستن"><i class="fas fa-check-circle"></i></button>
            </div>
        </div>`;
    });
    list.innerHTML = html;
}

async function initialize() {
    try {
        await db.open();
        const migDone = await db.getSetting('migV4');
        if (!migDone) { await db.upgradeOldTrades(); await db.saveSetting('migV4', '1'); }
        await loadAccountsFromDB();
        await loadTradesFromDB();
        updateBalanceDisplay();
        updateTotalRisk();
        updateStats();
        updateDetailedStats();
        setInitialMonthBasedOnLastTrade();
        updateMonthlyDashboard();
        switchSection('trade-form');
        loadOpenTrades();
        setTimeout(() => { updateGrowthChart(); updateMonthlyGrowthChart(); }, 500);
        try {
            const parsedStrategies = JSON.parse((await db.getSetting('customStrategies')) || '[]');
            customStrategies = Array.isArray(parsedStrategies) ? parsedStrategies.filter(x => typeof x === 'string' && x.trim()) : [];
        } catch (e) { customStrategies = []; }
        refreshStrategyList();
        try {
            if (navigator.storage && navigator.storage.persist) {
                await navigator.storage.persist();
            }
        } catch (e) { /* ignore */ }
        await checkStorage();
        await updateLastBackupInfo();
        if (trades.length > 0) {
            const last = parseInt(await db.getSetting('lastBackupAt')) || 0;
            const days = last ? Math.floor((Date.now() - last) / 86400000) : null;
            if (days === null || days >= 7) setTimeout(() => showNotification(days === null ? 'هنوز بکاپ نگرفته‌اید.' : `${days} روز از آخرین بکاپ گذشته است.`, 'warning'), 1500);
        }
        console.log('✅ راه‌اندازی کامل شد');
    } catch (e) {
        console.error('❌ خطای راه‌اندازی:', e);
        showNotification('خطا در راه‌اندازی دیتابیس', 'error');
    }
}

async function checkStorage() {
    if (!navigator.storage || !navigator.storage.estimate) return;
    try {
        const { usage, quota } = await navigator.storage.estimate();
        if (!quota) return;
        const ratio = usage / quota;
        if (ratio > 0.85) showNotification(`⚠️ ${(ratio*100).toFixed(0)}٪ فضا پر شده. بکاپ بگیرید.`, 'error');
        else if (ratio > 0.7) showNotification(`فضا: ${(ratio*100).toFixed(0)}٪ پر شده.`, 'warning');
    } catch (e) {}
}

function setInitialMonthBasedOnLastTrade() {
    if (trades.length > 0) {
        const sorted = [...trades].sort((a, b) => new Date(getTradeRecognitionDate(b)) - new Date(getTradeRecognitionDate(a)));
        const pd = getPersianDateParts(getTradeRecognitionDate(sorted[0]));
        if (pd) { currentYear = pd.year; currentMonth = pd.month; return; }
    }
    const now = getPersianDateParts(new Date());
    currentYear = now.year;
    currentMonth = now.month;
}

async function updateLastBackupInfo() {
    const el = document.getElementById('lastBackupInfo');
    if (!el) return;
    try {
        const last = parseInt(await db.getSetting('lastBackupAt')) || 0;
        el.textContent = last ? `آخرین پشتیبان‌گیری: ${formatPersianDate(new Date(last), true)}` : 'هنوز پشتیبانی گرفته نشده است.';
    } catch (e) { el.textContent = ''; }
}

async function loadAccountsFromDB() {
    try {
        const dbAcc = await db.getAccounts();
        if (dbAcc && dbAcc.length > 0) accounts = dbAcc;
        else { accounts = [{ id: 1, name: 'حساب اصلی', balance: 0, vipLevel: 'vip0' }]; await db.saveAccounts(accounts); }
        const savedId = await db.getSetting('activeAccountId');
        activeAccountId = savedId ? parseInt(savedId) : 1;
        activeAccount = accounts.find(a => a.id === activeAccountId) || accounts[0];
        accountBalance = activeAccount ? activeAccount.balance : 0;
        initialAccountBalance = accountBalance;
        updateAccountsList();
        syncAutoFee();
    } catch (e) {
        console.error(e);
        accounts = [{ id: 1, name: 'حساب اصلی', balance: 0 }];
        activeAccountId = 1;
        activeAccount = accounts[0];
        accountBalance = 0;
        initialAccountBalance = 0;
        updateAccountsList();
    }
}

async function loadTradesFromDB() {
    try {
        trades = await db.getTradesByAccount(activeAccountId);
        loadTrades();
        loadOpenTrades();
    } catch (e) {
        console.error(e);
        trades = [];
        loadTrades();
        loadOpenTrades();
    }
}

async function saveTradeToDB(trade) {
    try {
        await db.saveTrade(trade);
        trades = await db.getTradesByAccount(activeAccountId);
        return true;
    } catch (e) {
        if (e.message.includes('فضای')) showNotification(e.message, 'error');
        else { console.error(e); showNotification('خطا در ذخیره معامله', 'error'); }
        return false;
    }
}

async function deleteTradeFromDB(tradeId) {
    try { await db.deleteTrade(tradeId); trades = await db.getTradesByAccount(activeAccountId); return true; }
    catch (e) {
        console.error(e);
        showNotification(e && e.name === 'QuotaExceededError' ? 'فضای ذخیره‌سازی کافی نیست.' : 'خطا در حذف معامله از دیتابیس.', 'error');
        return false;
    }
}

async function saveAccountsToDB() {
    try { await db.saveAccounts(accounts); }
    catch (e) { console.error('خطا در ذخیره حساب‌ها:', e); return false; }
    try { await db.saveSetting('activeAccountId', activeAccountId.toString()); }
    catch (e) { console.warn('خطا در ذخیره حساب فعال:', e); }
    return true;
}

function openImageModal(src) {
    if (src) {
        document.getElementById('fullSizeImage').src = src;
        document.getElementById('imageModal').style.display = 'flex';
        document.body.style.overflow = 'hidden';
    }
}
function closeImageModal() {
    document.getElementById('imageModal').style.display = 'none';
    document.body.style.overflow = 'auto';
}

let activeModal = null;
function toggleModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    const btn = document.getElementById(modalId.replace('Modal', 'Btn'));
    if (activeModal && activeModal !== modal) {
        activeModal.classList.remove('active');
        const ab = document.getElementById(activeModal.id.replace('Modal', 'Btn'));
        if (ab) ab.classList.remove('active');
    }
    if (modal.classList.contains('active')) {
        modal.classList.remove('active');
        if (btn) btn.classList.remove('active');
        activeModal = null;
    } else {
        modal.classList.add('active');
        if (btn) btn.classList.add('active');
        activeModal = modal;
        if (modalId === 'balanceModal') { const i = document.getElementById('newBalanceInput'); if (i) i.value = initialAccountBalance; }
        if (modalId === 'accountModal') updateAccountsList();
    }
}
function closeAllModals() {
    document.querySelectorAll('.modal-box').forEach(m => m.classList.remove('active'));
    document.querySelectorAll('.balance-btn').forEach(b => b.classList.remove('active'));
    activeModal = null;
}

const MAX_SCREENSHOT_BYTES = 25 * 1024 * 1024;

function validateScreenshotFile(file) {
    if (!file) return 'فایلی انتخاب نشده است.';
    if (file.type && !file.type.startsWith('image/')) return 'فقط فایل تصویری مجاز است.';
    if (file.size > MAX_SCREENSHOT_BYTES) return 'حجم تصویر بیش از ۲۵ مگابایت است.';
    return '';
}

function previewEntryScreenshot(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const error = validateScreenshotFile(file);
    if (error) { input.value = ''; showNotification(error, 'error'); return; }
    const token = ++entryImageToken;
    entryPendingToken = token;
    const reader = new FileReader();
    reader.onload = async e => {
        try {
            const data = await compressImage(e.target.result);
            if (token !== entryImageToken) return;
            const preview = document.getElementById('entryScreenshotPreview');
            const container = document.getElementById('entryScreenshotPreviewContainer');
            if (preview) preview.src = data;
            if (container) container.classList.add('active');
            entryScreenshotRemoved = false;
        } catch (err) {
            if (token === entryImageToken) showNotification('فایل انتخاب‌شده تصویر معتبر نیست.', 'error');
        } finally {
            if (entryPendingToken === token) entryPendingToken = null;
        }
    };
    reader.onerror = () => {
        if (entryPendingToken === token) entryPendingToken = null;
        if (token === entryImageToken) { input.value = ''; showNotification('خواندن فایل تصویر ممکن نشد.', 'error'); }
    };
    reader.readAsDataURL(file);
}

function previewCloseScreenshot(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const error = validateScreenshotFile(file);
    if (error) { input.value = ''; showNotification(error, 'error'); return; }
    const token = ++exitImageToken;
    exitPendingToken = token;
    const reader = new FileReader();
    reader.onload = async e => {
        try {
            const data = await compressImage(e.target.result);
            if (token !== exitImageToken) return;
            closeScreenshotData = data;
            exitScreenshotRemoved = false;
            const preview = document.getElementById('closeScreenshotPreview');
            if (preview) { preview.src = data; preview.classList.add('active'); }
            const remove = document.getElementById('closeScreenshotRemove');
            if (remove) remove.style.display = 'inline';
        } catch (err) {
            if (token === exitImageToken) showNotification('فایل انتخاب‌شده تصویر معتبر نیست.', 'error');
        } finally {
            if (exitPendingToken === token) exitPendingToken = null;
        }
    };
    reader.onerror = () => {
        if (exitPendingToken === token) exitPendingToken = null;
        if (token === exitImageToken) { input.value = ''; showNotification('خواندن فایل تصویر ممکن نشد.', 'error'); }
    };
    reader.readAsDataURL(file);
}

function removeEntryScreenshot() {
    entryImageToken++;
    entryPendingToken = null;
    if (editingTradeId !== null) entryScreenshotRemoved = true;
    const f = document.getElementById('entryScreenshotFile'); if (f) f.value = '';
    const p = document.getElementById('entryScreenshotPreview'); if (p) p.removeAttribute('src');
    const c = document.getElementById('entryScreenshotPreviewContainer'); if (c) c.classList.remove('active');
}

function removeCloseScreenshot() {
    exitImageToken++;
    exitPendingToken = null;
    const t = currentTradeIdForClose !== null ? trades.find(x => x.id === currentTradeIdForClose) : null;
    if (t && t.status === 'closed' && t.exitScreenshot) exitScreenshotRemoved = true;
    const f = document.getElementById('closeScreenshotFile'); if (f) f.value = '';
    const p = document.getElementById('closeScreenshotPreview'); if (p) { p.classList.remove('active'); p.removeAttribute('src'); }
    const r = document.getElementById('closeScreenshotRemove'); if (r) r.style.display = 'none';
    closeScreenshotData = null;
}

function setBalancePreset(amount) { document.getElementById('newBalanceInput').value = amount; }

function updateBalanceDisplay() {
    const eq = getEquity();
    const el = id => document.getElementById(id);
    if (el('currentBalance')) el('currentBalance').textContent = '$' + formatNumber(Math.round(eq * 100) / 100);
    if (el('currentBalanceDisplay')) el('currentBalanceDisplay').textContent = '$' + formatNumber(accountBalance);
    if (el('currentAccountName')) el('currentAccountName').textContent = activeAccount ? activeAccount.name : 'حساب اصلی';
    if (el('baseBalanceDisplay')) el('baseBalanceDisplay').textContent = 'سرمایه پایه: ' + formatCurrency(accountBalance);
    if (el('activeAccountIndicator')) el('activeAccountIndicator').textContent = `${accounts.findIndex(a => a.id === activeAccountId) + 1}/${accounts.length}`;
    const pnl = calculateTotalPnL();
    const tpnl = el('totalPnL');
    if (tpnl) { tpnl.textContent = formatSigned(pnl); tpnl.style.color = pnl >= 0 ? '#10b981' : '#ef4444'; }
}

function getEquity() { return (initialAccountBalance || 0) + calculateTotalPnL(); }

function formatCurrency(num) {
    return '$' + parseFloat(num || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function formatSigned(num) {
    const v = Math.round((Number(num) || 0) * 100) / 100;
    return (v > 0 ? '+' : (v < 0 ? '−' : '')) + formatCurrency(Math.abs(v));
}
function formatNumber(num) {
    const n = parseFloat(num);
    if (isNaN(n)) return '0';
    if (n % 1 !== 0) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 8 });
    return n.toLocaleString('en-US');
}

function updateTotalRisk() {
    const totalRisk = trades.filter(t => t.status === 'open').reduce((s, t) => s + (t.totalRiskAmount || 0), 0);
    const eq = getEquity();
    const pct = eq > 0 ? (totalRisk / eq) * 100 : 0;
    const el = document.getElementById('totalRiskPercent');
    if (el) el.textContent = pct.toFixed(2) + '%';
}

function setRiskPercent(percent) {
    document.getElementById('riskPercent').value = percent;
    calculateRisk();
}

async function updateBalance() {
    const input = document.getElementById('newBalanceInput');
    const nb = parseStrictNumber(input.value);
    if (!Number.isFinite(nb) || nb <= 0) { showNotification('لطفاً یک مبلغ معتبر برای سرمایه پایه وارد کنید.', 'error'); return; }
    const rounded = Math.round(nb * 100) / 100;
    const idx = accounts.findIndex(a => a.id === activeAccountId);
    if (idx === -1) { showNotification('حساب فعال یافت نشد.', 'error'); return; }
    accounts[idx].balance = rounded;
    activeAccount = accounts[idx];
    accountBalance = rounded;
    initialAccountBalance = rounded;
    const saved = await saveAccountsToDB();
    if (!saved) { showNotification('خطا در ذخیره سرمایه پایه.', 'error'); return; }
    updateBalanceDisplay();
    updateTotalRisk();
    updateStats();
    updateDetailedStats();
    updateGrowthChart();
    updateMonthlyGrowthChart();
    calculateRisk();
    closeAllModals();
    showNotification('سرمایه پایه به‌روزرسانی شد.', 'success');
}

function setTradeType(type) {
    document.getElementById('type').value = type;
    document.querySelectorAll('.type-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.type === type)));
    calculateRisk();
}

function resetForm() {
    editingTradeId = null;
    editBaseBalance = null;
    entryScreenshotRemoved = false;
    exitScreenshotRemoved = false;
    document.getElementById('tradeForm').reset();
    setTradeType('');
    const fd = document.getElementById('feeDetails'); if (fd) fd.style.display = 'none';
    removeEntryScreenshot();
    const now = new Date();
    const off = now.getTimezoneOffset() * 60000;
    document.getElementById('date').value = new Date(now - off).toISOString().slice(0, 16);
    syncAutoFee();
}

function getAccountVip(account) { return normalizeVip(account && account.vipLevel); }

function syncAutoFee() {
    const input = document.getElementById('feePercent');
    const text = document.getElementById('feeAutoText');
    if (!input) return;
    if (editingTradeId !== null) { if (text) text.textContent = 'کارمزد ثبت‌شده حفظ می‌شود'; return; }
    const vip = getAccountVip(activeAccount);
    input.value = String(getTotalFeePercent(vip));
    if (text) {
        const e = (getFeeRate(vip, DEFAULT_ENTRY_ORDER) * 100).toFixed(3);
        const x = (getFeeRate(vip, DEFAULT_EXIT_ORDER) * 100).toFixed(3);
        text.textContent = `${vipLabel(vip)} · ورود ${e}٪ + خروج ${x}٪`;
    }
}

async function setAccountVip(accountId, vipLevel) {
    const acc = accounts.find(a => a.id === accountId);
    if (!acc) return;
    acc.vipLevel = normalizeVip(vipLevel);
    if (activeAccount && activeAccount.id === acc.id) activeAccount = acc;
    const saved = await saveAccountsToDB();
    if (!saved) { showNotification('خطا در ذخیره سطح VIP.', 'error'); return; }
    await recalculateOpenTradesForAccount(acc.id, acc.vipLevel);
    updateAccountsList();
    if (acc.id === activeAccountId) {
        trades = await db.getTradesByAccount(activeAccountId);
        loadTrades();
        loadOpenTrades();
        updateBalanceDisplay();
        updateStats();
        updateDetailedStats();
        updateTotalRisk();
        updateGrowthChart();
        updateMonthlyGrowthChart();
        updateMonthlyDashboard();
    }
    syncAutoFee();
    calculateRisk();
    showNotification(`سطح ${vipLabel(acc.vipLevel)} برای «${acc.name}» ثبت شد.`, 'success');
}

function computeRiskMetrics({ type, entryPrice, stopLoss, takeProfit, riskPercent, feePct, baseBalance }) {
    if (type !== 'buy' && type !== 'sell') return null;
    const nums = [entryPrice, stopLoss, takeProfit, riskPercent, feePct, baseBalance];
    if (!nums.every(v => typeof v === 'number' && Number.isFinite(v))) return null;
    if (entryPrice <= 0 || stopLoss <= 0 || takeProfit <= 0 || riskPercent <= 0 || riskPercent > 100) return null;
    if (feePct < 0 || baseBalance <= 0) return null;

    const totalRisk = (baseBalance * riskPercent) / 100;
    let slPts, tpPts;
    if (type === 'buy') { slPts = Math.abs(entryPrice - stopLoss); tpPts = Math.abs(takeProfit - entryPrice); }
    else { slPts = Math.abs(stopLoss - entryPrice); tpPts = Math.abs(entryPrice - takeProfit); }
    if (!(slPts > 0) || !(tpPts > 0)) return null;

    const feePerUnit = (entryPrice * feePct) / 100;
    const denom = slPts + feePerUnit;
    const posSize = denom > 0 ? totalRisk / denom : 0;
    const posValue = posSize * entryPrice;
    const totalFee = (posValue * feePct) / 100;
    const feeEntry = totalFee / 2;
    const feeExit = totalFee / 2;
    const potentialProfit = posSize * tpPts;
    const netProfit = potentialProfit - totalFee;
    const grossLoss = posSize * slPts;
    const rr = (tpPts / slPts).toFixed(2);
    return {
        totalRisk, positionSize: posSize, positionValue: posValue,
        potentialProfit, netProfit, riskRewardRatio: rr,
        feeEntry, feeExit, totalFee, grossLoss,
        netRiskRewardRatio: totalRisk > 0 ? netProfit / totalRisk : 0
    };
}

function resetRiskSummaryDisplay() {
    const setTxt = (id, val) => { const e = document.getElementById(id); if (e) e.textContent = val; };
    const fd = document.getElementById('feeDetails'); if (fd) fd.style.display = 'none';
    setTxt('riskAmount', '$0'); setTxt('potentialProfit', '$0'); setTxt('riskRewardRatio', '1:0');
}

function calculateRisk() {
    syncAutoFee();
    const v = id => (document.getElementById(id) || {}).value || '';
    const entryPrice = parseStrictNumber(String(v('entryPrice')).trim());
    const stopLoss = parseStrictNumber(String(v('stopLoss')).trim());
    const takeProfit = parseStrictNumber(String(v('takeProfit')).trim());
    const riskPercent = parseStrictNumber(String(v('riskPercent')).trim());
    const rawFeePct = parseStrictNumber(String(v('feePercent')).trim());
    // The fee field is readonly/auto-generated; an empty legacy value is treated as zero.
    const feePct = Number.isFinite(rawFeePct) && rawFeePct >= 0 ? rawFeePct : 0;
    const type = v('type');
    const base = (editingTradeId !== null && editBaseBalance != null && editBaseBalance > 0) ? editBaseBalance : getEquity();
    const r = computeRiskMetrics({ type, entryPrice, stopLoss, takeProfit, riskPercent, feePct, baseBalance: base });
    if (!r) { resetRiskSummaryDisplay(); return null; }

    const setTxt = (id, val) => { const e = document.getElementById(id); if (e) e.textContent = val; };
    setTxt('riskAmount', formatCurrency(r.totalRisk));
    setTxt('potentialProfit', formatCurrency(r.potentialProfit));
    setTxt('riskRewardRatio', '1:' + r.riskRewardRatio + ' (خالص 1:' + r.netRiskRewardRatio.toFixed(2) + ')');
    setTxt('feeEntryAmount', formatCurrency(r.feeEntry));
    setTxt('feeExitAmount', formatCurrency(r.feeExit));
    setTxt('totalFeeAmount', formatCurrency(r.totalFee));
    setTxt('grossLossAmount', formatCurrency(r.grossLoss));
    setTxt('totalLossAmount', formatCurrency(r.totalRisk));
    setTxt('netProfitAmount', formatCurrency(r.netProfit));
    const fd = document.getElementById('feeDetails'); if (fd) fd.style.display = 'block';
    return r;
}

// Fees of an existing position: its size is fixed on the exchange, only the fee rate varies.
function feesForSize(t, feePct) {
    const totalFee = (t.positionValue || 0) * feePct / 100;
    return { totalFeePercent: feePct, totalFee, feeEntry: totalFee / 2, feeExit: totalFee / 2,
        netProfit: (t.potentialProfit || 0) - totalFee };
}

// When an account's VIP level changes, re-estimate fees of its still-open trades as well.
async function recalculateOpenTradesForAccount(accountId, vipLevel) {
    try {
        const all = await db.getTradesByAccount(accountId);
        const feePct = getTotalFeePercent(normalizeVip(vipLevel), DEFAULT_ENTRY_ORDER, DEFAULT_EXIT_ORDER);
        const updated = [];
        for (const t of all) {
            if (t.status !== 'open') continue;
            Object.assign(t, feesForSize(t, feePct));
            t.totalRiskAmount = t.positionSize * Math.abs(t.entryPrice - t.stopLoss) + t.totalFee;
            updated.push(t);
        }
        if (updated.length) await db.saveTrades(updated);
    } catch (e) { console.error('خطا در به‌روزرسانی کارمزد معاملات باز:', e); }
}

document.getElementById('tradeForm').addEventListener('submit', async function(e) {
    e.preventDefault();
    if (entryPendingToken !== null) {
        showNotification('تصویر ورود در حال پردازش است؛ لطفاً چند لحظه صبر کنید.', 'warning');
        return;
    }
    syncAutoFee();

    const v = id => document.getElementById(id).value.trim();
    const symbol = document.getElementById('symbol').value.trim().toUpperCase();
    const dateStr = v('date');
    const entryPriceStr = v('entryPrice');
    const stopLossStr = v('stopLoss');
    const takeProfitStr = v('takeProfit');
    const riskPercentStr = v('riskPercent');
    const feePercentStr = v('feePercent');

    const entryPrice = parseStrictNumber(entryPriceStr);
    const stopLoss = parseStrictNumber(stopLossStr);
    const takeProfit = parseStrictNumber(takeProfitStr);
    const riskPercent = parseStrictNumber(riskPercentStr);
    const rawFeePct = parseStrictNumber(feePercentStr);
    const feePct = Number.isFinite(rawFeePct) && rawFeePct >= 0 ? rawFeePct : (editingTradeId !== null ? 0 : NaN);

    if (!symbol) { showNotification('نماد ارز دیجیتال را وارد کنید.', 'error'); return; }
    if (!dateStr || isNaN(new Date(dateStr))) { showNotification('تاریخ و ساعت معامله را وارد کنید.', 'error'); return; }
    if (![entryPrice, stopLoss, takeProfit, riskPercent, feePct].every(Number.isFinite) || entryPrice <= 0 || stopLoss <= 0 || takeProfit <= 0 || riskPercent <= 0) {
        showNotification('قیمت‌ها و درصد ریسک باید عدد معتبر و بزرگ‌تر از صفر باشند.', 'error'); return;
    }
    if (riskPercent > 100) { showNotification('درصد ریسک نمی‌تواند بیشتر از ۱۰۰ باشد.', 'error'); return; }
    const type = document.getElementById('type').value;
    if (!type) { showNotification('نوع معامله را انتخاب کنید.', 'error'); return; }
    if (type === 'buy' && stopLoss >= entryPrice) { showNotification('حد ضرر باید کمتر از ورود باشد.', 'error'); return; }
    if (type === 'sell' && stopLoss <= entryPrice) { showNotification('حد ضرر باید بیشتر از ورود باشد.', 'error'); return; }
    if (type === 'buy' && takeProfit <= entryPrice) { showNotification('حد سود باید بیشتر از ورود باشد.', 'error'); return; }
    if (type === 'sell' && takeProfit >= entryPrice) { showNotification('حد سود باید کمتر از ورود باشد.', 'error'); return; }

    const riskData = calculateRisk();
    if (!riskData) { showNotification('خطا در محاسبات ریسک؛ ورودی‌ها و سرمایه پایه را بررسی کنید.', 'error'); return; }

    const tradeUID = generateUID();
    const preview = document.getElementById('entryScreenshotPreview');
    let entryScreenshot = null, entryScreenshotName = null;
    if (preview.getAttribute('src') && preview.src.startsWith('data:image')) {
        entryScreenshot = preview.src;
        entryScreenshotName = `entry_${tradeUID}.png`;
    }

    const baseBalanceAtEntry = (editingTradeId !== null && editBaseBalance != null && editBaseBalance > 0) ? editBaseBalance : getEquity();

    const trade = {
        id: generateTradeId(),
        uid: tradeUID,
        symbol,
        date: dateStr,
        type,
        entryPrice, entryPriceStr,
        stopLoss, stopLossStr,
        takeProfit, takeProfitStr,
        riskPercent,
        totalFeePercent: feePct,
        feeEntry: riskData.feeEntry,
        feeExit: riskData.feeExit,
        totalFee: riskData.totalFee,
        baseBalanceAtEntry,
        status: 'open',
        closedPrice: null,
        closedDate: null,
        entryScreenshot, entryScreenshotName,
        exitScreenshot: null, exitScreenshotName: null,
        totalRiskAmount: riskData.totalRisk,
        positionSize: riskData.positionSize,
        positionValue: riskData.positionValue,
        potentialProfit: riskData.potentialProfit,
        netProfit: riskData.netProfit,
        riskRewardRatio: riskData.riskRewardRatio,
        strategy: document.getElementById('strategy').value.trim(),
        notes: document.getElementById('notes').value.trim(),
        accountId: activeAccountId
    };

    const isEditing = editingTradeId !== null;
    let exitFollowed = false;
    if (isEditing) {
        const orig = await db.getTradeById(editingTradeId);
        if (!orig) { showNotification('معامله اصلی یافت نشد.', 'error'); return; }
        if (orig) {
            trade.id = orig.id;
            trade.uid = orig.uid;
            trade.status = orig.status;
            trade.closedPrice = orig.closedPrice;
            if (orig.status === 'closed') {
                const cp = Number(orig.closedPrice);
                const same = (x, y) => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(y));
                if (same(cp, orig.takeProfit) && !same(trade.takeProfit, orig.takeProfit)) { trade.closedPrice = trade.takeProfit; exitFollowed = true; }
                else if (same(cp, orig.stopLoss) && !same(trade.stopLoss, orig.stopLoss)) { trade.closedPrice = trade.stopLoss; exitFollowed = true; }
            }
            const unchanged = ['type', 'entryPrice', 'stopLoss', 'riskPercent'].every(k => trade[k] === orig[k]);
            if (unchanged && orig.positionSize > 0) {
                for (const k of ['positionSize', 'positionValue', 'totalRiskAmount', 'totalFeePercent', 'totalFee', 'feeEntry', 'feeExit']) trade[k] = orig[k];
                trade.potentialProfit = orig.positionSize * Math.abs(trade.takeProfit - trade.entryPrice);
                trade.netProfit = trade.potentialProfit - (orig.totalFee || 0);
            }
            if (orig.actualFee != null) {
                trade.actualFee = orig.actualFee;
                trade.totalFee = orig.actualFee;
                trade.feeEntry = orig.actualFee / 2;
                trade.feeExit = orig.actualFee / 2;
                trade.netProfit = (riskData.potentialProfit || 0) - orig.actualFee;
            }
            trade.closedDate = orig.closedDate;
            trade.exitScreenshot = orig.exitScreenshot;
            trade.exitScreenshotName = orig.exitScreenshotName;
            trade.accountId = orig.accountId;
            if (orig.baseBalanceAtEntry != null) trade.baseBalanceAtEntry = orig.baseBalanceAtEntry;
            if (orig.status === 'closed') {
                const closedAt = new Date(orig.closedDate || orig.date);
                if (!isNaN(closedAt) && new Date(dateStr) > closedAt) {
                    showNotification('تاریخ ورود نمی‌تواند بعد از تاریخ بسته شدن معامله باشد.', 'error'); return;
                }
            }
            if (!trade.entryScreenshot) {
                if (entryScreenshotRemoved) { trade.entryScreenshot = null; trade.entryScreenshotName = null; }
                else { trade.entryScreenshot = orig.entryScreenshot; trade.entryScreenshotName = orig.entryScreenshotName; }
            }
            else { trade.entryScreenshotName = `entry_${orig.uid}.png`; }
        }
    }

    const saved = await saveTradeToDB(trade);
    if (!saved) return;
    editingTradeId = null;
    editBaseBalance = null;
    entryScreenshotRemoved = false;
    entryImageToken++;
    entryPendingToken = null;

    loadTrades();
    updateStats();
    updateDetailedStats();
    updateTotalRisk();
    loadOpenTrades();
    updateGrowthChart();
    updateMonthlyGrowthChart();
    setInitialMonthBasedOnLastTrade();
    updateMonthlyDashboard();

    this.reset();
    const now = new Date();
    const off = now.getTimezoneOffset() * 60000;
    document.getElementById('date').value = new Date(now - off).toISOString().slice(0, 16);
    setTradeType('');
    document.getElementById('feeDetails').style.display = 'none';
    syncAutoFee();
    removeEntryScreenshot();

    showNotification(isEditing ? (exitFollowed ? 'ذخیره شد؛ قیمت خروج با حد جدید به‌روز شد.' : 'ویرایش ذخیره شد.') : 'معامله ثبت شد!', 'success');
    checkStorage();
});

function loadTrades() {
    const tbody = document.getElementById('tradesTableBody');
    const noMsg = document.getElementById('noTradesMessage');
    if (!tbody) return;
    const all = trades.filter(t => t.accountId === activeAccountId);
    const filtered = applyHistoryFilters(all);
    const countEl = document.getElementById('histCount');
    if (countEl) countEl.textContent = filtered.length === all.length ? `${all.length} معامله` : `${filtered.length} از ${all.length} معامله`;

    if (filtered.length === 0) {
        tbody.innerHTML = '';
        if (noMsg) noMsg.style.display = 'block';
        return;
    }
    if (noMsg) noMsg.style.display = 'none';

    const sorted = [...filtered].sort((a, b) => new Date(b.date) - new Date(a.date));
    let html = '';
    sorted.forEach(t => {
        const pnl = calculateTradePnL(t);
        const pnlCls = pnl > 0 ? 'profit' : (pnl < 0 ? 'loss' : 'neutral');
        const pnlTxt = t.status === 'closed' ? (pnl >= 0 ? '+' : '−') + formatCurrency(Math.abs(pnl)) : 'باز';
        const typeText = t.type === 'buy' ? 'لانگ' : 'شورت';
        const statusText = t.status === 'open' ? 'باز' : 'بسته';
        const statusCls = t.status === 'open' ? 'chip chip-open' : 'chip chip-closed';
        const rowCls = t.status === 'open' ? 'row-open' : (pnl > 0 ? 'row-win' : (pnl < 0 ? 'row-loss' : 'row-flat'));
        const typeChip = `<span class="chip ${t.type === 'buy' ? 'chip-long' : 'chip-short'}">${typeText}</span>`;
        const feeTxt = t.totalFeePercent > 0 ? `${t.totalFeePercent}%` : '-';
        const dateText = formatPersianDate(t.date, true);
        const cam = t.entryScreenshot ? '<i class="fas fa-camera" style="color:#3b82f6;margin-right:5px;" title="اسکرین‌شات"></i>' : '';

        html += `<tr class="${rowCls}">
            <td data-label="ارز"><div class="crypto-badge"><i class="fas fa-coins"></i>${escapeHTML(t.symbol)} ${cam}</div></td>
            <td data-label="تاریخ">${dateText}</td>
            <td data-label="نوع">${typeChip}</td>
            <td class="price-display" data-label="ورود">${escapeHTML(t.entryPriceStr || t.entryPrice)}</td>
            <td class="price-display" data-label="حد ضرر">${escapeHTML(t.stopLossStr || t.stopLoss)}</td>
            <td class="price-display" data-label="حد سود">${escapeHTML(t.takeProfitStr || t.takeProfit)}</td>
            <td data-label="ریسک">${(t.riskPercent || 0).toFixed(2)}%</td>
            <td data-label="کارمزد">${feeTxt}</td>
            <td data-label="وضعیت"><span class="${statusCls}">${statusText}</span></td>
            <td data-label="سود/ضرر"><span class="${pnlCls}">${pnlTxt}</span></td>
            <td class="actions">
                <button type="button" class="btn-icon" onclick="showTradeDetails(${t.id})" style="background-color:rgba(14,165,233,0.1);color:#0ea5e9;border:1px solid rgba(14,165,233,0.3);" title="جزئیات" aria-label="جزئیات معامله ${escapeHTML(t.symbol)}"><i class="fas fa-eye" aria-hidden="true"></i></button>
                <button type="button" class="btn-icon" onclick="editTrade(${t.id})" style="background-color:rgba(245,158,11,0.1);color:#f59e0b;border:1px solid rgba(245,158,11,0.3);" title="ویرایش" aria-label="ویرایش معامله ${escapeHTML(t.symbol)}"><i class="fas fa-edit" aria-hidden="true"></i></button>
                ${t.status === 'closed' ? `<button type="button" class="btn-icon" onclick="openCloseModal(${t.id})" style="background-color:rgba(16,185,129,0.1);color:#10b981;border:1px solid rgba(16,185,129,0.3);" title="ویرایش خروج" aria-label="ویرایش خروج معامله ${escapeHTML(t.symbol)}"><i class="fas fa-flag-checkered" aria-hidden="true"></i></button>` : ''}
                <button type="button" class="btn-icon" onclick="deleteTrade(${t.id})" style="background-color:rgba(239,68,68,0.1);color:#ef4444;border:1px solid rgba(239,68,68,0.3);" title="حذف" aria-label="حذف معامله ${escapeHTML(t.symbol)}"><i class="fas fa-trash" aria-hidden="true"></i></button>
            </td>
        </tr>`;
    });
    tbody.innerHTML = html;
}

async function showTradeDetails(tradeId) {
    const t = trades.find(x => x.id === tradeId);
    if (!t) return;
    const modal = document.getElementById('detailsModal');
    const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };

    setTxt('detail-symbol', t.symbol);
    setTxt('detail-type', t.type === 'buy' ? 'لانگ' : 'شورت');
    setTxt('detail-date', formatPersianDate(t.date, true));
    const st = document.getElementById('detail-status');
    if (st) { st.textContent = t.status === 'open' ? 'باز' : 'بسته'; st.className = 'detail-value ' + (t.status === 'open' ? 'profit' : 'neutral'); }
    setTxt('detail-entry', t.entryPriceStr || t.entryPrice);
    setTxt('detail-sl', t.stopLossStr || t.stopLoss);
    setTxt('detail-tp', t.takeProfitStr || t.takeProfit);
    setTxt('detail-risk-percent', (t.riskPercent || 0).toFixed(2) + '%');
    setTxt('detail-risk-amount', formatCurrency(t.totalRiskAmount || 0));
    setTxt('detail-position-size', formatNumber(t.positionSize || 0));
    setTxt('detail-rr', '1:' + (t.riskRewardRatio || 0) + (t.netProfit != null && t.totalRiskAmount > 0 ? ' (خالص 1:' + (t.netProfit / t.totalRiskAmount).toFixed(2) + ')' : ''));
    setTxt('detail-fee-entry', formatCurrency(t.feeEntry || 0));
    setTxt('detail-fee-exit', formatCurrency(t.feeExit || 0));
    setTxt('detail-total-fee', formatCurrency(t.totalFee || 0));

    const eImg = document.getElementById('detail-screenshot-entry');
    const ePh = document.getElementById('detail-screenshot-entry-placeholder');
    const xImg = document.getElementById('detail-screenshot-exit');
    const xPh = document.getElementById('detail-screenshot-exit-placeholder');

    if (t.entryScreenshot) { eImg.src = t.entryScreenshot; eImg.style.display = 'inline'; ePh.style.display = 'none'; }
    else { eImg.style.display = 'none'; ePh.style.display = 'block'; }
    if (t.exitScreenshot) { xImg.src = t.exitScreenshot; xImg.style.display = 'inline'; xPh.style.display = 'none'; }
    else { xImg.style.display = 'none'; xPh.style.display = 'block'; }

    const jr = document.getElementById('detail-journal-section');
    const items = [['استراتژی', t.strategy], ['یادداشت', t.notes]].filter(i => i[1]);
    jr.style.display = items.length ? 'block' : 'none';
    jr.innerHTML = items.length ? '<div class="detail-section-title"><i class="fas fa-book"></i> ژورنال</div><div class="details-grid">' + items.map(([l, v]) => `<div class="detail-item"><span class="detail-label">${l}</span><div class="detail-value">${escapeHTML(v)}</div></div>`).join('') + '</div>' : '';

    if (t.status === 'closed') {
        document.getElementById('detail-closed-price-container').style.display = 'block';
        document.getElementById('detail-result-section').style.display = 'block';
        setTxt('detail-closed-price', t.closedPrice || '0');
        const pnl = calculateTradePnL(t);
        const pe = document.getElementById('detail-net-pnl');
        pe.textContent = (pnl >= 0 ? '+' : '−') + formatCurrency(Math.abs(pnl));
        pe.style.color = pnl >= 0 ? '#10b981' : '#ef4444';
        const diff = t.type === 'buy' ? t.closedPrice - t.entryPrice : t.entryPrice - t.closedPrice;
        const gross = t.positionSize * diff;
        const gp = document.getElementById('detail-gross-pnl');
        gp.textContent = formatSigned(gross);
        gp.style.color = gross >= 0 ? '#10b981' : '#ef4444';
        setTxt('detail-fee-deducted', formatCurrency(t.totalFee || 0));
        if (t.closedDate) setTxt('detail-closed-date', formatPersianDate(t.closedDate, true));
    } else {
        document.getElementById('detail-closed-price-container').style.display = 'none';
        document.getElementById('detail-result-section').style.display = 'none';
    }

    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
}

function closeDetailsModal() {
    document.getElementById('detailsModal').style.display = 'none';
    document.body.style.overflow = 'auto';
}

function openCloseModal(tradeId) {
    currentTradeIdForClose = tradeId;
    const t = trades.find(x => x.id === tradeId);
    document.getElementById('closePriceInput').value = t && t.status === 'closed' ? t.closedPrice : '';
    document.getElementById('closeFeeInput').value = t && t.actualFee != null ? t.actualFee : '';
    const dateInput = document.getElementById('closeDateInput');
    if (dateInput) dateInput.value = (t && t.status === 'closed' && t.closedDate) ? toLocalDateTimeValue(t.closedDate) : toLocalDateTimeValue(new Date());
    exitImageToken++;
    exitPendingToken = null;
    closeScreenshotData = null;
    exitScreenshotRemoved = false;
    const fileInput = document.getElementById('closeScreenshotFile'); if (fileInput) fileInput.value = '';
    const preview = document.getElementById('closeScreenshotPreview');
    const remove = document.getElementById('closeScreenshotRemove');
    if (t && t.exitScreenshot) {
        preview.src = t.exitScreenshot;
        preview.classList.add('active');
        remove.style.display = 'inline';
    } else {
        preview.classList.remove('active');
        preview.removeAttribute('src');
        remove.style.display = 'none';
    }
    document.getElementById('closeTradeModal').style.display = 'flex';
    document.body.style.overflow = 'hidden';
}

function closeCloseModal() {
    document.getElementById('closeTradeModal').style.display = 'none';
    document.body.style.overflow = 'auto';
    currentTradeIdForClose = null;
    closeScreenshotData = null;
    exitScreenshotRemoved = false;
    exitImageToken++;
    exitPendingToken = null;
}

async function confirmCloseTrade() {
    if (exitPendingToken !== null) { showNotification('تصویر خروج در حال پردازش است؛ لطفاً چند لحظه صبر کنید.', 'warning'); return; }
    const cpStr = document.getElementById('closePriceInput').value.trim();
    const cp = parseStrictNumber(cpStr);
    if (!Number.isFinite(cp) || cp <= 0) { showNotification('قیمت بسته شدن معتبر وارد کنید.', 'error'); return; }
    if (!currentTradeIdForClose) return;
    const idx = trades.findIndex(t => t.id === currentTradeIdForClose);
    if (idx === -1) return;
    const t = trades[idx];
    const wasOpen = t.status === 'open';

    const dateValue = (document.getElementById('closeDateInput') || {}).value || '';
    let closedDate;
    if (dateValue) {
        const d = new Date(dateValue);
        if (isNaN(d)) { showNotification('تاریخ بسته شدن معتبر نیست.', 'error'); return; }
        closedDate = d.toISOString();
    } else {
        closedDate = (!wasOpen && t.closedDate) ? t.closedDate : new Date().toISOString();
    }
    if (new Date(t.date) > new Date(closedDate)) {
        showNotification('تاریخ بسته شدن نمی‌تواند قبل از تاریخ ورود باشد.', 'error');
        return;
    }

    const feeStr = document.getElementById('closeFeeInput').value.trim();
    let actualFee = null;
    if (feeStr !== '') {
        const f = parseStrictNumber(feeStr);
        if (!Number.isFinite(f) || f < 0) { showNotification('کارمزد واردشده معتبر نیست؛ یک عدد مثبت یا صفر وارد کنید.', 'error'); return; }
        actualFee = f;
    }

    // Work on a copy so a failed save never leaves the in-memory list in a half-updated state.
    const updated = { ...t, status: 'closed', closedPrice: cp, closedDate };
    if (actualFee !== null) {
        updated.totalFee = actualFee;
        updated.feeEntry = actualFee / 2;
        updated.feeExit = actualFee / 2;
        updated.actualFee = actualFee;
        updated.netProfit = (Number(updated.potentialProfit) || 0) - actualFee;
    } else if (updated.actualFee != null) {
        delete updated.actualFee;
        Object.assign(updated, feesForSize(updated, updated.totalFeePercent || 0));
    }
    if (closeScreenshotData) {
        updated.exitScreenshot = closeScreenshotData;
        updated.exitScreenshotName = `exit_${t.uid}.png`;
    } else if (exitScreenshotRemoved) {
        updated.exitScreenshot = null;
        updated.exitScreenshotName = null;
    }

    const ok = await saveTradeToDB(updated);
    if (!ok) { showNotification('خطا در ذخیره‌ی بستن معامله.', 'error'); return; }
    loadTrades();
    updateStats();
    updateDetailedStats();
    updateTotalRisk();
    setInitialMonthBasedOnLastTrade();
    updateMonthlyDashboard();
    loadOpenTrades();
    updateGrowthChart();
    updateMonthlyGrowthChart();
    closeCloseModal();

    const diff = updated.type === 'buy' ? cp - updated.entryPrice : updated.entryPrice - cp;
    const pnl = diff * updated.positionSize - (updated.totalFee || 0);
    showNotification(`بسته شد. ${pnl >= 0 ? 'سود' : 'ضرر'}: ${formatCurrency(Math.abs(pnl))}`, pnl >= 0 ? 'success' : 'warning');
    checkStorage();
}

function calculateTradePnL(t) {
    if (t.status !== 'closed' || !t.closedPrice) return 0;
    const diff = t.type === 'buy' ? t.closedPrice - t.entryPrice : t.entryPrice - t.closedPrice;
    return t.positionSize * diff - (t.totalFee || 0);
}
function calculateTotalPnL() { return trades.reduce((s, t) => s + calculateTradePnL(t), 0); }
function calculateTotalProfit() { return trades.reduce((s, t) => { const p = calculateTradePnL(t); return s + (p > 0 ? p : 0); }, 0); }
function calculateTotalLoss() { return trades.reduce((s, t) => { const p = calculateTradePnL(t); return s + (p < 0 ? Math.abs(p) : 0); }, 0); }
function calculateTotalFees() { return trades.filter(t => t.status === 'closed').reduce((s, t) => s + (t.totalFee || 0), 0); }

function updateStats() {
    updateBalanceDisplay();
    renderAdvancedStats();
    refreshStrategyList();
    if (trades.length === 0) { resetStats(); return; }
    const closed = trades.filter(t => t.status === 'closed');
    const open = trades.filter(t => t.status === 'open');
    let profitable = 0, maxP = 0, maxL = 0;
    closed.forEach(t => { const p = calculateTradePnL(t); if (p > 0) { profitable++; if (p > maxP) maxP = p; } else if (p < maxL) maxL = p; });
    const winRate = closed.length > 0 ? (profitable / closed.length) * 100 : 0;
    document.getElementById('totalTrades').textContent = trades.length;
    document.getElementById('openTrades').textContent = open.length;
    document.getElementById('totalProfit').textContent = formatCurrency(calculateTotalProfit());
    document.getElementById('totalLoss').textContent = formatCurrency(calculateTotalLoss());
    document.getElementById('totalFees').textContent = formatCurrency(calculateTotalFees());
    document.getElementById('winRate').textContent = winRate.toFixed(1) + '%';
    document.getElementById('maxProfit').textContent = '+' + formatCurrency(Math.abs(maxP));
    document.getElementById('maxLoss').textContent = formatCurrency(Math.abs(maxL));
}

function resetStats() {
    const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    setTxt('totalTrades', '0'); setTxt('openTrades', '0');
    setTxt('totalProfit', '$0.00'); setTxt('totalLoss', '$0.00'); setTxt('totalFees', '$0.00');
    setTxt('winRate', '0%'); setTxt('maxProfit', '$0.00'); setTxt('maxLoss', '$0.00');
}

async function editTrade(id) {
    const t = trades.find(x => x.id === id);
    if (!t) return;
    document.getElementById('symbol').value = t.symbol;
    document.getElementById('date').value = t.date;
    setTradeType(t.type);
    document.getElementById('entryPrice').value = t.entryPriceStr || t.entryPrice;
    document.getElementById('stopLoss').value = t.stopLossStr || t.stopLoss;
    document.getElementById('takeProfit').value = t.takeProfitStr || t.takeProfit;
    document.getElementById('riskPercent').value = t.riskPercent;
    document.getElementById('feePercent').value = t.totalFeePercent ?? '';
    refreshStrategyList(t.strategy || '');
    document.getElementById('notes').value = t.notes || '';

    if (t.baseBalanceAtEntry != null && t.baseBalanceAtEntry > 0) editBaseBalance = t.baseBalanceAtEntry;
    else if (t.riskPercent > 0 && t.totalRiskAmount > 0) editBaseBalance = t.totalRiskAmount * 100 / t.riskPercent;
    else editBaseBalance = null;
    editingTradeId = id;
    entryImageToken++;
    entryPendingToken = null;
    entryScreenshotRemoved = false;

    if (t.entryScreenshot) {
        document.getElementById('entryScreenshotPreview').src = t.entryScreenshot;
        document.getElementById('entryScreenshotPreviewContainer').classList.add('active');
    } else {
        removeEntryScreenshot();
        entryScreenshotRemoved = false;
    }

    calculateRisk();
    showNotification('در حال ویرایش. با ثبت، تغییرات ذخیره می‌شود.', 'info');
    switchSection('trade-form');
    loadOpenTrades();
}

async function deleteTrade(id) {
    if (!confirm('از حذف این معامله اطمینان دارید؟')) return;
    const ok = await deleteTradeFromDB(id);
    if (!ok) return;
    if (editingTradeId === id) resetForm();
    loadTrades();
    updateStats();
    updateDetailedStats();
    updateTotalRisk();
    loadOpenTrades();
    updateGrowthChart();
    updateMonthlyGrowthChart();
    setInitialMonthBasedOnLastTrade();
    updateMonthlyDashboard();
    showNotification('حذف شد.', 'warning');
}

function updateAccountsList() {
    const c = document.getElementById('accountsListContainer');
    if (!c) return;
    if (!accounts || accounts.length === 0) { c.innerHTML = '<div class="account-item" style="justify-content:center;">حسابی وجود ندارد</div>'; return; }
    c.innerHTML = accounts.map(a => {
        const isActive = a.id === activeAccountId;
        return `<div class="account-item ${isActive ? 'active-account' : ''}">
            <div class="account-info">
                <div class="account-name">${escapeHTML(a.name)}</div>
                <div class="account-balance">${formatCurrency(a.balance)}</div>
                ${isActive ? '<div class="active-badge">فعال</div>' : ''}
            </div>
            <div class="account-vip">
                <select class="account-vip-select" onchange="setAccountVip(${a.id}, this.value)" title="VIP" aria-label="سطح VIP حساب ${escapeHTML(a.name)}">${vipOptionsHTML(a.vipLevel)}</select>
            </div>
            <div class="account-actions">
                <button type="button" class="account-action-btn" onclick="switchAccount(${a.id})" ${isActive ? 'disabled' : ''} title="فعال کردن حساب" aria-label="فعال کردن حساب ${escapeHTML(a.name)}"><i class="fas fa-check-circle" aria-hidden="true"></i></button>
                <button type="button" class="account-action-btn delete" onclick="deleteAccount(${a.id})" ${a.id === 1 ? 'disabled' : ''} title="حذف حساب" aria-label="حذف حساب ${escapeHTML(a.name)}"><i class="fas fa-trash" aria-hidden="true"></i></button>
            </div>
        </div>`;
    }).join('');
}

async function addNewAccount() {
    const name = document.getElementById('newAccountName').value.trim();
    const balance = parseStrictNumber(document.getElementById('newAccountBalance').value);
    const vip = normalizeVip(document.getElementById('newAccountVip').value);
    if (!name) { showNotification('نام حساب را وارد کنید.', 'error'); return; }
    if (!Number.isFinite(balance) || balance <= 0) { showNotification('سرمایه پایه اولیه معتبر وارد کنید.', 'error'); return; }
    if (accounts.find(a => a.name.toLowerCase() === name.toLowerCase())) { showNotification('این نام قبلاً وجود دارد.', 'error'); return; }
    const newId = Date.now();   // unique across synced devices
    accounts.push({ id: newId, name, balance: Math.round(balance * 100) / 100, vipLevel: vip });
    const saved = await saveAccountsToDB();
    if (!saved) { accounts = accounts.filter(a => a.id !== newId); showNotification('خطا در ذخیره حساب جدید.', 'error'); return; }
    document.getElementById('newAccountName').value = '';
    document.getElementById('newAccountBalance').value = '';
    updateAccountsList();
    showNotification('حساب اضافه شد.', 'success');
}

async function deleteAccount(accountId) {
    if (accountId === 1) { showNotification('حساب اصلی حذف نمی‌شود.', 'error'); return; }
    if (accounts.length <= 1) { showNotification('حداقل یک حساب لازم است.', 'error'); return; }
    if (!confirm('حذف این حساب و تمام معاملاتش؟')) return;
    try {
        const accTrades = await db.getTradesByAccount(accountId);
        if (accTrades.length > 0) await db.deleteTrades(accTrades.map(t => t.id));
        await db.deleteAccount(accountId);
        accounts = accounts.filter(a => a.id !== accountId);
        if (accountId === activeAccountId) {
            activeAccountId = 1;
            activeAccount = accounts.find(a => a.id === 1);
            accountBalance = activeAccount ? activeAccount.balance : 0;
            initialAccountBalance = accountBalance;
            resetForm();
        }
        trades = await db.getTradesByAccount(activeAccountId);
        await saveAccountsToDB();
        syncAutoFee();
        calculateRisk();
        updateBalanceDisplay();
        updateAccountsList();
        loadTrades();
        loadOpenTrades();
        updateStats();
        updateDetailedStats();
        updateTotalRisk();
        updateGrowthChart();
        updateMonthlyGrowthChart();
        setInitialMonthBasedOnLastTrade();
        updateMonthlyDashboard();
        showNotification('حساب حذف شد.', 'warning');
    } catch (e) {
        console.error(e);
        showNotification('خطا در حذف حساب.', 'error');
    }
}

async function switchAccount(accountId) {
    const newAcc = accounts.find(a => a.id === accountId);
    if (!newAcc) { showNotification('حساب یافت نشد.', 'error'); return; }
    activeAccountId = accountId;
    activeAccount = newAcc;
    accountBalance = newAcc.balance;
    initialAccountBalance = accountBalance;
    try { await db.saveSetting('activeAccountId', activeAccountId.toString()); }
    catch (e) { console.warn('خطا در ذخیره حساب فعال:', e); }
    trades = await db.getTradesByAccount(activeAccountId);
    resetForm();
    updateBalanceDisplay();
    updateAccountsList();
    loadTrades();
    loadOpenTrades();
    updateStats();
    updateDetailedStats();
    updateTotalRisk();
    updateGrowthChart();
    updateMonthlyGrowthChart();
    setInitialMonthBasedOnLastTrade();
    updateMonthlyDashboard();
    calculateRisk();
    showNotification(`«${newAcc.name}» فعال شد.`, 'success');
    closeAllModals();
}

function changeMonth(dir) {
    let m = currentMonth + dir, y = currentYear;
    if (m > 12) { m = 1; y++; } else if (m < 1) { m = 12; y--; }
    currentYear = y; currentMonth = m;
    updateMonthlyDashboard();
    updateMonthlyGrowthChart();
}

function updateMonthlyDashboard() {
    const md = document.getElementById('currentMonthDisplay');
    if (!md) return;
    md.textContent = persianMonths[currentMonth - 1] + ' ' + currentYear;
    const now = getPersianDateParts(new Date());
    const nextBtn = document.getElementById('nextMonthBtn');
    if (nextBtn) nextBtn.disabled = !!(now && currentYear === now.year && currentMonth === now.month);

    // Realized results are attributed to the month of closing (closedDate);
    // still-open trades are listed in the month they were opened.
    const inCurrentMonth = (t, dateValue) => {
        const pd = getPersianDateParts(dateValue);
        return pd && pd.year === currentYear && pd.month === currentMonth;
    };
    const closedThisMonth = trades.filter(t => t.accountId === activeAccountId && t.status === 'closed' && inCurrentMonth(t, getTradeRecognitionDate(t)));
    const openedAndOpenThisMonth = trades.filter(t => t.accountId === activeAccountId && t.status === 'open' && inCurrentMonth(t, t.date));
    const monthly = [...closedThisMonth, ...openedAndOpenThisMonth];
    document.getElementById('monthlyTradeCount').textContent = monthly.length;
    let totalPnL = 0, prof = 0, loss = 0;
    closedThisMonth.forEach(t => {
        const p = calculateTradePnL(t);
        totalPnL += p;
        if (p > 0) prof++; else if (p < 0) loss++;
    });
    const tp = document.getElementById('monthlyTotalPnL');
    tp.textContent = formatSigned(totalPnL);
    tp.style.color = totalPnL >= 0 ? '#10b981' : '#ef4444';
    document.getElementById('monthlyProfitable').textContent = prof;
    document.getElementById('monthlyLoss').textContent = loss;

    const tbody = document.getElementById('monthlyTradesBody');
    if (monthly.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="no-trades-month"><i class="fas fa-chart-line" style="font-size:2rem;margin-bottom:15px;display:block;"></i>معامله‌ای در این ماه نیست</td></tr>`;
        return;
    }
    const sorted = [...monthly].sort((a, b) => new Date(getTradeRecognitionDate(b)) - new Date(getTradeRecognitionDate(a)));
    tbody.innerHTML = sorted.map(t => {
        let pnlTxt = 'باز', pnlCls = 'neutral';
        if (t.status === 'closed') {
            const p = calculateTradePnL(t);
            pnlTxt = (p >= 0 ? '+' : '−') + formatCurrency(Math.abs(p));
            pnlCls = p > 0 ? 'profit' : (p < 0 ? 'loss' : 'neutral');
        }
        return `<tr onclick="showTradeDetails(${t.id})">
            <td data-label="تاریخ" title="${t.status === 'closed' ? 'تاریخ بسته شدن' : 'تاریخ ورود'}">${formatPersianDate(getTradeRecognitionDate(t), true)}</td>
            <td data-label="ارز"><span class="crypto-badge" style="font-size:0.8rem;">${escapeHTML(t.symbol)}</span></td>
            <td data-label="نوع">${t.type === 'buy' ? 'لانگ' : 'شورت'}</td>
            <td class="price-display" data-label="ورود">${escapeHTML(t.entryPriceStr || t.entryPrice)}</td>
            <td class="price-display" data-label="خروج">${t.status === 'closed' ? escapeHTML(t.closedPrice) : '-'}</td>
            <td data-label="سود/ضرر"><span class="${pnlCls}">${pnlTxt}</span></td>
            <td data-label="وضعیت"><span class="${t.status === 'open' ? 'profit' : 'neutral'}">${t.status === 'open' ? 'باز' : 'بسته'}</span></td>
        </tr>`;
    }).join('');
}

function showProgress(message, percent = 0) {
    const p = document.getElementById('backupProgress');
    if (!p) return;
    p.classList.add('active');
    const overlay = document.getElementById('progressOverlay');
    if (overlay) { overlay.classList.add('active'); overlay.setAttribute('aria-hidden', 'false'); }
    const bar = document.getElementById('progressBar'); if (bar) bar.style.width = percent + '%';
    const txt = document.getElementById('progressText'); if (txt) txt.textContent = message;
    const st = document.getElementById('progressStatus'); if (st) st.textContent = percent + '%';
    const c = document.getElementById('cancelImportBtn'); if (c) c.style.display = 'inline-block';
}
function hideProgress() {
    const p = document.getElementById('backupProgress'); if (p) p.classList.remove('active');
    const overlay = document.getElementById('progressOverlay');
    if (overlay) { overlay.classList.remove('active'); overlay.setAttribute('aria-hidden', 'true'); }
    const c = document.getElementById('cancelImportBtn'); if (c) c.style.display = 'none';
}
function cancelImport() { isImportCancelled = true; hideProgress(); showNotification('لغو شد', 'warning'); }

async function exportData() {
    try {
        showProgress('آماده‌سازی...', 10);
        const backupData = await db.backup();
        showProgress('ایجاد ZIP...', 30);
        if (typeof JSZip === 'undefined') throw new Error('کتابخانه ساخت فایل ZIP بارگذاری نشده است.');
        const zip = new JSZip();
        const exportTrades = backupData.trades.map(t => ({ ...t, entryScreenshot: t.entryScreenshotName || null, exitScreenshot: t.exitScreenshotName || null }));
        zip.file('data.json', JSON.stringify({ ...backupData, trades: exportTrades }, null, 2));
        showProgress('پردازش تصاویر...', 50);
        const imgFolder = zip.folder('images');
        let count = 0, processed = 0;
        backupData.trades.forEach(t => { if (t.entryScreenshot) count++; if (t.exitScreenshot) count++; });
        for (const t of backupData.trades) {
            if (isImportCancelled) { showNotification('لغو شد', 'warning'); hideProgress(); return; }
            if (t.entryScreenshot && t.entryScreenshotName) {
                imgFolder.file(t.entryScreenshotName, t.entryScreenshot.split(',')[1], { base64: true });
                processed++;
                showProgress(`تصویر ${processed}/${count}...`, 50 + Math.floor((processed / Math.max(1, count)) * 40));
            }
            if (t.exitScreenshot && t.exitScreenshotName) {
                imgFolder.file(t.exitScreenshotName, t.exitScreenshot.split(',')[1], { base64: true });
                processed++;
                showProgress(`تصویر ${processed}/${count}...`, 50 + Math.floor((processed / Math.max(1, count)) * 40));
            }
        }
        showProgress('نهایی‌سازی...', 90);
        const now = new Date();
        const pd = new Intl.DateTimeFormat('fa-IR', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(now).replace(/\//g, '-');
        const fileName = `crypto-journal-${pd}.zip`;
        const content = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
        if (isImportCancelled) { hideProgress(); return; }
        showProgress('دانلود...', 100);
        const markSaved = async () => { await db.saveSetting('lastBackupAt', String(Date.now())); await updateLastBackupInfo(); };

        if (window.navigator.standalone && navigator.canShare) {
            const file = new File([content], fileName, { type: 'application/zip' });
            if (navigator.canShare({ files: [file] })) {
                hideProgress();
                showShareButton(file, markSaved);
                return;
            }
        }
        const url = URL.createObjectURL(content);
        const link = document.createElement('a');
        link.href = url; link.download = fileName;
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        await markSaved();
        setTimeout(hideProgress, 2000);
        showNotification('دانلود شد.', 'success');
    } catch (e) {
        console.error(e); hideProgress(); showNotification('خطا: ' + e.message, 'error');
    } finally { isImportCancelled = false; }
}

// iOS home-screen apps only allow the share sheet directly from a tap,
// so once the ZIP is ready we ask for one more tap.
function showShareButton(file, onSaved) {
    const old = document.getElementById('shareBackupOverlay'); if (old) old.remove();
    const wrap = document.createElement('div');
    wrap.id = 'shareBackupOverlay';
    Object.assign(wrap.style, { position: 'fixed', inset: '0', zIndex: '10001', background: 'rgba(0,0,0,0.75)', display: 'flex', flexDirection: 'column', gap: '12px', alignItems: 'center', justifyContent: 'center', padding: '24px' });
    const make = (text, cls) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'modal-btn ' + cls; b.textContent = text; b.style.flex = 'none'; b.style.minWidth = '220px'; wrap.appendChild(b); return b; };
    make('ذخیره فایل بکاپ', 'modal-btn-primary').onclick = async () => {
        try {
            await navigator.share({ files: [file] });
            wrap.remove();
            await onSaved();
            showNotification('بکاپ ذخیره شد.', 'success');
        } catch (e) {
            if (!e || e.name !== 'AbortError') showNotification('اشتراک‌گذاری ممکن نشد.', 'error');
        }
    };
    make('انصراف', 'modal-btn-secondary').onclick = () => wrap.remove();
    document.body.appendChild(wrap);
}

// ---------- Backup import: validation & sanitizing ----------
const MAX_IMPORT_BYTES = 2 * 1024 * 1024 * 1024;          // maximum ZIP file size
const MAX_IMPORTED_IMAGES = 30000;                     // maximum number of images inside the ZIP
const MAX_IMPORTED_IMAGE_CHARS = 2 * 1024 * 1024 * 1024;  // approximate decompressed images budget (base64 chars)
const ALLOWED_IMPORT_SETTINGS = ['customStrategies', 'lastBackupAt', 'migV4'];

function importValidationError(message) {
    const err = new Error(message);
    err.isImportValidation = true;
    return err;
}

function sanitizeBackupAccounts(list) {
    if (!Array.isArray(list) || list.length === 0) throw importValidationError('فایل پشتیبان معتبر نیست: هیچ حسابی در آن وجود ندارد.');
    if (list.length > 200) throw importValidationError('تعداد حساب‌های فایل پشتیبان غیرعادی است.');
    const out = [];
    const used = new Set();
    let nextId = 1;
    for (const a of list) {
        if (!a || typeof a !== 'object') continue;
        let id = Number(a.id);
        if (!Number.isFinite(id) || id <= 0 || !Number.isInteger(id) || used.has(id)) {
            while (used.has(nextId)) nextId++;
            id = nextId;
        }
        used.add(id);
        let name = typeof a.name === 'string' ? a.name.trim().slice(0, 80) : '';
        if (!name) name = `حساب ${out.length + 1}`;
        let balance = Number(a.balance);
        if (!Number.isFinite(balance) || balance < 0) balance = 0;
        balance = Math.round(balance * 100) / 100;
        out.push({ id, name, balance, vipLevel: normalizeVip(a.vipLevel) });
    }
    if (out.length === 0) throw importValidationError('فایل پشتیبان معتبر نیست: حساب معتبری در آن یافت نشد.');
    return out;
}

function sanitizeImportedTrades(rawTrades, cleanAccounts, imagesMap) {
    if (!Array.isArray(rawTrades)) throw importValidationError('فایل پشتیبان معتبر نیست: بخش معاملات آسیب دیده است.');
    if (rawTrades.length > 200000) throw importValidationError('تعداد معاملات فایل پشتیبان غیرعادی است.');
    const validIds = new Set(cleanAccounts.map(a => a.id));
    const fallbackId = cleanAccounts[0].id;
    const usedIds = new Set();
    const usedUids = new Set();
    const out = [];
    let skipped = 0;
    const toFinite = v => {
        if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
        if (typeof v === 'string' && v.trim() !== '') { const n = Number(normalizeDigits(v).trim()); return Number.isFinite(n) ? n : NaN; }
        return NaN;
    };
    const sanitizeShot = (raw, ref, kind, uid) => {
        if (typeof ref !== 'string' || !ref) return { data: null, name: null };
        if (ref.startsWith('data:image/')) {
            // Very old backups may have embedded data URLs. Only accept image data URLs.
            if (/^data:image\/(png|jpeg|jpg|webp|gif|bmp);base64,/i.test(ref)) return { data: ref, name: `${kind}_${uid}.png` };
            return { data: null, name: null };
        }
        const fn = ref.split('/').pop();
        if (fn && imagesMap.has(fn)) return { data: imagesMap.get(fn), name: fn };
        return { data: null, name: null };
    };

    for (const raw of rawTrades) {
        if (!raw || typeof raw !== 'object') { skipped++; continue; }
        const type = raw.type === 'buy' || raw.type === 'sell' ? raw.type : null;
        const symbol = typeof raw.symbol === 'string' ? raw.symbol.trim().toUpperCase().slice(0, 40) : '';
        const date = typeof raw.date === 'string' ? raw.date : '';
        const entryPrice = toFinite(raw.entryPrice);
        const stopLoss = toFinite(raw.stopLoss);
        const takeProfit = toFinite(raw.takeProfit);
        const riskPercent = toFinite(raw.riskPercent);
        if (!type || !symbol || !date || isNaN(new Date(date))) { skipped++; continue; }
        if (![entryPrice, stopLoss, takeProfit, riskPercent].every(Number.isFinite) || entryPrice <= 0 || stopLoss <= 0 || takeProfit <= 0 || riskPercent <= 0 || riskPercent > 100) { skipped++; continue; }

        let id = toFinite(raw.id);
        if (!Number.isFinite(id) || id <= 0) id = generateTradeId();
        if (usedIds.has(id)) { do { id = generateTradeId(); } while (usedIds.has(id)); }
        usedIds.add(id);

        let uid = typeof raw.uid === 'string' ? raw.uid.trim() : '';
        if (!uid || uid.length > 160 || usedUids.has(uid)) { uid = generateUID(); }
        usedUids.add(uid);

        const rawAccountId = toFinite(raw.accountId);
        const t = {
            id, uid, type, symbol, date, entryPrice, stopLoss, takeProfit, riskPercent,
            accountId: validIds.has(rawAccountId) ? rawAccountId : fallbackId,
            entryPriceStr: typeof raw.entryPriceStr === 'string' && raw.entryPriceStr.trim() ? raw.entryPriceStr.trim().slice(0, 60) : String(entryPrice),
            stopLossStr: typeof raw.stopLossStr === 'string' && raw.stopLossStr.trim() ? raw.stopLossStr.trim().slice(0, 60) : String(stopLoss),
            takeProfitStr: typeof raw.takeProfitStr === 'string' && raw.takeProfitStr.trim() ? raw.takeProfitStr.trim().slice(0, 60) : String(takeProfit),
            strategy: typeof raw.strategy === 'string' ? raw.strategy.trim().slice(0, 120) : '',
            notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 20000) : ''
        };
        const numericKeys = ['totalFeePercent', 'feeEntry', 'feeExit', 'totalFee', 'totalRiskAmount', 'positionSize', 'positionValue', 'potentialProfit', 'netProfit', 'baseBalanceAtEntry', 'closedPrice', 'actualFee'];
        for (const k of numericKeys) {
            if (raw[k] != null && raw[k] !== '') { const v = toFinite(raw[k]); if (Number.isFinite(v)) t[k] = v; }
        }
        if (!(t.totalFeePercent >= 0)) t.totalFeePercent = 0;
        if (!(t.totalFee >= 0)) t.totalFee = 0;
        if (!(t.feeEntry >= 0)) t.feeEntry = t.totalFee / 2;
        if (!(t.feeExit >= 0)) t.feeExit = t.totalFee / 2;
        if (!(t.totalRiskAmount >= 0)) t.totalRiskAmount = 0;
        if (!(t.positionSize >= 0)) t.positionSize = 0;
        if (!(t.positionValue >= 0)) t.positionValue = 0;
        if (!Number.isFinite(t.potentialProfit)) t.potentialProfit = 0;
        if (!Number.isFinite(t.netProfit)) t.netProfit = 0;
        if (!(t.baseBalanceAtEntry > 0)) {
            t.baseBalanceAtEntry = (t.riskPercent > 0 && t.totalRiskAmount > 0) ? t.totalRiskAmount * 100 / t.riskPercent : 0;
        }
        t.riskRewardRatio = (typeof raw.riskRewardRatio === 'string' || typeof raw.riskRewardRatio === 'number') ? String(raw.riskRewardRatio).slice(0, 20) : '0';

        t.status = raw.status === 'closed' ? 'closed' : 'open';
        if (t.status === 'closed') {
            if (!Number.isFinite(t.closedPrice) || t.closedPrice <= 0) { skipped++; continue; }
            const cd = typeof raw.closedDate === 'string' && raw.closedDate && !isNaN(new Date(raw.closedDate)) ? new Date(raw.closedDate).toISOString() : new Date(date).toISOString();
            t.closedDate = cd;
        } else {
            t.closedPrice = null;
            t.closedDate = null;
            delete t.actualFee;
        }

        const entryShot = sanitizeShot(raw, typeof raw.entryScreenshot === 'string' ? raw.entryScreenshot.trim() : '', 'entry', uid);
        t.entryScreenshot = entryShot.data;
        t.entryScreenshotName = entryShot.name;
        const exitShot = sanitizeShot(raw, typeof raw.exitScreenshot === 'string' ? raw.exitScreenshot.trim() : '', 'exit', uid);
        t.exitScreenshot = exitShot.data;
        t.exitScreenshotName = exitShot.name;
        // Never trust filename fields coming from the JSON for the stored names.
        out.push(t);
    }
    return { trades: out, skipped };
}

async function importData() {
    const fileInput = document.getElementById('backupFile');
    const file = fileInput.files[0];
    if (!file) { showNotification('فایل ZIP انتخاب کنید.', 'error'); return; }
    if (file.size > MAX_IMPORT_BYTES) { showNotification('حجم فایل بیش از حد مجاز (۲ گیگابایت) است.', 'error'); fileInput.value = ''; return; }
    if (!confirm('اطلاعات فعلی جایگزین می‌شود. ادامه؟')) return;

    isImportCancelled = false;
    importStartTime = Date.now();
    let skippedTrades = 0;

    try {
        if (typeof JSZip === 'undefined') throw importValidationError('کتابخانه خواندن فایل ZIP بارگذاری نشده است.');
        showProgress('خواندن ZIP...', 10);
        const zip = new JSZip();
        const zc = await zip.loadAsync(file);
        const dataFile = zc.file('data.json');
        if (!dataFile) throw importValidationError('فایل data.json در پشتیبان یافت نشد.');
        showProgress('استخراج...', 20);
        const dataStr = await dataFile.async('string');
        if (dataStr.length > 800 * 1024 * 1024) throw importValidationError('حجم اطلاعات پشتیبان بیش از حد مجاز است.');
        let backupData;
        try { backupData = JSON.parse(dataStr); } catch (e) { throw importValidationError('فایل data.json معتبر نیست.'); }
        if (!backupData || typeof backupData !== 'object' || Array.isArray(backupData)) throw importValidationError('ساختار فایل پشتیبان معتبر نیست.');
        // Validate the essential structure BEFORE touching the current database.
        const cleanAccounts = sanitizeBackupAccounts(backupData.accounts);
        if (!Array.isArray(backupData.trades)) throw importValidationError('فایل پشتیبان معتبر نیست: بخش معاملات یافت نشد.');
        const rawSettings = Array.isArray(backupData.settings) ? backupData.settings : [];
        let desiredActiveId = cleanAccounts[0].id;
        const activeSetting = rawSettings.find(s => s && s.key === 'activeAccountId');
        if (activeSetting) {
            const parsedActive = parseInt(activeSetting.value);
            if (cleanAccounts.some(a => a.id === parsedActive)) desiredActiveId = parsedActive;
        }

        showProgress('تصاویر...', 30);
        const imagesMap = new Map();
        const imgFolder = zc.folder('images');
        let total = 0, done = 0, totalChars = 0;
        if (imgFolder) {
            imgFolder.forEach((rel, f) => { if (!f.dir) total++; });
            if (total > MAX_IMPORTED_IMAGES) throw importValidationError('تعداد تصاویر داخل فایل پشتیبان بیش از حد مجاز است.');
            const proms = [];
            imgFolder.forEach((rel, f) => {
                if (f.dir) return;
                proms.push(
                    f.async('base64').then(content => {
                        if (isImportCancelled) return;
                        totalChars += content.length;
                        if (totalChars > MAX_IMPORTED_IMAGE_CHARS) { const err = importValidationError('حجم تصاویر داخل فایل پشتیبان بیش از حد مجاز است.'); err.fatalImport = true; throw err; }
                        const name = rel.split('/').pop();
                        imagesMap.set(name, `data:${detectImageMimeFromBase64(content, name)};base64,${content}`);
                        done++;
                        const pct = 30 + Math.floor((done / Math.max(1, total)) * 30);
                        showProgress(`تصویر ${done}/${total}`, pct);
                    }).catch(err => {
                        if (err && err.fatalImport) throw err;
                        console.warn('تصویر خراب نادیده گرفته شد:', rel, err);
                        done++;
                    })
                );
            });
            await Promise.all(proms);
            if (isImportCancelled) { showNotification('لغو شد', 'warning'); hideProgress(); return; }
        }
        if (isImportCancelled) { showNotification('لغو شد', 'warning'); hideProgress(); return; }
        showProgress('اعتبارسنجی و اتصال عکس‌ها...', 60);
        const sanitized = sanitizeImportedTrades(backupData.trades, cleanAccounts, imagesMap);
        const cleanTrades = sanitized.trades;
        skippedTrades = sanitized.skipped;

        showProgress('ذخیره...', 70);
        const settingsMap = new Map();
        for (const s of rawSettings) {
            if (!s || !ALLOWED_IMPORT_SETTINGS.includes(s.key)) continue;
            if (typeof s.value !== 'string' && typeof s.value !== 'number') continue;
            settingsMap.set(s.key, String(s.value));
        }
        let strategies = [];
        try {
            const parsed = JSON.parse(settingsMap.get('customStrategies') || '[]');
            if (Array.isArray(parsed)) strategies = [...new Set(parsed.filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean))];
        } catch (e) { strategies = []; }
        settingsMap.set('customStrategies', JSON.stringify(strategies));
        settingsMap.set('migV4', '1');
        settingsMap.set('activeAccountId', String(desiredActiveId));
        // The restored ZIP is itself a backup, so the next sync need not ask for another one.
        settingsMap.set('lastBackupAt', String(Date.now()));
        if (localStorage.getItem('jm_device') && confirm('در همگام‌سازی بعدی، سرور هم دقیقاً مثل این بکاپ شود؟\nتأیید: موارد اضافه سرور حذف می‌شوند (پیش از اجرا تعداد را می‌بینید).\nلغو: ادغام امن، چیزی حذف نمی‌شود.'))
            settingsMap.set('syncMirror15', '1');
        await db.replaceAll(cleanAccounts, cleanTrades, [...settingsMap].map(([key, value]) => ({ key, value })));
        accounts = cleanAccounts;
        customStrategies = strategies;

        activeAccountId = desiredActiveId;
        activeAccount = accounts.find(a => a.id === activeAccountId) || accounts[0];
        activeAccountId = activeAccount.id;
        accountBalance = activeAccount.balance;
        initialAccountBalance = accountBalance;
        // Only the active account's trades belong in memory; every other account stays safely in IndexedDB.
        trades = await db.getTradesByAccount(activeAccountId);
        resetForm();
        showProgress('نهایی...', 100);
        updateBalanceDisplay();
        updateAccountsList();
        loadTrades();
        loadOpenTrades();
        updateStats();
        updateDetailedStats();
        updateTotalRisk();
        updateGrowthChart();
        updateMonthlyGrowthChart();
        setInitialMonthBasedOnLastTrade();
        updateMonthlyDashboard();
        refreshStrategyList();
        await updateLastBackupInfo();
        fileInput.value = '';
        setTimeout(hideProgress, 1500);
        if (skippedTrades > 0) {
            showNotification(`⚠️ بارگذاری شد (${cleanTrades.length} از ${backupData.trades.length})؛ ${skippedTrades} رکورد نامعتبر نادیده گرفته شد.`, 'warning');
        } else {
            showNotification(`✅ بارگذاری شد. ${cleanTrades.length} معامله برای ${accounts.length} حساب`, 'success');
        }
        checkStorage();
    } catch (e) {
        if (e && e.isImportValidation) console.warn('Backup rejected:', e.message);
        else console.error(e);
        hideProgress();
        showNotification('❌ ' + (e.message || 'خطا در خواندن فایل'), 'error');
    } finally { isImportCancelled = false; }
}

function showNotification(msg, type = 'info') {
    const ex = document.querySelector('.notification'); if (ex) ex.remove();
    const n = document.createElement('div');
    n.className = 'notification';
    n.setAttribute('role', type === 'error' ? 'alert' : 'status');
    n.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
    n.textContent = msg;
    Object.assign(n.style, { position: 'fixed', top: '20px', left: '50%', transform: 'translateX(-50%)', padding: '12px 20px', borderRadius: '8px', zIndex: '10000', fontWeight: '600', boxShadow: '0 5px 15px rgba(0,0,0,0.3)', maxWidth: '90vw', textAlign: 'center' });
    if (type === 'success') { n.style.backgroundColor = '#10b981'; n.style.color = 'white'; }
    else if (type === 'warning') { n.style.backgroundColor = '#f59e0b'; n.style.color = '#78350f'; }
    else if (type === 'error') { n.style.backgroundColor = '#ef4444'; n.style.color = 'white'; }
    else { n.style.backgroundColor = '#3b82f6'; n.style.color = 'white'; }
    document.body.appendChild(n);
    setTimeout(() => {
        n.style.opacity = '0'; n.style.transition = 'opacity 0.5s';
        setTimeout(() => { if (n.parentNode) n.parentNode.removeChild(n); }, 500);
    }, 3000);
}

document.addEventListener('DOMContentLoaded', function() {
    const now = new Date();
    const off = now.getTimezoneOffset() * 60000;
    document.getElementById('date').value = new Date(now - off).toISOString().slice(0, 16);
    document.getElementById('newAccountVip').innerHTML = vipOptionsHTML('vip0');

    document.getElementById('tradeForm').addEventListener('reset', () => {
        editingTradeId = null;
        editBaseBalance = null;
        entryScreenshotRemoved = false;
        entryImageToken++;
        entryPendingToken = null;
        setTimeout(() => {
            removeEntryScreenshot();
            const fd = document.getElementById('feeDetails'); if (fd) fd.style.display = 'none';
            syncAutoFee();
        }, 0);
    });

    initialize();

    ['entryPrice', 'stopLoss', 'takeProfit', 'riskPercent', 'feePercent'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('input', calculateRisk);
    });

    const dm = document.getElementById('detailsModal');
    if (dm) dm.addEventListener('click', e => { if (e.target === dm) closeDetailsModal(); });
    const cm = document.getElementById('closeTradeModal');
    if (cm) cm.addEventListener('click', e => { if (e.target === cm) closeCloseModal(); });
    const im = document.getElementById('imageModal');
    if (im) im.addEventListener('click', e => { if (e.target === im) closeImageModal(); });
});

document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target && typeof e.target.getAttribute === 'function' && e.target.getAttribute('role') === 'button') {
        e.preventDefault();
        e.target.click();
        return;
    }
    if (e.key === 'Escape') {
        document.querySelectorAll('.modal-box.active, .details-modal, .close-modal, .image-modal').forEach(m => {
            if (m.style.display === 'flex' || m.classList.contains('active')) {
                if (m.id === 'detailsModal') closeDetailsModal();
                else if (m.id === 'closeTradeModal') closeCloseModal();
                else if (m.id === 'imageModal') closeImageModal();
                else if (m.classList.contains('modal-box')) toggleModal(m.id);
            }
        });
    }
});

function applyHistoryFilters(list) {
    const v = id => (document.getElementById(id) || {}).value || '';
    const q = v('histSearch').trim().toLowerCase();
    const st = v('histStatus') || 'all';
    const rs = v('histResult') || 'all';
    const ty = v('histType') || 'all';
    return list.filter(t => {
        if (q && !`${t.symbol} ${t.strategy || ''} ${t.notes || ''}`.toLowerCase().includes(q)) return false;
        if (st !== 'all' && t.status !== st) return false;
        if (ty !== 'all' && t.type !== ty) return false;
        if (rs !== 'all') {
            if (t.status !== 'closed') return false;
            const p = calculateTradePnL(t);
            if (rs === 'win' && !(p > 0)) return false;
            if (rs === 'loss' && !(p < 0)) return false;
        }
        return true;
    });
}

function compressImage(dataUrl) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            try {
                const max = 1200;
                const s = Math.min(1, max / Math.max(img.width, img.height));
                const c = document.createElement('canvas');
                c.width = Math.round(img.width * s);
                c.height = Math.round(img.height * s);
                const ctx = c.getContext('2d');
                if (!ctx || !c.width || !c.height) { reject(new Error('invalid image')); return; }
                ctx.drawImage(img, 0, 0, c.width, c.height);
                resolve(c.toDataURL('image/jpeg', 0.78));
            } catch (err) { reject(err); }
        };
        img.onerror = () => reject(new Error('invalid image'));
        img.src = dataUrl;
    });
}

function strategyNames() {
    return [...new Set([...PRESET_STRATEGIES, ...customStrategies, ...trades.map(t => (t.strategy || '').trim()).filter(Boolean)])];
}

function refreshStrategyList(selected) {
    const sel = document.getElementById('strategy');
    if (!sel) return;
    const cur = selected !== undefined ? selected : sel.value;
    const names = strategyNames();
    if (cur && !names.includes(cur)) names.push(cur);
    sel.innerHTML = '<option value="">بدون استراتژی</option>' + names.map(n => `<option value="${escapeHTML(n)}">${escapeHTML(n)}</option>`).join('');
    sel.value = cur || '';
}

async function addStrategy() {
    const name = (prompt('نام استراتژی جدید:') || '').trim();
    if (!name) return;
    if (!strategyNames().includes(name)) {
        customStrategies.push(name);
        await db.saveSetting('customStrategies', JSON.stringify(customStrategies));
    }
    refreshStrategyList(name);
}

async function removeStrategy() {
    const name = document.getElementById('strategy').value;
    if (!name) return;
    if (PRESET_STRATEGIES.includes(name)) { showNotification('پیش‌فرض قابل حذف نیست.', 'warning'); return; }
    let usedInAnyAccount = trades.some(t => t.strategy === name);
    if (!usedInAnyAccount) {
        try { usedInAnyAccount = (await db.getAllTrades()).some(t => t.strategy === name); } catch (e) { console.warn(e); }
    }
    if (usedInAnyAccount) { showNotification('این استراتژی در معامله‌های ثبت‌شده استفاده شده و قابل حذف نیست.', 'warning'); return; }
    customStrategies = customStrategies.filter(n => n !== name);
    await db.saveSetting('customStrategies', JSON.stringify(customStrategies));
    refreshStrategyList('');
}

function renderAdvancedStats() {
    const box = document.getElementById('advancedStats');
    if (!box) return;
    const rows = trades.filter(t => t.status === 'closed')
        .sort((a, b) => new Date(a.closedDate || a.date) - new Date(b.closedDate || b.date))
        .map(t => { const pnl = calculateTradePnL(t); return { t, pnl, r: t.totalRiskAmount > 0 ? pnl / t.totalRiskAmount : 0 }; });
    if (!rows.length) {
        box.innerHTML = '<h2 class="section-title"><i class="fas fa-microscope"></i> تحلیل پیشرفته</h2><p class="adv-empty">بعد از اولین معامله‌ی بسته، تحلیل اینجا نمایش داده می‌شود.</p>';
        return;
    }
    const n = rows.length;
    const wins = rows.filter(x => x.pnl > 0);
    const losses = rows.filter(x => x.pnl < 0);
    const gp = wins.reduce((s, x) => s + x.pnl, 0);
    const gl = Math.abs(losses.reduce((s, x) => s + x.pnl, 0));
    const pf = gl > 0 ? (gp / gl).toFixed(2) : (gp > 0 ? '∞' : '-');
    const avgR = rows.reduce((s, x) => s + x.r, 0) / n;
    const avgWin = wins.length ? gp / wins.length : 0;
    const avgLoss = losses.length ? gl / losses.length : 0;
    const payoff = avgLoss > 0 ? (avgWin / avgLoss).toFixed(2) : '-';
    let eq = initialAccountBalance, peak = eq, mdd = 0, mddP = 0;
    rows.forEach(x => { eq += x.pnl; if (eq > peak) peak = eq; const d = peak - eq; if (d > mdd) { mdd = d; mddP = peak > 0 ? d / peak * 100 : 0; } });
    let maxW = 0, maxL = 0, cw = 0, cl = 0;
    rows.forEach(x => {
        if (x.pnl > 0) { cw++; cl = 0; } else if (x.pnl < 0) { cl++; cw = 0; } else { cw = 0; cl = 0; }
        maxW = Math.max(maxW, cw); maxL = Math.max(maxL, cl);
    });
    const cur = cw > 0 ? `${cw} برد` : (cl > 0 ? `${cl} باخت` : '-');
    const sgn = v => (v >= 0 ? '+' : '-') + formatCurrency(Math.abs(v));
    const tile = (l, v, c) => `<div class="adv-tile"><div class="adv-label">${l}</div><div class="adv-value ${c || ''}">${v}</div></div>`;
    const days = ['یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه','شنبه'];
    const group = keyFn => {
        const m = new Map();
        rows.forEach(x => {
            const k = keyFn(x.t) || 'نامشخص';
            const g = m.get(k) || { n: 0, w: 0, pnl: 0, r: 0 };
            g.n++; if (x.pnl > 0) g.w++; g.pnl += x.pnl; g.r += x.r;
            m.set(k, g);
        });
        return [...m.entries()].sort((a, b) => b[1].pnl - a[1].pnl);
    };
    const table = (title, list) => `<div class="adv-block"><h3>${title}</h3><div class="adv-table-wrap"><table class="adv-table"><thead><tr><th>مورد</th><th>تعداد</th><th>وین‌ریت</th><th>میانگین R</th><th>سود/زیان</th></tr></thead><tbody>` +
        list.map(([k, g]) => `<tr><td>${escapeHTML(k)}</td><td>${g.n}</td><td>${Math.round(g.w / g.n * 100)}%</td><td>${(g.r / g.n).toFixed(2)}</td><td class="${g.pnl >= 0 ? 'profit' : 'loss'}">${sgn(g.pnl)}</td></tr>`).join('') +
        '</tbody></table></div></div>';
    box.innerHTML = '<h2 class="section-title"><i class="fas fa-microscope"></i> تحلیل پیشرفته</h2><div class="adv-grid">' +
        tile('ضریب سود (Profit Factor)', pf, parseFloat(pf) >= 1 || pf === '∞' ? 'profit' : 'loss') +
        tile('میانگین R', avgR.toFixed(2) + 'R', avgR >= 0 ? 'profit' : 'loss') +
        tile('امید ریاضی (هر معامله)', sgn((gp - gl) / n), gp - gl >= 0 ? 'profit' : 'loss') +
        tile('میانگین سود / ضرر', `${formatCurrency(avgWin)} / ${formatCurrency(avgLoss)}`) +
        tile('نسبت سود به ضرر', payoff) +
        tile('حداکثر دراودان', `${formatCurrency(mdd)} (${mddP.toFixed(1)}%)`, mdd > 0 ? 'loss' : '') +
        tile('بیشترین برد پیاپی', maxW) +
        tile('بیشترین باخت پیاپی', maxL) +
        tile('رگه‌ی فعلی', cur) + '</div>' +
        table('بر اساس نماد', group(t => t.symbol)) +
        table('بر اساس استراتژی', group(t => t.strategy)) +
        table('بر اساس روز هفته', group(t => { const d = new Date(t.date); return isNaN(d) ? '' : days[d.getDay()]; }));
}
 + v }, title: { display: true, text: 'رشد سرمایه ($)', color: '#64748b', font: { family: 'Vazirmatn', size: 11 } } }
        }
    };
}
function growthDataset(label, history, accent, accentRgb) {
    return { label, data: history, borderColor: accent, borderWidth: 2.5,
        backgroundColor: typeof Chart !== 'undefined' && growthGradientCtx ? buildGrowthGradient(growthGradientCtx, accentRgb) : `rgba(${accentRgb},0.12)`,
        pointBackgroundColor: accent, pointBorderColor: '#0f1626', pointBorderWidth: 2,
        pointRadius: 3, pointHoverRadius: 6, pointHoverBackgroundColor: accent,
        tension: 0.35, fill: true };
}
let growthGradientCtx = null;
function updateGrowthChart() {
    const canvas = document.getElementById('accountGrowthChart');
    if (!canvas || typeof Chart === 'undefined') return;
    const ctx = canvas.getContext('2d');
    const closed = [...trades].filter(t => t.status === 'closed').sort((a, b) => new Date(a.closedDate || a.date) - new Date(b.closedDate || b.date));
    let bal = initialAccountBalance;
    const history = [bal];
    const labels = [0];
    closed.forEach((t, i) => { bal += calculateTradePnL(t); history.push(bal); labels.push(i + 1); });
    if (closed.length === 0) { history.push(initialAccountBalance); labels.push(1); }
    if (accountGrowthChart) accountGrowthChart.destroy();
    growthGradientCtx = ctx;
    accountGrowthChart = new Chart(ctx, {
        type: 'line',
        data: { labels, datasets: [growthDataset('رشد حساب ($)', history, '#22c55e', '34,197,94')] },
        options: growthChartOptions('34,197,94')
    });
    growthGradientCtx = null;
}

function updateMonthlyGrowthChart() {
    const canvas = document.getElementById('monthlyGrowthChart');
    if (!canvas || typeof Chart === 'undefined') return;
    const ctx = canvas.getContext('2d');
    const closed = trades
        .filter(t => t.accountId === activeAccountId && t.status === 'closed')
        .filter(t => {
            const pd = getPersianDateParts(getTradeRecognitionDate(t));
            return pd && pd.year === currentYear && pd.month === currentMonth;
        })
        .sort((a, b) => new Date(getTradeRecognitionDate(a)) - new Date(getTradeRecognitionDate(b)));

    const monthStartBalance = initialAccountBalance + trades
        .filter(t => t.accountId === activeAccountId && t.status === 'closed')
        .filter(t => {
            const pd = getPersianDateParts(getTradeRecognitionDate(t));
            if (!pd) return false;
            return (pd.year < currentYear) || (pd.year === currentYear && pd.month < currentMonth);
        })
        .reduce((s, t) => s + calculateTradePnL(t), 0);

    let bal = monthStartBalance;
    const history = [bal];
    const labels = [0];
    closed.forEach((t, i) => { bal += calculateTradePnL(t); history.push(bal); labels.push(i + 1); });
    if (closed.length === 0) { history.push(monthStartBalance); labels.push(1); }
    if (monthlyGrowthChart) monthlyGrowthChart.destroy();
    monthlyGrowthChart = new Chart(ctx, {
        type: 'line',
        data: { labels, datasets: [{ label: 'رشد ماهانه ($)', data: history, borderColor: '#f59e0b', backgroundColor: 'rgba(245,158,11,0.1)', borderWidth: 4, pointBackgroundColor: '#fbbf24', pointBorderColor: '#1e293b', pointRadius: 5, pointHoverRadius: 8, tension: 0.1, fill: true }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { backgroundColor: '#1e293b', titleColor: '#f1f5f9', bodyColor: '#94a3b8', borderColor: '#f59e0b', borderWidth: 2 } }, scales: { x: { grid: { color: 'rgba(71,85,105,0.2)' }, ticks: { color: '#94a3b8' }, title: { display: true, text: 'تعداد معاملات', color: '#cbd5e1' } }, y: { grid: { color: 'rgba(71,85,105,0.2)' }, ticks: { color: '#94a3b8', callback: v => '$' + v }, title: { display: true, text: 'رشد سرمایه ($)', color: '#cbd5e1' } } } }
    });
}

function loadOpenTrades() {
    const list = document.getElementById('openTradesList');
    if (!list) return;
    const openTrades = trades.filter(t => t.status === 'open' && t.accountId === activeAccountId);
    if (openTrades.length === 0) {
        list.innerHTML = '<div class="no-open-trades"><i class="fas fa-check-circle"></i> هیچ معامله بازی وجود ندارد</div>';
        return;
    }
    let html = '';
    openTrades.forEach(t => {
        const typeText = t.type === 'buy' ? 'لانگ' : 'شورت';
        const icon = t.type === 'buy' ? 'fa-arrow-up' : 'fa-arrow-down';
        const color = t.type === 'buy' ? '#10b981' : '#ef4444';
        html += `<div class="open-trade-item">
            <div class="open-trade-info">
                <span class="open-trade-symbol">${escapeHTML(t.symbol)}</span>
                <div class="open-trade-detail"><i class="fas ${icon}" style="color:${color}"></i><span>${typeText}</span></div>
                <div class="open-trade-detail"><i class="fas fa-calendar"></i><span>${formatPersianDate(t.date, true)}</span></div>
                <div class="open-trade-detail"><i class="fas fa-arrow-right"></i><span>${escapeHTML(t.entryPriceStr || t.entryPrice)}</span></div>
                <div class="open-trade-detail"><i class="fas fa-shield-alt"></i><span>${escapeHTML(t.stopLossStr || t.stopLoss)}</span></div>
                <div class="open-trade-detail"><i class="fas fa-bullseye"></i><span>${escapeHTML(t.takeProfitStr || t.takeProfit)}</span></div>
            </div>
            <div class="open-trade-actions">
                <button class="btn-icon" onclick="openCloseModal(${t.id})" title="بستن"><i class="fas fa-check-circle"></i></button>
            </div>
        </div>`;
    });
    list.innerHTML = html;
}

async function initialize() {
    try {
        await db.open();
        const migDone = await db.getSetting('migV4');
        if (!migDone) { await db.upgradeOldTrades(); await db.saveSetting('migV4', '1'); }
        await loadAccountsFromDB();
        await loadTradesFromDB();
        updateBalanceDisplay();
        updateTotalRisk();
        updateStats();
        updateDetailedStats();
        setInitialMonthBasedOnLastTrade();
        updateMonthlyDashboard();
        switchSection('trade-form');
        loadOpenTrades();
        setTimeout(() => { updateGrowthChart(); updateMonthlyGrowthChart(); }, 500);
        try {
            const parsedStrategies = JSON.parse((await db.getSetting('customStrategies')) || '[]');
            customStrategies = Array.isArray(parsedStrategies) ? parsedStrategies.filter(x => typeof x === 'string' && x.trim()) : [];
        } catch (e) { customStrategies = []; }
        refreshStrategyList();
        try {
            if (navigator.storage && navigator.storage.persist) {
                await navigator.storage.persist();
            }
        } catch (e) { /* ignore */ }
        await checkStorage();
        await updateLastBackupInfo();
        if (trades.length > 0) {
            const last = parseInt(await db.getSetting('lastBackupAt')) || 0;
            const days = last ? Math.floor((Date.now() - last) / 86400000) : null;
            if (days === null || days >= 7) setTimeout(() => showNotification(days === null ? 'هنوز بکاپ نگرفته‌اید.' : `${days} روز از آخرین بکاپ گذشته است.`, 'warning'), 1500);
        }
        console.log('✅ راه‌اندازی کامل شد');
    } catch (e) {
        console.error('❌ خطای راه‌اندازی:', e);
        showNotification('خطا در راه‌اندازی دیتابیس', 'error');
    }
}

async function checkStorage() {
    if (!navigator.storage || !navigator.storage.estimate) return;
    try {
        const { usage, quota } = await navigator.storage.estimate();
        if (!quota) return;
        const ratio = usage / quota;
        if (ratio > 0.85) showNotification(`⚠️ ${(ratio*100).toFixed(0)}٪ فضا پر شده. بکاپ بگیرید.`, 'error');
        else if (ratio > 0.7) showNotification(`فضا: ${(ratio*100).toFixed(0)}٪ پر شده.`, 'warning');
    } catch (e) {}
}

function setInitialMonthBasedOnLastTrade() {
    if (trades.length > 0) {
        const sorted = [...trades].sort((a, b) => new Date(getTradeRecognitionDate(b)) - new Date(getTradeRecognitionDate(a)));
        const pd = getPersianDateParts(getTradeRecognitionDate(sorted[0]));
        if (pd) { currentYear = pd.year; currentMonth = pd.month; return; }
    }
    const now = getPersianDateParts(new Date());
    currentYear = now.year;
    currentMonth = now.month;
}

async function updateLastBackupInfo() {
    const el = document.getElementById('lastBackupInfo');
    if (!el) return;
    try {
        const last = parseInt(await db.getSetting('lastBackupAt')) || 0;
        el.textContent = last ? `آخرین پشتیبان‌گیری: ${formatPersianDate(new Date(last), true)}` : 'هنوز پشتیبانی گرفته نشده است.';
    } catch (e) { el.textContent = ''; }
}

async function loadAccountsFromDB() {
    try {
        const dbAcc = await db.getAccounts();
        if (dbAcc && dbAcc.length > 0) accounts = dbAcc;
        else { accounts = [{ id: 1, name: 'حساب اصلی', balance: 0, vipLevel: 'vip0' }]; await db.saveAccounts(accounts); }
        const savedId = await db.getSetting('activeAccountId');
        activeAccountId = savedId ? parseInt(savedId) : 1;
        activeAccount = accounts.find(a => a.id === activeAccountId) || accounts[0];
        accountBalance = activeAccount ? activeAccount.balance : 0;
        initialAccountBalance = accountBalance;
        updateAccountsList();
        syncAutoFee();
    } catch (e) {
        console.error(e);
        accounts = [{ id: 1, name: 'حساب اصلی', balance: 0 }];
        activeAccountId = 1;
        activeAccount = accounts[0];
        accountBalance = 0;
        initialAccountBalance = 0;
        updateAccountsList();
    }
}

async function loadTradesFromDB() {
    try {
        trades = await db.getTradesByAccount(activeAccountId);
        loadTrades();
        loadOpenTrades();
    } catch (e) {
        console.error(e);
        trades = [];
        loadTrades();
        loadOpenTrades();
    }
}

async function saveTradeToDB(trade) {
    try {
        await db.saveTrade(trade);
        trades = await db.getTradesByAccount(activeAccountId);
        return true;
    } catch (e) {
        if (e.message.includes('فضای')) showNotification(e.message, 'error');
        else { console.error(e); showNotification('خطا در ذخیره معامله', 'error'); }
        return false;
    }
}

async function deleteTradeFromDB(tradeId) {
    try { await db.deleteTrade(tradeId); trades = await db.getTradesByAccount(activeAccountId); return true; }
    catch (e) {
        console.error(e);
        showNotification(e && e.name === 'QuotaExceededError' ? 'فضای ذخیره‌سازی کافی نیست.' : 'خطا در حذف معامله از دیتابیس.', 'error');
        return false;
    }
}

async function saveAccountsToDB() {
    try { await db.saveAccounts(accounts); }
    catch (e) { console.error('خطا در ذخیره حساب‌ها:', e); return false; }
    try { await db.saveSetting('activeAccountId', activeAccountId.toString()); }
    catch (e) { console.warn('خطا در ذخیره حساب فعال:', e); }
    return true;
}

function openImageModal(src) {
    if (src) {
        document.getElementById('fullSizeImage').src = src;
        document.getElementById('imageModal').style.display = 'flex';
        document.body.style.overflow = 'hidden';
    }
}
function closeImageModal() {
    document.getElementById('imageModal').style.display = 'none';
    document.body.style.overflow = 'auto';
}

let activeModal = null;
function toggleModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    const btn = document.getElementById(modalId.replace('Modal', 'Btn'));
    if (activeModal && activeModal !== modal) {
        activeModal.classList.remove('active');
        const ab = document.getElementById(activeModal.id.replace('Modal', 'Btn'));
        if (ab) ab.classList.remove('active');
    }
    if (modal.classList.contains('active')) {
        modal.classList.remove('active');
        if (btn) btn.classList.remove('active');
        activeModal = null;
    } else {
        modal.classList.add('active');
        if (btn) btn.classList.add('active');
        activeModal = modal;
        if (modalId === 'balanceModal') { const i = document.getElementById('newBalanceInput'); if (i) i.value = initialAccountBalance; }
        if (modalId === 'accountModal') updateAccountsList();
    }
}
function closeAllModals() {
    document.querySelectorAll('.modal-box').forEach(m => m.classList.remove('active'));
    document.querySelectorAll('.balance-btn').forEach(b => b.classList.remove('active'));
    activeModal = null;
}

const MAX_SCREENSHOT_BYTES = 25 * 1024 * 1024;

function validateScreenshotFile(file) {
    if (!file) return 'فایلی انتخاب نشده است.';
    if (file.type && !file.type.startsWith('image/')) return 'فقط فایل تصویری مجاز است.';
    if (file.size > MAX_SCREENSHOT_BYTES) return 'حجم تصویر بیش از ۲۵ مگابایت است.';
    return '';
}

function previewEntryScreenshot(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const error = validateScreenshotFile(file);
    if (error) { input.value = ''; showNotification(error, 'error'); return; }
    const token = ++entryImageToken;
    entryPendingToken = token;
    const reader = new FileReader();
    reader.onload = async e => {
        try {
            const data = await compressImage(e.target.result);
            if (token !== entryImageToken) return;
            const preview = document.getElementById('entryScreenshotPreview');
            const container = document.getElementById('entryScreenshotPreviewContainer');
            if (preview) preview.src = data;
            if (container) container.classList.add('active');
            entryScreenshotRemoved = false;
        } catch (err) {
            if (token === entryImageToken) showNotification('فایل انتخاب‌شده تصویر معتبر نیست.', 'error');
        } finally {
            if (entryPendingToken === token) entryPendingToken = null;
        }
    };
    reader.onerror = () => {
        if (entryPendingToken === token) entryPendingToken = null;
        if (token === entryImageToken) { input.value = ''; showNotification('خواندن فایل تصویر ممکن نشد.', 'error'); }
    };
    reader.readAsDataURL(file);
}

function previewCloseScreenshot(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const error = validateScreenshotFile(file);
    if (error) { input.value = ''; showNotification(error, 'error'); return; }
    const token = ++exitImageToken;
    exitPendingToken = token;
    const reader = new FileReader();
    reader.onload = async e => {
        try {
            const data = await compressImage(e.target.result);
            if (token !== exitImageToken) return;
            closeScreenshotData = data;
            exitScreenshotRemoved = false;
            const preview = document.getElementById('closeScreenshotPreview');
            if (preview) { preview.src = data; preview.classList.add('active'); }
            const remove = document.getElementById('closeScreenshotRemove');
            if (remove) remove.style.display = 'inline';
        } catch (err) {
            if (token === exitImageToken) showNotification('فایل انتخاب‌شده تصویر معتبر نیست.', 'error');
        } finally {
            if (exitPendingToken === token) exitPendingToken = null;
        }
    };
    reader.onerror = () => {
        if (exitPendingToken === token) exitPendingToken = null;
        if (token === exitImageToken) { input.value = ''; showNotification('خواندن فایل تصویر ممکن نشد.', 'error'); }
    };
    reader.readAsDataURL(file);
}

function removeEntryScreenshot() {
    entryImageToken++;
    entryPendingToken = null;
    if (editingTradeId !== null) entryScreenshotRemoved = true;
    const f = document.getElementById('entryScreenshotFile'); if (f) f.value = '';
    const p = document.getElementById('entryScreenshotPreview'); if (p) p.removeAttribute('src');
    const c = document.getElementById('entryScreenshotPreviewContainer'); if (c) c.classList.remove('active');
}

function removeCloseScreenshot() {
    exitImageToken++;
    exitPendingToken = null;
    const t = currentTradeIdForClose !== null ? trades.find(x => x.id === currentTradeIdForClose) : null;
    if (t && t.status === 'closed' && t.exitScreenshot) exitScreenshotRemoved = true;
    const f = document.getElementById('closeScreenshotFile'); if (f) f.value = '';
    const p = document.getElementById('closeScreenshotPreview'); if (p) { p.classList.remove('active'); p.removeAttribute('src'); }
    const r = document.getElementById('closeScreenshotRemove'); if (r) r.style.display = 'none';
    closeScreenshotData = null;
}

function setBalancePreset(amount) { document.getElementById('newBalanceInput').value = amount; }

function updateBalanceDisplay() {
    const eq = getEquity();
    const el = id => document.getElementById(id);
    if (el('currentBalance')) el('currentBalance').textContent = '$' + formatNumber(Math.round(eq * 100) / 100);
    if (el('currentBalanceDisplay')) el('currentBalanceDisplay').textContent = '$' + formatNumber(accountBalance);
    if (el('currentAccountName')) el('currentAccountName').textContent = activeAccount ? activeAccount.name : 'حساب اصلی';
    if (el('baseBalanceDisplay')) el('baseBalanceDisplay').textContent = 'سرمایه پایه: ' + formatCurrency(accountBalance);
    if (el('activeAccountIndicator')) el('activeAccountIndicator').textContent = `${accounts.findIndex(a => a.id === activeAccountId) + 1}/${accounts.length}`;
    const pnl = calculateTotalPnL();
    const tpnl = el('totalPnL');
    if (tpnl) { tpnl.textContent = formatSigned(pnl); tpnl.style.color = pnl >= 0 ? '#10b981' : '#ef4444'; }
}

function getEquity() { return (initialAccountBalance || 0) + calculateTotalPnL(); }

function formatCurrency(num) {
    return '$' + parseFloat(num || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function formatSigned(num) {
    const v = Math.round((Number(num) || 0) * 100) / 100;
    return (v > 0 ? '+' : (v < 0 ? '−' : '')) + formatCurrency(Math.abs(v));
}
function formatNumber(num) {
    const n = parseFloat(num);
    if (isNaN(n)) return '0';
    if (n % 1 !== 0) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 8 });
    return n.toLocaleString('en-US');
}

function updateTotalRisk() {
    const totalRisk = trades.filter(t => t.status === 'open').reduce((s, t) => s + (t.totalRiskAmount || 0), 0);
    const eq = getEquity();
    const pct = eq > 0 ? (totalRisk / eq) * 100 : 0;
    const el = document.getElementById('totalRiskPercent');
    if (el) el.textContent = pct.toFixed(2) + '%';
}

function setRiskPercent(percent) {
    document.getElementById('riskPercent').value = percent;
    calculateRisk();
}

async function updateBalance() {
    const input = document.getElementById('newBalanceInput');
    const nb = parseStrictNumber(input.value);
    if (!Number.isFinite(nb) || nb <= 0) { showNotification('لطفاً یک مبلغ معتبر برای سرمایه پایه وارد کنید.', 'error'); return; }
    const rounded = Math.round(nb * 100) / 100;
    const idx = accounts.findIndex(a => a.id === activeAccountId);
    if (idx === -1) { showNotification('حساب فعال یافت نشد.', 'error'); return; }
    accounts[idx].balance = rounded;
    activeAccount = accounts[idx];
    accountBalance = rounded;
    initialAccountBalance = rounded;
    const saved = await saveAccountsToDB();
    if (!saved) { showNotification('خطا در ذخیره سرمایه پایه.', 'error'); return; }
    updateBalanceDisplay();
    updateTotalRisk();
    updateStats();
    updateDetailedStats();
    updateGrowthChart();
    updateMonthlyGrowthChart();
    calculateRisk();
    closeAllModals();
    showNotification('سرمایه پایه به‌روزرسانی شد.', 'success');
}

function setTradeType(type) {
    document.getElementById('type').value = type;
    document.querySelectorAll('.type-btn').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.type === type)));
    calculateRisk();
}

function resetForm() {
    editingTradeId = null;
    editBaseBalance = null;
    entryScreenshotRemoved = false;
    exitScreenshotRemoved = false;
    document.getElementById('tradeForm').reset();
    setTradeType('');
    const fd = document.getElementById('feeDetails'); if (fd) fd.style.display = 'none';
    removeEntryScreenshot();
    const now = new Date();
    const off = now.getTimezoneOffset() * 60000;
    document.getElementById('date').value = new Date(now - off).toISOString().slice(0, 16);
    syncAutoFee();
}

function getAccountVip(account) { return normalizeVip(account && account.vipLevel); }

function syncAutoFee() {
    const input = document.getElementById('feePercent');
    const text = document.getElementById('feeAutoText');
    if (!input) return;
    if (editingTradeId !== null) { if (text) text.textContent = 'کارمزد ثبت‌شده حفظ می‌شود'; return; }
    const vip = getAccountVip(activeAccount);
    input.value = String(getTotalFeePercent(vip));
    if (text) {
        const e = (getFeeRate(vip, DEFAULT_ENTRY_ORDER) * 100).toFixed(3);
        const x = (getFeeRate(vip, DEFAULT_EXIT_ORDER) * 100).toFixed(3);
        text.textContent = `${vipLabel(vip)} · ورود ${e}٪ + خروج ${x}٪`;
    }
}

async function setAccountVip(accountId, vipLevel) {
    const acc = accounts.find(a => a.id === accountId);
    if (!acc) return;
    acc.vipLevel = normalizeVip(vipLevel);
    if (activeAccount && activeAccount.id === acc.id) activeAccount = acc;
    const saved = await saveAccountsToDB();
    if (!saved) { showNotification('خطا در ذخیره سطح VIP.', 'error'); return; }
    await recalculateOpenTradesForAccount(acc.id, acc.vipLevel);
    updateAccountsList();
    if (acc.id === activeAccountId) {
        trades = await db.getTradesByAccount(activeAccountId);
        loadTrades();
        loadOpenTrades();
        updateBalanceDisplay();
        updateStats();
        updateDetailedStats();
        updateTotalRisk();
        updateGrowthChart();
        updateMonthlyGrowthChart();
        updateMonthlyDashboard();
    }
    syncAutoFee();
    calculateRisk();
    showNotification(`سطح ${vipLabel(acc.vipLevel)} برای «${acc.name}» ثبت شد.`, 'success');
}

function computeRiskMetrics({ type, entryPrice, stopLoss, takeProfit, riskPercent, feePct, baseBalance }) {
    if (type !== 'buy' && type !== 'sell') return null;
    const nums = [entryPrice, stopLoss, takeProfit, riskPercent, feePct, baseBalance];
    if (!nums.every(v => typeof v === 'number' && Number.isFinite(v))) return null;
    if (entryPrice <= 0 || stopLoss <= 0 || takeProfit <= 0 || riskPercent <= 0 || riskPercent > 100) return null;
    if (feePct < 0 || baseBalance <= 0) return null;

    const totalRisk = (baseBalance * riskPercent) / 100;
    let slPts, tpPts;
    if (type === 'buy') { slPts = Math.abs(entryPrice - stopLoss); tpPts = Math.abs(takeProfit - entryPrice); }
    else { slPts = Math.abs(stopLoss - entryPrice); tpPts = Math.abs(entryPrice - takeProfit); }
    if (!(slPts > 0) || !(tpPts > 0)) return null;

    const feePerUnit = (entryPrice * feePct) / 100;
    const denom = slPts + feePerUnit;
    const posSize = denom > 0 ? totalRisk / denom : 0;
    const posValue = posSize * entryPrice;
    const totalFee = (posValue * feePct) / 100;
    const feeEntry = totalFee / 2;
    const feeExit = totalFee / 2;
    const potentialProfit = posSize * tpPts;
    const netProfit = potentialProfit - totalFee;
    const grossLoss = posSize * slPts;
    const rr = (tpPts / slPts).toFixed(2);
    return {
        totalRisk, positionSize: posSize, positionValue: posValue,
        potentialProfit, netProfit, riskRewardRatio: rr,
        feeEntry, feeExit, totalFee, grossLoss,
        netRiskRewardRatio: totalRisk > 0 ? netProfit / totalRisk : 0
    };
}

function resetRiskSummaryDisplay() {
    const setTxt = (id, val) => { const e = document.getElementById(id); if (e) e.textContent = val; };
    const fd = document.getElementById('feeDetails'); if (fd) fd.style.display = 'none';
    setTxt('riskAmount', '$0'); setTxt('potentialProfit', '$0'); setTxt('riskRewardRatio', '1:0');
}

function calculateRisk() {
    syncAutoFee();
    const v = id => (document.getElementById(id) || {}).value || '';
    const entryPrice = parseStrictNumber(String(v('entryPrice')).trim());
    const stopLoss = parseStrictNumber(String(v('stopLoss')).trim());
    const takeProfit = parseStrictNumber(String(v('takeProfit')).trim());
    const riskPercent = parseStrictNumber(String(v('riskPercent')).trim());
    const rawFeePct = parseStrictNumber(String(v('feePercent')).trim());
    // The fee field is readonly/auto-generated; an empty legacy value is treated as zero.
    const feePct = Number.isFinite(rawFeePct) && rawFeePct >= 0 ? rawFeePct : 0;
    const type = v('type');
    const base = (editingTradeId !== null && editBaseBalance != null && editBaseBalance > 0) ? editBaseBalance : getEquity();
    const r = computeRiskMetrics({ type, entryPrice, stopLoss, takeProfit, riskPercent, feePct, baseBalance: base });
    if (!r) { resetRiskSummaryDisplay(); return null; }

    const setTxt = (id, val) => { const e = document.getElementById(id); if (e) e.textContent = val; };
    setTxt('riskAmount', formatCurrency(r.totalRisk));
    setTxt('potentialProfit', formatCurrency(r.potentialProfit));
    setTxt('riskRewardRatio', '1:' + r.riskRewardRatio + ' (خالص 1:' + r.netRiskRewardRatio.toFixed(2) + ')');
    setTxt('feeEntryAmount', formatCurrency(r.feeEntry));
    setTxt('feeExitAmount', formatCurrency(r.feeExit));
    setTxt('totalFeeAmount', formatCurrency(r.totalFee));
    setTxt('grossLossAmount', formatCurrency(r.grossLoss));
    setTxt('totalLossAmount', formatCurrency(r.totalRisk));
    setTxt('netProfitAmount', formatCurrency(r.netProfit));
    const fd = document.getElementById('feeDetails'); if (fd) fd.style.display = 'block';
    return r;
}

// Fees of an existing position: its size is fixed on the exchange, only the fee rate varies.
function feesForSize(t, feePct) {
    const totalFee = (t.positionValue || 0) * feePct / 100;
    return { totalFeePercent: feePct, totalFee, feeEntry: totalFee / 2, feeExit: totalFee / 2,
        netProfit: (t.potentialProfit || 0) - totalFee };
}

// When an account's VIP level changes, re-estimate fees of its still-open trades as well.
async function recalculateOpenTradesForAccount(accountId, vipLevel) {
    try {
        const all = await db.getTradesByAccount(accountId);
        const feePct = getTotalFeePercent(normalizeVip(vipLevel), DEFAULT_ENTRY_ORDER, DEFAULT_EXIT_ORDER);
        const updated = [];
        for (const t of all) {
            if (t.status !== 'open') continue;
            Object.assign(t, feesForSize(t, feePct));
            t.totalRiskAmount = t.positionSize * Math.abs(t.entryPrice - t.stopLoss) + t.totalFee;
            updated.push(t);
        }
        if (updated.length) await db.saveTrades(updated);
    } catch (e) { console.error('خطا در به‌روزرسانی کارمزد معاملات باز:', e); }
}

document.getElementById('tradeForm').addEventListener('submit', async function(e) {
    e.preventDefault();
    if (entryPendingToken !== null) {
        showNotification('تصویر ورود در حال پردازش است؛ لطفاً چند لحظه صبر کنید.', 'warning');
        return;
    }
    syncAutoFee();

    const v = id => document.getElementById(id).value.trim();
    const symbol = document.getElementById('symbol').value.trim().toUpperCase();
    const dateStr = v('date');
    const entryPriceStr = v('entryPrice');
    const stopLossStr = v('stopLoss');
    const takeProfitStr = v('takeProfit');
    const riskPercentStr = v('riskPercent');
    const feePercentStr = v('feePercent');

    const entryPrice = parseStrictNumber(entryPriceStr);
    const stopLoss = parseStrictNumber(stopLossStr);
    const takeProfit = parseStrictNumber(takeProfitStr);
    const riskPercent = parseStrictNumber(riskPercentStr);
    const rawFeePct = parseStrictNumber(feePercentStr);
    const feePct = Number.isFinite(rawFeePct) && rawFeePct >= 0 ? rawFeePct : (editingTradeId !== null ? 0 : NaN);

    if (!symbol) { showNotification('نماد ارز دیجیتال را وارد کنید.', 'error'); return; }
    if (!dateStr || isNaN(new Date(dateStr))) { showNotification('تاریخ و ساعت معامله را وارد کنید.', 'error'); return; }
    if (![entryPrice, stopLoss, takeProfit, riskPercent, feePct].every(Number.isFinite) || entryPrice <= 0 || stopLoss <= 0 || takeProfit <= 0 || riskPercent <= 0) {
        showNotification('قیمت‌ها و درصد ریسک باید عدد معتبر و بزرگ‌تر از صفر باشند.', 'error'); return;
    }
    if (riskPercent > 100) { showNotification('درصد ریسک نمی‌تواند بیشتر از ۱۰۰ باشد.', 'error'); return; }
    const type = document.getElementById('type').value;
    if (!type) { showNotification('نوع معامله را انتخاب کنید.', 'error'); return; }
    if (type === 'buy' && stopLoss >= entryPrice) { showNotification('حد ضرر باید کمتر از ورود باشد.', 'error'); return; }
    if (type === 'sell' && stopLoss <= entryPrice) { showNotification('حد ضرر باید بیشتر از ورود باشد.', 'error'); return; }
    if (type === 'buy' && takeProfit <= entryPrice) { showNotification('حد سود باید بیشتر از ورود باشد.', 'error'); return; }
    if (type === 'sell' && takeProfit >= entryPrice) { showNotification('حد سود باید کمتر از ورود باشد.', 'error'); return; }

    const riskData = calculateRisk();
    if (!riskData) { showNotification('خطا در محاسبات ریسک؛ ورودی‌ها و سرمایه پایه را بررسی کنید.', 'error'); return; }

    const tradeUID = generateUID();
    const preview = document.getElementById('entryScreenshotPreview');
    let entryScreenshot = null, entryScreenshotName = null;
    if (preview.getAttribute('src') && preview.src.startsWith('data:image')) {
        entryScreenshot = preview.src;
        entryScreenshotName = `entry_${tradeUID}.png`;
    }

    const baseBalanceAtEntry = (editingTradeId !== null && editBaseBalance != null && editBaseBalance > 0) ? editBaseBalance : getEquity();

    const trade = {
        id: generateTradeId(),
        uid: tradeUID,
        symbol,
        date: dateStr,
        type,
        entryPrice, entryPriceStr,
        stopLoss, stopLossStr,
        takeProfit, takeProfitStr,
        riskPercent,
        totalFeePercent: feePct,
        feeEntry: riskData.feeEntry,
        feeExit: riskData.feeExit,
        totalFee: riskData.totalFee,
        baseBalanceAtEntry,
        status: 'open',
        closedPrice: null,
        closedDate: null,
        entryScreenshot, entryScreenshotName,
        exitScreenshot: null, exitScreenshotName: null,
        totalRiskAmount: riskData.totalRisk,
        positionSize: riskData.positionSize,
        positionValue: riskData.positionValue,
        potentialProfit: riskData.potentialProfit,
        netProfit: riskData.netProfit,
        riskRewardRatio: riskData.riskRewardRatio,
        strategy: document.getElementById('strategy').value.trim(),
        notes: document.getElementById('notes').value.trim(),
        accountId: activeAccountId
    };

    const isEditing = editingTradeId !== null;
    let exitFollowed = false;
    if (isEditing) {
        const orig = await db.getTradeById(editingTradeId);
        if (!orig) { showNotification('معامله اصلی یافت نشد.', 'error'); return; }
        if (orig) {
            trade.id = orig.id;
            trade.uid = orig.uid;
            trade.status = orig.status;
            trade.closedPrice = orig.closedPrice;
            if (orig.status === 'closed') {
                const cp = Number(orig.closedPrice);
                const same = (x, y) => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(y));
                if (same(cp, orig.takeProfit) && !same(trade.takeProfit, orig.takeProfit)) { trade.closedPrice = trade.takeProfit; exitFollowed = true; }
                else if (same(cp, orig.stopLoss) && !same(trade.stopLoss, orig.stopLoss)) { trade.closedPrice = trade.stopLoss; exitFollowed = true; }
            }
            const unchanged = ['type', 'entryPrice', 'stopLoss', 'riskPercent'].every(k => trade[k] === orig[k]);
            if (unchanged && orig.positionSize > 0) {
                for (const k of ['positionSize', 'positionValue', 'totalRiskAmount', 'totalFeePercent', 'totalFee', 'feeEntry', 'feeExit']) trade[k] = orig[k];
                trade.potentialProfit = orig.positionSize * Math.abs(trade.takeProfit - trade.entryPrice);
                trade.netProfit = trade.potentialProfit - (orig.totalFee || 0);
            }
            if (orig.actualFee != null) {
                trade.actualFee = orig.actualFee;
                trade.totalFee = orig.actualFee;
                trade.feeEntry = orig.actualFee / 2;
                trade.feeExit = orig.actualFee / 2;
                trade.netProfit = (riskData.potentialProfit || 0) - orig.actualFee;
            }
            trade.closedDate = orig.closedDate;
            trade.exitScreenshot = orig.exitScreenshot;
            trade.exitScreenshotName = orig.exitScreenshotName;
            trade.accountId = orig.accountId;
            if (orig.baseBalanceAtEntry != null) trade.baseBalanceAtEntry = orig.baseBalanceAtEntry;
            if (orig.status === 'closed') {
                const closedAt = new Date(orig.closedDate || orig.date);
                if (!isNaN(closedAt) && new Date(dateStr) > closedAt) {
                    showNotification('تاریخ ورود نمی‌تواند بعد از تاریخ بسته شدن معامله باشد.', 'error'); return;
                }
            }
            if (!trade.entryScreenshot) {
                if (entryScreenshotRemoved) { trade.entryScreenshot = null; trade.entryScreenshotName = null; }
                else { trade.entryScreenshot = orig.entryScreenshot; trade.entryScreenshotName = orig.entryScreenshotName; }
            }
            else { trade.entryScreenshotName = `entry_${orig.uid}.png`; }
        }
    }

    const saved = await saveTradeToDB(trade);
    if (!saved) return;
    editingTradeId = null;
    editBaseBalance = null;
    entryScreenshotRemoved = false;
    entryImageToken++;
    entryPendingToken = null;

    loadTrades();
    updateStats();
    updateDetailedStats();
    updateTotalRisk();
    loadOpenTrades();
    updateGrowthChart();
    updateMonthlyGrowthChart();
    setInitialMonthBasedOnLastTrade();
    updateMonthlyDashboard();

    this.reset();
    const now = new Date();
    const off = now.getTimezoneOffset() * 60000;
    document.getElementById('date').value = new Date(now - off).toISOString().slice(0, 16);
    setTradeType('');
    document.getElementById('feeDetails').style.display = 'none';
    syncAutoFee();
    removeEntryScreenshot();

    showNotification(isEditing ? (exitFollowed ? 'ذخیره شد؛ قیمت خروج با حد جدید به‌روز شد.' : 'ویرایش ذخیره شد.') : 'معامله ثبت شد!', 'success');
    checkStorage();
});

function loadTrades() {
    const tbody = document.getElementById('tradesTableBody');
    const noMsg = document.getElementById('noTradesMessage');
    if (!tbody) return;
    const all = trades.filter(t => t.accountId === activeAccountId);
    const filtered = applyHistoryFilters(all);
    const countEl = document.getElementById('histCount');
    if (countEl) countEl.textContent = filtered.length === all.length ? `${all.length} معامله` : `${filtered.length} از ${all.length} معامله`;

    if (filtered.length === 0) {
        tbody.innerHTML = '';
        if (noMsg) noMsg.style.display = 'block';
        return;
    }
    if (noMsg) noMsg.style.display = 'none';

    const sorted = [...filtered].sort((a, b) => new Date(b.date) - new Date(a.date));
    let html = '';
    sorted.forEach(t => {
        const pnl = calculateTradePnL(t);
        const pnlCls = pnl > 0 ? 'profit' : (pnl < 0 ? 'loss' : 'neutral');
        const pnlTxt = t.status === 'closed' ? (pnl >= 0 ? '+' : '−') + formatCurrency(Math.abs(pnl)) : 'باز';
        const typeText = t.type === 'buy' ? 'لانگ' : 'شورت';
        const statusText = t.status === 'open' ? 'باز' : 'بسته';
        const statusCls = t.status === 'open' ? 'chip chip-open' : 'chip chip-closed';
        const rowCls = t.status === 'open' ? 'row-open' : (pnl > 0 ? 'row-win' : (pnl < 0 ? 'row-loss' : 'row-flat'));
        const typeChip = `<span class="chip ${t.type === 'buy' ? 'chip-long' : 'chip-short'}">${typeText}</span>`;
        const feeTxt = t.totalFeePercent > 0 ? `${t.totalFeePercent}%` : '-';
        const dateText = formatPersianDate(t.date, true);
        const cam = t.entryScreenshot ? '<i class="fas fa-camera" style="color:#3b82f6;margin-right:5px;" title="اسکرین‌شات"></i>' : '';

        html += `<tr class="${rowCls}">
            <td data-label="ارز"><div class="crypto-badge"><i class="fas fa-coins"></i>${escapeHTML(t.symbol)} ${cam}</div></td>
            <td data-label="تاریخ">${dateText}</td>
            <td data-label="نوع">${typeChip}</td>
            <td class="price-display" data-label="ورود">${escapeHTML(t.entryPriceStr || t.entryPrice)}</td>
            <td class="price-display" data-label="حد ضرر">${escapeHTML(t.stopLossStr || t.stopLoss)}</td>
            <td class="price-display" data-label="حد سود">${escapeHTML(t.takeProfitStr || t.takeProfit)}</td>
            <td data-label="ریسک">${(t.riskPercent || 0).toFixed(2)}%</td>
            <td data-label="کارمزد">${feeTxt}</td>
            <td data-label="وضعیت"><span class="${statusCls}">${statusText}</span></td>
            <td data-label="سود/ضرر"><span class="${pnlCls}">${pnlTxt}</span></td>
            <td class="actions">
                <button type="button" class="btn-icon" onclick="showTradeDetails(${t.id})" style="background-color:rgba(14,165,233,0.1);color:#0ea5e9;border:1px solid rgba(14,165,233,0.3);" title="جزئیات" aria-label="جزئیات معامله ${escapeHTML(t.symbol)}"><i class="fas fa-eye" aria-hidden="true"></i></button>
                <button type="button" class="btn-icon" onclick="editTrade(${t.id})" style="background-color:rgba(245,158,11,0.1);color:#f59e0b;border:1px solid rgba(245,158,11,0.3);" title="ویرایش" aria-label="ویرایش معامله ${escapeHTML(t.symbol)}"><i class="fas fa-edit" aria-hidden="true"></i></button>
                ${t.status === 'closed' ? `<button type="button" class="btn-icon" onclick="openCloseModal(${t.id})" style="background-color:rgba(16,185,129,0.1);color:#10b981;border:1px solid rgba(16,185,129,0.3);" title="ویرایش خروج" aria-label="ویرایش خروج معامله ${escapeHTML(t.symbol)}"><i class="fas fa-flag-checkered" aria-hidden="true"></i></button>` : ''}
                <button type="button" class="btn-icon" onclick="deleteTrade(${t.id})" style="background-color:rgba(239,68,68,0.1);color:#ef4444;border:1px solid rgba(239,68,68,0.3);" title="حذف" aria-label="حذف معامله ${escapeHTML(t.symbol)}"><i class="fas fa-trash" aria-hidden="true"></i></button>
            </td>
        </tr>`;
    });
    tbody.innerHTML = html;
}

async function showTradeDetails(tradeId) {
    const t = trades.find(x => x.id === tradeId);
    if (!t) return;
    const modal = document.getElementById('detailsModal');
    const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };

    setTxt('detail-symbol', t.symbol);
    setTxt('detail-type', t.type === 'buy' ? 'لانگ' : 'شورت');
    setTxt('detail-date', formatPersianDate(t.date, true));
    const st = document.getElementById('detail-status');
    if (st) { st.textContent = t.status === 'open' ? 'باز' : 'بسته'; st.className = 'detail-value ' + (t.status === 'open' ? 'profit' : 'neutral'); }
    setTxt('detail-entry', t.entryPriceStr || t.entryPrice);
    setTxt('detail-sl', t.stopLossStr || t.stopLoss);
    setTxt('detail-tp', t.takeProfitStr || t.takeProfit);
    setTxt('detail-risk-percent', (t.riskPercent || 0).toFixed(2) + '%');
    setTxt('detail-risk-amount', formatCurrency(t.totalRiskAmount || 0));
    setTxt('detail-position-size', formatNumber(t.positionSize || 0));
    setTxt('detail-rr', '1:' + (t.riskRewardRatio || 0) + (t.netProfit != null && t.totalRiskAmount > 0 ? ' (خالص 1:' + (t.netProfit / t.totalRiskAmount).toFixed(2) + ')' : ''));
    setTxt('detail-fee-entry', formatCurrency(t.feeEntry || 0));
    setTxt('detail-fee-exit', formatCurrency(t.feeExit || 0));
    setTxt('detail-total-fee', formatCurrency(t.totalFee || 0));

    const eImg = document.getElementById('detail-screenshot-entry');
    const ePh = document.getElementById('detail-screenshot-entry-placeholder');
    const xImg = document.getElementById('detail-screenshot-exit');
    const xPh = document.getElementById('detail-screenshot-exit-placeholder');

    if (t.entryScreenshot) { eImg.src = t.entryScreenshot; eImg.style.display = 'inline'; ePh.style.display = 'none'; }
    else { eImg.style.display = 'none'; ePh.style.display = 'block'; }
    if (t.exitScreenshot) { xImg.src = t.exitScreenshot; xImg.style.display = 'inline'; xPh.style.display = 'none'; }
    else { xImg.style.display = 'none'; xPh.style.display = 'block'; }

    const jr = document.getElementById('detail-journal-section');
    const items = [['استراتژی', t.strategy], ['یادداشت', t.notes]].filter(i => i[1]);
    jr.style.display = items.length ? 'block' : 'none';
    jr.innerHTML = items.length ? '<div class="detail-section-title"><i class="fas fa-book"></i> ژورنال</div><div class="details-grid">' + items.map(([l, v]) => `<div class="detail-item"><span class="detail-label">${l}</span><div class="detail-value">${escapeHTML(v)}</div></div>`).join('') + '</div>' : '';

    if (t.status === 'closed') {
        document.getElementById('detail-closed-price-container').style.display = 'block';
        document.getElementById('detail-result-section').style.display = 'block';
        setTxt('detail-closed-price', t.closedPrice || '0');
        const pnl = calculateTradePnL(t);
        const pe = document.getElementById('detail-net-pnl');
        pe.textContent = (pnl >= 0 ? '+' : '−') + formatCurrency(Math.abs(pnl));
        pe.style.color = pnl >= 0 ? '#10b981' : '#ef4444';
        const diff = t.type === 'buy' ? t.closedPrice - t.entryPrice : t.entryPrice - t.closedPrice;
        const gross = t.positionSize * diff;
        const gp = document.getElementById('detail-gross-pnl');
        gp.textContent = formatSigned(gross);
        gp.style.color = gross >= 0 ? '#10b981' : '#ef4444';
        setTxt('detail-fee-deducted', formatCurrency(t.totalFee || 0));
        if (t.closedDate) setTxt('detail-closed-date', formatPersianDate(t.closedDate, true));
    } else {
        document.getElementById('detail-closed-price-container').style.display = 'none';
        document.getElementById('detail-result-section').style.display = 'none';
    }

    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
}

function closeDetailsModal() {
    document.getElementById('detailsModal').style.display = 'none';
    document.body.style.overflow = 'auto';
}

function openCloseModal(tradeId) {
    currentTradeIdForClose = tradeId;
    const t = trades.find(x => x.id === tradeId);
    document.getElementById('closePriceInput').value = t && t.status === 'closed' ? t.closedPrice : '';
    document.getElementById('closeFeeInput').value = t && t.actualFee != null ? t.actualFee : '';
    const dateInput = document.getElementById('closeDateInput');
    if (dateInput) dateInput.value = (t && t.status === 'closed' && t.closedDate) ? toLocalDateTimeValue(t.closedDate) : toLocalDateTimeValue(new Date());
    exitImageToken++;
    exitPendingToken = null;
    closeScreenshotData = null;
    exitScreenshotRemoved = false;
    const fileInput = document.getElementById('closeScreenshotFile'); if (fileInput) fileInput.value = '';
    const preview = document.getElementById('closeScreenshotPreview');
    const remove = document.getElementById('closeScreenshotRemove');
    if (t && t.exitScreenshot) {
        preview.src = t.exitScreenshot;
        preview.classList.add('active');
        remove.style.display = 'inline';
    } else {
        preview.classList.remove('active');
        preview.removeAttribute('src');
        remove.style.display = 'none';
    }
    document.getElementById('closeTradeModal').style.display = 'flex';
    document.body.style.overflow = 'hidden';
}

function closeCloseModal() {
    document.getElementById('closeTradeModal').style.display = 'none';
    document.body.style.overflow = 'auto';
    currentTradeIdForClose = null;
    closeScreenshotData = null;
    exitScreenshotRemoved = false;
    exitImageToken++;
    exitPendingToken = null;
}

async function confirmCloseTrade() {
    if (exitPendingToken !== null) { showNotification('تصویر خروج در حال پردازش است؛ لطفاً چند لحظه صبر کنید.', 'warning'); return; }
    const cpStr = document.getElementById('closePriceInput').value.trim();
    const cp = parseStrictNumber(cpStr);
    if (!Number.isFinite(cp) || cp <= 0) { showNotification('قیمت بسته شدن معتبر وارد کنید.', 'error'); return; }
    if (!currentTradeIdForClose) return;
    const idx = trades.findIndex(t => t.id === currentTradeIdForClose);
    if (idx === -1) return;
    const t = trades[idx];
    const wasOpen = t.status === 'open';

    const dateValue = (document.getElementById('closeDateInput') || {}).value || '';
    let closedDate;
    if (dateValue) {
        const d = new Date(dateValue);
        if (isNaN(d)) { showNotification('تاریخ بسته شدن معتبر نیست.', 'error'); return; }
        closedDate = d.toISOString();
    } else {
        closedDate = (!wasOpen && t.closedDate) ? t.closedDate : new Date().toISOString();
    }
    if (new Date(t.date) > new Date(closedDate)) {
        showNotification('تاریخ بسته شدن نمی‌تواند قبل از تاریخ ورود باشد.', 'error');
        return;
    }

    const feeStr = document.getElementById('closeFeeInput').value.trim();
    let actualFee = null;
    if (feeStr !== '') {
        const f = parseStrictNumber(feeStr);
        if (!Number.isFinite(f) || f < 0) { showNotification('کارمزد واردشده معتبر نیست؛ یک عدد مثبت یا صفر وارد کنید.', 'error'); return; }
        actualFee = f;
    }

    // Work on a copy so a failed save never leaves the in-memory list in a half-updated state.
    const updated = { ...t, status: 'closed', closedPrice: cp, closedDate };
    if (actualFee !== null) {
        updated.totalFee = actualFee;
        updated.feeEntry = actualFee / 2;
        updated.feeExit = actualFee / 2;
        updated.actualFee = actualFee;
        updated.netProfit = (Number(updated.potentialProfit) || 0) - actualFee;
    } else if (updated.actualFee != null) {
        delete updated.actualFee;
        Object.assign(updated, feesForSize(updated, updated.totalFeePercent || 0));
    }
    if (closeScreenshotData) {
        updated.exitScreenshot = closeScreenshotData;
        updated.exitScreenshotName = `exit_${t.uid}.png`;
    } else if (exitScreenshotRemoved) {
        updated.exitScreenshot = null;
        updated.exitScreenshotName = null;
    }

    const ok = await saveTradeToDB(updated);
    if (!ok) { showNotification('خطا در ذخیره‌ی بستن معامله.', 'error'); return; }
    loadTrades();
    updateStats();
    updateDetailedStats();
    updateTotalRisk();
    setInitialMonthBasedOnLastTrade();
    updateMonthlyDashboard();
    loadOpenTrades();
    updateGrowthChart();
    updateMonthlyGrowthChart();
    closeCloseModal();

    const diff = updated.type === 'buy' ? cp - updated.entryPrice : updated.entryPrice - cp;
    const pnl = diff * updated.positionSize - (updated.totalFee || 0);
    showNotification(`بسته شد. ${pnl >= 0 ? 'سود' : 'ضرر'}: ${formatCurrency(Math.abs(pnl))}`, pnl >= 0 ? 'success' : 'warning');
    checkStorage();
}

function calculateTradePnL(t) {
    if (t.status !== 'closed' || !t.closedPrice) return 0;
    const diff = t.type === 'buy' ? t.closedPrice - t.entryPrice : t.entryPrice - t.closedPrice;
    return t.positionSize * diff - (t.totalFee || 0);
}
function calculateTotalPnL() { return trades.reduce((s, t) => s + calculateTradePnL(t), 0); }
function calculateTotalProfit() { return trades.reduce((s, t) => { const p = calculateTradePnL(t); return s + (p > 0 ? p : 0); }, 0); }
function calculateTotalLoss() { return trades.reduce((s, t) => { const p = calculateTradePnL(t); return s + (p < 0 ? Math.abs(p) : 0); }, 0); }
function calculateTotalFees() { return trades.filter(t => t.status === 'closed').reduce((s, t) => s + (t.totalFee || 0), 0); }

function updateStats() {
    updateBalanceDisplay();
    renderAdvancedStats();
    refreshStrategyList();
    if (trades.length === 0) { resetStats(); return; }
    const closed = trades.filter(t => t.status === 'closed');
    const open = trades.filter(t => t.status === 'open');
    let profitable = 0, maxP = 0, maxL = 0;
    closed.forEach(t => { const p = calculateTradePnL(t); if (p > 0) { profitable++; if (p > maxP) maxP = p; } else if (p < maxL) maxL = p; });
    const winRate = closed.length > 0 ? (profitable / closed.length) * 100 : 0;
    document.getElementById('totalTrades').textContent = trades.length;
    document.getElementById('openTrades').textContent = open.length;
    document.getElementById('totalProfit').textContent = formatCurrency(calculateTotalProfit());
    document.getElementById('totalLoss').textContent = formatCurrency(calculateTotalLoss());
    document.getElementById('totalFees').textContent = formatCurrency(calculateTotalFees());
    document.getElementById('winRate').textContent = winRate.toFixed(1) + '%';
    document.getElementById('maxProfit').textContent = '+' + formatCurrency(Math.abs(maxP));
    document.getElementById('maxLoss').textContent = formatCurrency(Math.abs(maxL));
}

function resetStats() {
    const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    setTxt('totalTrades', '0'); setTxt('openTrades', '0');
    setTxt('totalProfit', '$0.00'); setTxt('totalLoss', '$0.00'); setTxt('totalFees', '$0.00');
    setTxt('winRate', '0%'); setTxt('maxProfit', '$0.00'); setTxt('maxLoss', '$0.00');
}

async function editTrade(id) {
    const t = trades.find(x => x.id === id);
    if (!t) return;
    document.getElementById('symbol').value = t.symbol;
    document.getElementById('date').value = t.date;
    setTradeType(t.type);
    document.getElementById('entryPrice').value = t.entryPriceStr || t.entryPrice;
    document.getElementById('stopLoss').value = t.stopLossStr || t.stopLoss;
    document.getElementById('takeProfit').value = t.takeProfitStr || t.takeProfit;
    document.getElementById('riskPercent').value = t.riskPercent;
    document.getElementById('feePercent').value = t.totalFeePercent ?? '';
    refreshStrategyList(t.strategy || '');
    document.getElementById('notes').value = t.notes || '';

    if (t.baseBalanceAtEntry != null && t.baseBalanceAtEntry > 0) editBaseBalance = t.baseBalanceAtEntry;
    else if (t.riskPercent > 0 && t.totalRiskAmount > 0) editBaseBalance = t.totalRiskAmount * 100 / t.riskPercent;
    else editBaseBalance = null;
    editingTradeId = id;
    entryImageToken++;
    entryPendingToken = null;
    entryScreenshotRemoved = false;

    if (t.entryScreenshot) {
        document.getElementById('entryScreenshotPreview').src = t.entryScreenshot;
        document.getElementById('entryScreenshotPreviewContainer').classList.add('active');
    } else {
        removeEntryScreenshot();
        entryScreenshotRemoved = false;
    }

    calculateRisk();
    showNotification('در حال ویرایش. با ثبت، تغییرات ذخیره می‌شود.', 'info');
    switchSection('trade-form');
    loadOpenTrades();
}

async function deleteTrade(id) {
    if (!confirm('از حذف این معامله اطمینان دارید؟')) return;
    const ok = await deleteTradeFromDB(id);
    if (!ok) return;
    if (editingTradeId === id) resetForm();
    loadTrades();
    updateStats();
    updateDetailedStats();
    updateTotalRisk();
    loadOpenTrades();
    updateGrowthChart();
    updateMonthlyGrowthChart();
    setInitialMonthBasedOnLastTrade();
    updateMonthlyDashboard();
    showNotification('حذف شد.', 'warning');
}

function updateAccountsList() {
    const c = document.getElementById('accountsListContainer');
    if (!c) return;
    if (!accounts || accounts.length === 0) { c.innerHTML = '<div class="account-item" style="justify-content:center;">حسابی وجود ندارد</div>'; return; }
    c.innerHTML = accounts.map(a => {
        const isActive = a.id === activeAccountId;
        return `<div class="account-item ${isActive ? 'active-account' : ''}">
            <div class="account-info">
                <div class="account-name">${escapeHTML(a.name)}</div>
                <div class="account-balance">${formatCurrency(a.balance)}</div>
                ${isActive ? '<div class="active-badge">فعال</div>' : ''}
            </div>
            <div class="account-vip">
                <select class="account-vip-select" onchange="setAccountVip(${a.id}, this.value)" title="VIP" aria-label="سطح VIP حساب ${escapeHTML(a.name)}">${vipOptionsHTML(a.vipLevel)}</select>
            </div>
            <div class="account-actions">
                <button type="button" class="account-action-btn" onclick="switchAccount(${a.id})" ${isActive ? 'disabled' : ''} title="فعال کردن حساب" aria-label="فعال کردن حساب ${escapeHTML(a.name)}"><i class="fas fa-check-circle" aria-hidden="true"></i></button>
                <button type="button" class="account-action-btn delete" onclick="deleteAccount(${a.id})" ${a.id === 1 ? 'disabled' : ''} title="حذف حساب" aria-label="حذف حساب ${escapeHTML(a.name)}"><i class="fas fa-trash" aria-hidden="true"></i></button>
            </div>
        </div>`;
    }).join('');
}

async function addNewAccount() {
    const name = document.getElementById('newAccountName').value.trim();
    const balance = parseStrictNumber(document.getElementById('newAccountBalance').value);
    const vip = normalizeVip(document.getElementById('newAccountVip').value);
    if (!name) { showNotification('نام حساب را وارد کنید.', 'error'); return; }
    if (!Number.isFinite(balance) || balance <= 0) { showNotification('سرمایه پایه اولیه معتبر وارد کنید.', 'error'); return; }
    if (accounts.find(a => a.name.toLowerCase() === name.toLowerCase())) { showNotification('این نام قبلاً وجود دارد.', 'error'); return; }
    const newId = Date.now();   // unique across synced devices
    accounts.push({ id: newId, name, balance: Math.round(balance * 100) / 100, vipLevel: vip });
    const saved = await saveAccountsToDB();
    if (!saved) { accounts = accounts.filter(a => a.id !== newId); showNotification('خطا در ذخیره حساب جدید.', 'error'); return; }
    document.getElementById('newAccountName').value = '';
    document.getElementById('newAccountBalance').value = '';
    updateAccountsList();
    showNotification('حساب اضافه شد.', 'success');
}

async function deleteAccount(accountId) {
    if (accountId === 1) { showNotification('حساب اصلی حذف نمی‌شود.', 'error'); return; }
    if (accounts.length <= 1) { showNotification('حداقل یک حساب لازم است.', 'error'); return; }
    if (!confirm('حذف این حساب و تمام معاملاتش؟')) return;
    try {
        const accTrades = await db.getTradesByAccount(accountId);
        if (accTrades.length > 0) await db.deleteTrades(accTrades.map(t => t.id));
        await db.deleteAccount(accountId);
        accounts = accounts.filter(a => a.id !== accountId);
        if (accountId === activeAccountId) {
            activeAccountId = 1;
            activeAccount = accounts.find(a => a.id === 1);
            accountBalance = activeAccount ? activeAccount.balance : 0;
            initialAccountBalance = accountBalance;
            resetForm();
        }
        trades = await db.getTradesByAccount(activeAccountId);
        await saveAccountsToDB();
        syncAutoFee();
        calculateRisk();
        updateBalanceDisplay();
        updateAccountsList();
        loadTrades();
        loadOpenTrades();
        updateStats();
        updateDetailedStats();
        updateTotalRisk();
        updateGrowthChart();
        updateMonthlyGrowthChart();
        setInitialMonthBasedOnLastTrade();
        updateMonthlyDashboard();
        showNotification('حساب حذف شد.', 'warning');
    } catch (e) {
        console.error(e);
        showNotification('خطا در حذف حساب.', 'error');
    }
}

async function switchAccount(accountId) {
    const newAcc = accounts.find(a => a.id === accountId);
    if (!newAcc) { showNotification('حساب یافت نشد.', 'error'); return; }
    activeAccountId = accountId;
    activeAccount = newAcc;
    accountBalance = newAcc.balance;
    initialAccountBalance = accountBalance;
    try { await db.saveSetting('activeAccountId', activeAccountId.toString()); }
    catch (e) { console.warn('خطا در ذخیره حساب فعال:', e); }
    trades = await db.getTradesByAccount(activeAccountId);
    resetForm();
    updateBalanceDisplay();
    updateAccountsList();
    loadTrades();
    loadOpenTrades();
    updateStats();
    updateDetailedStats();
    updateTotalRisk();
    updateGrowthChart();
    updateMonthlyGrowthChart();
    setInitialMonthBasedOnLastTrade();
    updateMonthlyDashboard();
    calculateRisk();
    showNotification(`«${newAcc.name}» فعال شد.`, 'success');
    closeAllModals();
}

function changeMonth(dir) {
    let m = currentMonth + dir, y = currentYear;
    if (m > 12) { m = 1; y++; } else if (m < 1) { m = 12; y--; }
    currentYear = y; currentMonth = m;
    updateMonthlyDashboard();
    updateMonthlyGrowthChart();
}

function updateMonthlyDashboard() {
    const md = document.getElementById('currentMonthDisplay');
    if (!md) return;
    md.textContent = persianMonths[currentMonth - 1] + ' ' + currentYear;
    const now = getPersianDateParts(new Date());
    const nextBtn = document.getElementById('nextMonthBtn');
    if (nextBtn) nextBtn.disabled = !!(now && currentYear === now.year && currentMonth === now.month);

    // Realized results are attributed to the month of closing (closedDate);
    // still-open trades are listed in the month they were opened.
    const inCurrentMonth = (t, dateValue) => {
        const pd = getPersianDateParts(dateValue);
        return pd && pd.year === currentYear && pd.month === currentMonth;
    };
    const closedThisMonth = trades.filter(t => t.accountId === activeAccountId && t.status === 'closed' && inCurrentMonth(t, getTradeRecognitionDate(t)));
    const openedAndOpenThisMonth = trades.filter(t => t.accountId === activeAccountId && t.status === 'open' && inCurrentMonth(t, t.date));
    const monthly = [...closedThisMonth, ...openedAndOpenThisMonth];
    document.getElementById('monthlyTradeCount').textContent = monthly.length;
    let totalPnL = 0, prof = 0, loss = 0;
    closedThisMonth.forEach(t => {
        const p = calculateTradePnL(t);
        totalPnL += p;
        if (p > 0) prof++; else if (p < 0) loss++;
    });
    const tp = document.getElementById('monthlyTotalPnL');
    tp.textContent = formatSigned(totalPnL);
    tp.style.color = totalPnL >= 0 ? '#10b981' : '#ef4444';
    document.getElementById('monthlyProfitable').textContent = prof;
    document.getElementById('monthlyLoss').textContent = loss;

    const tbody = document.getElementById('monthlyTradesBody');
    if (monthly.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="no-trades-month"><i class="fas fa-chart-line" style="font-size:2rem;margin-bottom:15px;display:block;"></i>معامله‌ای در این ماه نیست</td></tr>`;
        return;
    }
    const sorted = [...monthly].sort((a, b) => new Date(getTradeRecognitionDate(b)) - new Date(getTradeRecognitionDate(a)));
    tbody.innerHTML = sorted.map(t => {
        let pnlTxt = 'باز', pnlCls = 'neutral';
        if (t.status === 'closed') {
            const p = calculateTradePnL(t);
            pnlTxt = (p >= 0 ? '+' : '−') + formatCurrency(Math.abs(p));
            pnlCls = p > 0 ? 'profit' : (p < 0 ? 'loss' : 'neutral');
        }
        return `<tr onclick="showTradeDetails(${t.id})">
            <td data-label="تاریخ" title="${t.status === 'closed' ? 'تاریخ بسته شدن' : 'تاریخ ورود'}">${formatPersianDate(getTradeRecognitionDate(t), true)}</td>
            <td data-label="ارز"><span class="crypto-badge" style="font-size:0.8rem;">${escapeHTML(t.symbol)}</span></td>
            <td data-label="نوع">${t.type === 'buy' ? 'لانگ' : 'شورت'}</td>
            <td class="price-display" data-label="ورود">${escapeHTML(t.entryPriceStr || t.entryPrice)}</td>
            <td class="price-display" data-label="خروج">${t.status === 'closed' ? escapeHTML(t.closedPrice) : '-'}</td>
            <td data-label="سود/ضرر"><span class="${pnlCls}">${pnlTxt}</span></td>
            <td data-label="وضعیت"><span class="${t.status === 'open' ? 'profit' : 'neutral'}">${t.status === 'open' ? 'باز' : 'بسته'}</span></td>
        </tr>`;
    }).join('');
}

function showProgress(message, percent = 0) {
    const p = document.getElementById('backupProgress');
    if (!p) return;
    p.classList.add('active');
    const overlay = document.getElementById('progressOverlay');
    if (overlay) { overlay.classList.add('active'); overlay.setAttribute('aria-hidden', 'false'); }
    const bar = document.getElementById('progressBar'); if (bar) bar.style.width = percent + '%';
    const txt = document.getElementById('progressText'); if (txt) txt.textContent = message;
    const st = document.getElementById('progressStatus'); if (st) st.textContent = percent + '%';
    const c = document.getElementById('cancelImportBtn'); if (c) c.style.display = 'inline-block';
}
function hideProgress() {
    const p = document.getElementById('backupProgress'); if (p) p.classList.remove('active');
    const overlay = document.getElementById('progressOverlay');
    if (overlay) { overlay.classList.remove('active'); overlay.setAttribute('aria-hidden', 'true'); }
    const c = document.getElementById('cancelImportBtn'); if (c) c.style.display = 'none';
}
function cancelImport() { isImportCancelled = true; hideProgress(); showNotification('لغو شد', 'warning'); }

async function exportData() {
    try {
        showProgress('آماده‌سازی...', 10);
        const backupData = await db.backup();
        showProgress('ایجاد ZIP...', 30);
        if (typeof JSZip === 'undefined') throw new Error('کتابخانه ساخت فایل ZIP بارگذاری نشده است.');
        const zip = new JSZip();
        const exportTrades = backupData.trades.map(t => ({ ...t, entryScreenshot: t.entryScreenshotName || null, exitScreenshot: t.exitScreenshotName || null }));
        zip.file('data.json', JSON.stringify({ ...backupData, trades: exportTrades }, null, 2));
        showProgress('پردازش تصاویر...', 50);
        const imgFolder = zip.folder('images');
        let count = 0, processed = 0;
        backupData.trades.forEach(t => { if (t.entryScreenshot) count++; if (t.exitScreenshot) count++; });
        for (const t of backupData.trades) {
            if (isImportCancelled) { showNotification('لغو شد', 'warning'); hideProgress(); return; }
            if (t.entryScreenshot && t.entryScreenshotName) {
                imgFolder.file(t.entryScreenshotName, t.entryScreenshot.split(',')[1], { base64: true });
                processed++;
                showProgress(`تصویر ${processed}/${count}...`, 50 + Math.floor((processed / Math.max(1, count)) * 40));
            }
            if (t.exitScreenshot && t.exitScreenshotName) {
                imgFolder.file(t.exitScreenshotName, t.exitScreenshot.split(',')[1], { base64: true });
                processed++;
                showProgress(`تصویر ${processed}/${count}...`, 50 + Math.floor((processed / Math.max(1, count)) * 40));
            }
        }
        showProgress('نهایی‌سازی...', 90);
        const now = new Date();
        const pd = new Intl.DateTimeFormat('fa-IR', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(now).replace(/\//g, '-');
        const fileName = `crypto-journal-${pd}.zip`;
        const content = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
        if (isImportCancelled) { hideProgress(); return; }
        showProgress('دانلود...', 100);
        const markSaved = async () => { await db.saveSetting('lastBackupAt', String(Date.now())); await updateLastBackupInfo(); };

        if (window.navigator.standalone && navigator.canShare) {
            const file = new File([content], fileName, { type: 'application/zip' });
            if (navigator.canShare({ files: [file] })) {
                hideProgress();
                showShareButton(file, markSaved);
                return;
            }
        }
        const url = URL.createObjectURL(content);
        const link = document.createElement('a');
        link.href = url; link.download = fileName;
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        await markSaved();
        setTimeout(hideProgress, 2000);
        showNotification('دانلود شد.', 'success');
    } catch (e) {
        console.error(e); hideProgress(); showNotification('خطا: ' + e.message, 'error');
    } finally { isImportCancelled = false; }
}

// iOS home-screen apps only allow the share sheet directly from a tap,
// so once the ZIP is ready we ask for one more tap.
function showShareButton(file, onSaved) {
    const old = document.getElementById('shareBackupOverlay'); if (old) old.remove();
    const wrap = document.createElement('div');
    wrap.id = 'shareBackupOverlay';
    Object.assign(wrap.style, { position: 'fixed', inset: '0', zIndex: '10001', background: 'rgba(0,0,0,0.75)', display: 'flex', flexDirection: 'column', gap: '12px', alignItems: 'center', justifyContent: 'center', padding: '24px' });
    const make = (text, cls) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'modal-btn ' + cls; b.textContent = text; b.style.flex = 'none'; b.style.minWidth = '220px'; wrap.appendChild(b); return b; };
    make('ذخیره فایل بکاپ', 'modal-btn-primary').onclick = async () => {
        try {
            await navigator.share({ files: [file] });
            wrap.remove();
            await onSaved();
            showNotification('بکاپ ذخیره شد.', 'success');
        } catch (e) {
            if (!e || e.name !== 'AbortError') showNotification('اشتراک‌گذاری ممکن نشد.', 'error');
        }
    };
    make('انصراف', 'modal-btn-secondary').onclick = () => wrap.remove();
    document.body.appendChild(wrap);
}

// ---------- Backup import: validation & sanitizing ----------
const MAX_IMPORT_BYTES = 2 * 1024 * 1024 * 1024;          // maximum ZIP file size
const MAX_IMPORTED_IMAGES = 30000;                     // maximum number of images inside the ZIP
const MAX_IMPORTED_IMAGE_CHARS = 2 * 1024 * 1024 * 1024;  // approximate decompressed images budget (base64 chars)
const ALLOWED_IMPORT_SETTINGS = ['customStrategies', 'lastBackupAt', 'migV4'];

function importValidationError(message) {
    const err = new Error(message);
    err.isImportValidation = true;
    return err;
}

function sanitizeBackupAccounts(list) {
    if (!Array.isArray(list) || list.length === 0) throw importValidationError('فایل پشتیبان معتبر نیست: هیچ حسابی در آن وجود ندارد.');
    if (list.length > 200) throw importValidationError('تعداد حساب‌های فایل پشتیبان غیرعادی است.');
    const out = [];
    const used = new Set();
    let nextId = 1;
    for (const a of list) {
        if (!a || typeof a !== 'object') continue;
        let id = Number(a.id);
        if (!Number.isFinite(id) || id <= 0 || !Number.isInteger(id) || used.has(id)) {
            while (used.has(nextId)) nextId++;
            id = nextId;
        }
        used.add(id);
        let name = typeof a.name === 'string' ? a.name.trim().slice(0, 80) : '';
        if (!name) name = `حساب ${out.length + 1}`;
        let balance = Number(a.balance);
        if (!Number.isFinite(balance) || balance < 0) balance = 0;
        balance = Math.round(balance * 100) / 100;
        out.push({ id, name, balance, vipLevel: normalizeVip(a.vipLevel) });
    }
    if (out.length === 0) throw importValidationError('فایل پشتیبان معتبر نیست: حساب معتبری در آن یافت نشد.');
    return out;
}

function sanitizeImportedTrades(rawTrades, cleanAccounts, imagesMap) {
    if (!Array.isArray(rawTrades)) throw importValidationError('فایل پشتیبان معتبر نیست: بخش معاملات آسیب دیده است.');
    if (rawTrades.length > 200000) throw importValidationError('تعداد معاملات فایل پشتیبان غیرعادی است.');
    const validIds = new Set(cleanAccounts.map(a => a.id));
    const fallbackId = cleanAccounts[0].id;
    const usedIds = new Set();
    const usedUids = new Set();
    const out = [];
    let skipped = 0;
    const toFinite = v => {
        if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
        if (typeof v === 'string' && v.trim() !== '') { const n = Number(normalizeDigits(v).trim()); return Number.isFinite(n) ? n : NaN; }
        return NaN;
    };
    const sanitizeShot = (raw, ref, kind, uid) => {
        if (typeof ref !== 'string' || !ref) return { data: null, name: null };
        if (ref.startsWith('data:image/')) {
            // Very old backups may have embedded data URLs. Only accept image data URLs.
            if (/^data:image\/(png|jpeg|jpg|webp|gif|bmp);base64,/i.test(ref)) return { data: ref, name: `${kind}_${uid}.png` };
            return { data: null, name: null };
        }
        const fn = ref.split('/').pop();
        if (fn && imagesMap.has(fn)) return { data: imagesMap.get(fn), name: fn };
        return { data: null, name: null };
    };

    for (const raw of rawTrades) {
        if (!raw || typeof raw !== 'object') { skipped++; continue; }
        const type = raw.type === 'buy' || raw.type === 'sell' ? raw.type : null;
        const symbol = typeof raw.symbol === 'string' ? raw.symbol.trim().toUpperCase().slice(0, 40) : '';
        const date = typeof raw.date === 'string' ? raw.date : '';
        const entryPrice = toFinite(raw.entryPrice);
        const stopLoss = toFinite(raw.stopLoss);
        const takeProfit = toFinite(raw.takeProfit);
        const riskPercent = toFinite(raw.riskPercent);
        if (!type || !symbol || !date || isNaN(new Date(date))) { skipped++; continue; }
        if (![entryPrice, stopLoss, takeProfit, riskPercent].every(Number.isFinite) || entryPrice <= 0 || stopLoss <= 0 || takeProfit <= 0 || riskPercent <= 0 || riskPercent > 100) { skipped++; continue; }

        let id = toFinite(raw.id);
        if (!Number.isFinite(id) || id <= 0) id = generateTradeId();
        if (usedIds.has(id)) { do { id = generateTradeId(); } while (usedIds.has(id)); }
        usedIds.add(id);

        let uid = typeof raw.uid === 'string' ? raw.uid.trim() : '';
        if (!uid || uid.length > 160 || usedUids.has(uid)) { uid = generateUID(); }
        usedUids.add(uid);

        const rawAccountId = toFinite(raw.accountId);
        const t = {
            id, uid, type, symbol, date, entryPrice, stopLoss, takeProfit, riskPercent,
            accountId: validIds.has(rawAccountId) ? rawAccountId : fallbackId,
            entryPriceStr: typeof raw.entryPriceStr === 'string' && raw.entryPriceStr.trim() ? raw.entryPriceStr.trim().slice(0, 60) : String(entryPrice),
            stopLossStr: typeof raw.stopLossStr === 'string' && raw.stopLossStr.trim() ? raw.stopLossStr.trim().slice(0, 60) : String(stopLoss),
            takeProfitStr: typeof raw.takeProfitStr === 'string' && raw.takeProfitStr.trim() ? raw.takeProfitStr.trim().slice(0, 60) : String(takeProfit),
            strategy: typeof raw.strategy === 'string' ? raw.strategy.trim().slice(0, 120) : '',
            notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 20000) : ''
        };
        const numericKeys = ['totalFeePercent', 'feeEntry', 'feeExit', 'totalFee', 'totalRiskAmount', 'positionSize', 'positionValue', 'potentialProfit', 'netProfit', 'baseBalanceAtEntry', 'closedPrice', 'actualFee'];
        for (const k of numericKeys) {
            if (raw[k] != null && raw[k] !== '') { const v = toFinite(raw[k]); if (Number.isFinite(v)) t[k] = v; }
        }
        if (!(t.totalFeePercent >= 0)) t.totalFeePercent = 0;
        if (!(t.totalFee >= 0)) t.totalFee = 0;
        if (!(t.feeEntry >= 0)) t.feeEntry = t.totalFee / 2;
        if (!(t.feeExit >= 0)) t.feeExit = t.totalFee / 2;
        if (!(t.totalRiskAmount >= 0)) t.totalRiskAmount = 0;
        if (!(t.positionSize >= 0)) t.positionSize = 0;
        if (!(t.positionValue >= 0)) t.positionValue = 0;
        if (!Number.isFinite(t.potentialProfit)) t.potentialProfit = 0;
        if (!Number.isFinite(t.netProfit)) t.netProfit = 0;
        if (!(t.baseBalanceAtEntry > 0)) {
            t.baseBalanceAtEntry = (t.riskPercent > 0 && t.totalRiskAmount > 0) ? t.totalRiskAmount * 100 / t.riskPercent : 0;
        }
        t.riskRewardRatio = (typeof raw.riskRewardRatio === 'string' || typeof raw.riskRewardRatio === 'number') ? String(raw.riskRewardRatio).slice(0, 20) : '0';

        t.status = raw.status === 'closed' ? 'closed' : 'open';
        if (t.status === 'closed') {
            if (!Number.isFinite(t.closedPrice) || t.closedPrice <= 0) { skipped++; continue; }
            const cd = typeof raw.closedDate === 'string' && raw.closedDate && !isNaN(new Date(raw.closedDate)) ? new Date(raw.closedDate).toISOString() : new Date(date).toISOString();
            t.closedDate = cd;
        } else {
            t.closedPrice = null;
            t.closedDate = null;
            delete t.actualFee;
        }

        const entryShot = sanitizeShot(raw, typeof raw.entryScreenshot === 'string' ? raw.entryScreenshot.trim() : '', 'entry', uid);
        t.entryScreenshot = entryShot.data;
        t.entryScreenshotName = entryShot.name;
        const exitShot = sanitizeShot(raw, typeof raw.exitScreenshot === 'string' ? raw.exitScreenshot.trim() : '', 'exit', uid);
        t.exitScreenshot = exitShot.data;
        t.exitScreenshotName = exitShot.name;
        // Never trust filename fields coming from the JSON for the stored names.
        out.push(t);
    }
    return { trades: out, skipped };
}

async function importData() {
    const fileInput = document.getElementById('backupFile');
    const file = fileInput.files[0];
    if (!file) { showNotification('فایل ZIP انتخاب کنید.', 'error'); return; }
    if (file.size > MAX_IMPORT_BYTES) { showNotification('حجم فایل بیش از حد مجاز (۲ گیگابایت) است.', 'error'); fileInput.value = ''; return; }
    if (!confirm('اطلاعات فعلی جایگزین می‌شود. ادامه؟')) return;

    isImportCancelled = false;
    importStartTime = Date.now();
    let skippedTrades = 0;

    try {
        if (typeof JSZip === 'undefined') throw importValidationError('کتابخانه خواندن فایل ZIP بارگذاری نشده است.');
        showProgress('خواندن ZIP...', 10);
        const zip = new JSZip();
        const zc = await zip.loadAsync(file);
        const dataFile = zc.file('data.json');
        if (!dataFile) throw importValidationError('فایل data.json در پشتیبان یافت نشد.');
        showProgress('استخراج...', 20);
        const dataStr = await dataFile.async('string');
        if (dataStr.length > 800 * 1024 * 1024) throw importValidationError('حجم اطلاعات پشتیبان بیش از حد مجاز است.');
        let backupData;
        try { backupData = JSON.parse(dataStr); } catch (e) { throw importValidationError('فایل data.json معتبر نیست.'); }
        if (!backupData || typeof backupData !== 'object' || Array.isArray(backupData)) throw importValidationError('ساختار فایل پشتیبان معتبر نیست.');
        // Validate the essential structure BEFORE touching the current database.
        const cleanAccounts = sanitizeBackupAccounts(backupData.accounts);
        if (!Array.isArray(backupData.trades)) throw importValidationError('فایل پشتیبان معتبر نیست: بخش معاملات یافت نشد.');
        const rawSettings = Array.isArray(backupData.settings) ? backupData.settings : [];
        let desiredActiveId = cleanAccounts[0].id;
        const activeSetting = rawSettings.find(s => s && s.key === 'activeAccountId');
        if (activeSetting) {
            const parsedActive = parseInt(activeSetting.value);
            if (cleanAccounts.some(a => a.id === parsedActive)) desiredActiveId = parsedActive;
        }

        showProgress('تصاویر...', 30);
        const imagesMap = new Map();
        const imgFolder = zc.folder('images');
        let total = 0, done = 0, totalChars = 0;
        if (imgFolder) {
            imgFolder.forEach((rel, f) => { if (!f.dir) total++; });
            if (total > MAX_IMPORTED_IMAGES) throw importValidationError('تعداد تصاویر داخل فایل پشتیبان بیش از حد مجاز است.');
            const proms = [];
            imgFolder.forEach((rel, f) => {
                if (f.dir) return;
                proms.push(
                    f.async('base64').then(content => {
                        if (isImportCancelled) return;
                        totalChars += content.length;
                        if (totalChars > MAX_IMPORTED_IMAGE_CHARS) { const err = importValidationError('حجم تصاویر داخل فایل پشتیبان بیش از حد مجاز است.'); err.fatalImport = true; throw err; }
                        const name = rel.split('/').pop();
                        imagesMap.set(name, `data:${detectImageMimeFromBase64(content, name)};base64,${content}`);
                        done++;
                        const pct = 30 + Math.floor((done / Math.max(1, total)) * 30);
                        showProgress(`تصویر ${done}/${total}`, pct);
                    }).catch(err => {
                        if (err && err.fatalImport) throw err;
                        console.warn('تصویر خراب نادیده گرفته شد:', rel, err);
                        done++;
                    })
                );
            });
            await Promise.all(proms);
            if (isImportCancelled) { showNotification('لغو شد', 'warning'); hideProgress(); return; }
        }
        if (isImportCancelled) { showNotification('لغو شد', 'warning'); hideProgress(); return; }
        showProgress('اعتبارسنجی و اتصال عکس‌ها...', 60);
        const sanitized = sanitizeImportedTrades(backupData.trades, cleanAccounts, imagesMap);
        const cleanTrades = sanitized.trades;
        skippedTrades = sanitized.skipped;

        showProgress('ذخیره...', 70);
        const settingsMap = new Map();
        for (const s of rawSettings) {
            if (!s || !ALLOWED_IMPORT_SETTINGS.includes(s.key)) continue;
            if (typeof s.value !== 'string' && typeof s.value !== 'number') continue;
            settingsMap.set(s.key, String(s.value));
        }
        let strategies = [];
        try {
            const parsed = JSON.parse(settingsMap.get('customStrategies') || '[]');
            if (Array.isArray(parsed)) strategies = [...new Set(parsed.filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean))];
        } catch (e) { strategies = []; }
        settingsMap.set('customStrategies', JSON.stringify(strategies));
        settingsMap.set('migV4', '1');
        settingsMap.set('activeAccountId', String(desiredActiveId));
        // The restored ZIP is itself a backup, so the next sync need not ask for another one.
        settingsMap.set('lastBackupAt', String(Date.now()));
        if (localStorage.getItem('jm_device') && confirm('در همگام‌سازی بعدی، سرور هم دقیقاً مثل این بکاپ شود؟\nتأیید: موارد اضافه سرور حذف می‌شوند (پیش از اجرا تعداد را می‌بینید).\nلغو: ادغام امن، چیزی حذف نمی‌شود.'))
            settingsMap.set('syncMirror15', '1');
        await db.replaceAll(cleanAccounts, cleanTrades, [...settingsMap].map(([key, value]) => ({ key, value })));
        accounts = cleanAccounts;
        customStrategies = strategies;

        activeAccountId = desiredActiveId;
        activeAccount = accounts.find(a => a.id === activeAccountId) || accounts[0];
        activeAccountId = activeAccount.id;
        accountBalance = activeAccount.balance;
        initialAccountBalance = accountBalance;
        // Only the active account's trades belong in memory; every other account stays safely in IndexedDB.
        trades = await db.getTradesByAccount(activeAccountId);
        resetForm();
        showProgress('نهایی...', 100);
        updateBalanceDisplay();
        updateAccountsList();
        loadTrades();
        loadOpenTrades();
        updateStats();
        updateDetailedStats();
        updateTotalRisk();
        updateGrowthChart();
        updateMonthlyGrowthChart();
        setInitialMonthBasedOnLastTrade();
        updateMonthlyDashboard();
        refreshStrategyList();
        await updateLastBackupInfo();
        fileInput.value = '';
        setTimeout(hideProgress, 1500);
        if (skippedTrades > 0) {
            showNotification(`⚠️ بارگذاری شد (${cleanTrades.length} از ${backupData.trades.length})؛ ${skippedTrades} رکورد نامعتبر نادیده گرفته شد.`, 'warning');
        } else {
            showNotification(`✅ بارگذاری شد. ${cleanTrades.length} معامله برای ${accounts.length} حساب`, 'success');
        }
        checkStorage();
    } catch (e) {
        if (e && e.isImportValidation) console.warn('Backup rejected:', e.message);
        else console.error(e);
        hideProgress();
        showNotification('❌ ' + (e.message || 'خطا در خواندن فایل'), 'error');
    } finally { isImportCancelled = false; }
}

function showNotification(msg, type = 'info') {
    const ex = document.querySelector('.notification'); if (ex) ex.remove();
    const n = document.createElement('div');
    n.className = 'notification';
    n.setAttribute('role', type === 'error' ? 'alert' : 'status');
    n.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
    n.textContent = msg;
    Object.assign(n.style, { position: 'fixed', top: '20px', left: '50%', transform: 'translateX(-50%)', padding: '12px 20px', borderRadius: '8px', zIndex: '10000', fontWeight: '600', boxShadow: '0 5px 15px rgba(0,0,0,0.3)', maxWidth: '90vw', textAlign: 'center' });
    if (type === 'success') { n.style.backgroundColor = '#10b981'; n.style.color = 'white'; }
    else if (type === 'warning') { n.style.backgroundColor = '#f59e0b'; n.style.color = '#78350f'; }
    else if (type === 'error') { n.style.backgroundColor = '#ef4444'; n.style.color = 'white'; }
    else { n.style.backgroundColor = '#3b82f6'; n.style.color = 'white'; }
    document.body.appendChild(n);
    setTimeout(() => {
        n.style.opacity = '0'; n.style.transition = 'opacity 0.5s';
        setTimeout(() => { if (n.parentNode) n.parentNode.removeChild(n); }, 500);
    }, 3000);
}

document.addEventListener('DOMContentLoaded', function() {
    const now = new Date();
    const off = now.getTimezoneOffset() * 60000;
    document.getElementById('date').value = new Date(now - off).toISOString().slice(0, 16);
    document.getElementById('newAccountVip').innerHTML = vipOptionsHTML('vip0');

    document.getElementById('tradeForm').addEventListener('reset', () => {
        editingTradeId = null;
        editBaseBalance = null;
        entryScreenshotRemoved = false;
        entryImageToken++;
        entryPendingToken = null;
        setTimeout(() => {
            removeEntryScreenshot();
            const fd = document.getElementById('feeDetails'); if (fd) fd.style.display = 'none';
            syncAutoFee();
        }, 0);
    });

    initialize();

    ['entryPrice', 'stopLoss', 'takeProfit', 'riskPercent', 'feePercent'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('input', calculateRisk);
    });

    const dm = document.getElementById('detailsModal');
    if (dm) dm.addEventListener('click', e => { if (e.target === dm) closeDetailsModal(); });
    const cm = document.getElementById('closeTradeModal');
    if (cm) cm.addEventListener('click', e => { if (e.target === cm) closeCloseModal(); });
    const im = document.getElementById('imageModal');
    if (im) im.addEventListener('click', e => { if (e.target === im) closeImageModal(); });
});

document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target && typeof e.target.getAttribute === 'function' && e.target.getAttribute('role') === 'button') {
        e.preventDefault();
        e.target.click();
        return;
    }
    if (e.key === 'Escape') {
        document.querySelectorAll('.modal-box.active, .details-modal, .close-modal, .image-modal').forEach(m => {
            if (m.style.display === 'flex' || m.classList.contains('active')) {
                if (m.id === 'detailsModal') closeDetailsModal();
                else if (m.id === 'closeTradeModal') closeCloseModal();
                else if (m.id === 'imageModal') closeImageModal();
                else if (m.classList.contains('modal-box')) toggleModal(m.id);
            }
        });
    }
});

function applyHistoryFilters(list) {
    const v = id => (document.getElementById(id) || {}).value || '';
    const q = v('histSearch').trim().toLowerCase();
    const st = v('histStatus') || 'all';
    const rs = v('histResult') || 'all';
    const ty = v('histType') || 'all';
    return list.filter(t => {
        if (q && !`${t.symbol} ${t.strategy || ''} ${t.notes || ''}`.toLowerCase().includes(q)) return false;
        if (st !== 'all' && t.status !== st) return false;
        if (ty !== 'all' && t.type !== ty) return false;
        if (rs !== 'all') {
            if (t.status !== 'closed') return false;
            const p = calculateTradePnL(t);
            if (rs === 'win' && !(p > 0)) return false;
            if (rs === 'loss' && !(p < 0)) return false;
        }
        return true;
    });
}

function compressImage(dataUrl) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            try {
                const max = 1200;
                const s = Math.min(1, max / Math.max(img.width, img.height));
                const c = document.createElement('canvas');
                c.width = Math.round(img.width * s);
                c.height = Math.round(img.height * s);
                const ctx = c.getContext('2d');
                if (!ctx || !c.width || !c.height) { reject(new Error('invalid image')); return; }
                ctx.drawImage(img, 0, 0, c.width, c.height);
                resolve(c.toDataURL('image/jpeg', 0.78));
            } catch (err) { reject(err); }
        };
        img.onerror = () => reject(new Error('invalid image'));
        img.src = dataUrl;
    });
}

function strategyNames() {
    return [...new Set([...PRESET_STRATEGIES, ...customStrategies, ...trades.map(t => (t.strategy || '').trim()).filter(Boolean)])];
}

function refreshStrategyList(selected) {
    const sel = document.getElementById('strategy');
    if (!sel) return;
    const cur = selected !== undefined ? selected : sel.value;
    const names = strategyNames();
    if (cur && !names.includes(cur)) names.push(cur);
    sel.innerHTML = '<option value="">بدون استراتژی</option>' + names.map(n => `<option value="${escapeHTML(n)}">${escapeHTML(n)}</option>`).join('');
    sel.value = cur || '';
}

async function addStrategy() {
    const name = (prompt('نام استراتژی جدید:') || '').trim();
    if (!name) return;
    if (!strategyNames().includes(name)) {
        customStrategies.push(name);
        await db.saveSetting('customStrategies', JSON.stringify(customStrategies));
    }
    refreshStrategyList(name);
}

async function removeStrategy() {
    const name = document.getElementById('strategy').value;
    if (!name) return;
    if (PRESET_STRATEGIES.includes(name)) { showNotification('پیش‌فرض قابل حذف نیست.', 'warning'); return; }
    let usedInAnyAccount = trades.some(t => t.strategy === name);
    if (!usedInAnyAccount) {
        try { usedInAnyAccount = (await db.getAllTrades()).some(t => t.strategy === name); } catch (e) { console.warn(e); }
    }
    if (usedInAnyAccount) { showNotification('این استراتژی در معامله‌های ثبت‌شده استفاده شده و قابل حذف نیست.', 'warning'); return; }
    customStrategies = customStrategies.filter(n => n !== name);
    await db.saveSetting('customStrategies', JSON.stringify(customStrategies));
    refreshStrategyList('');
}

function renderAdvancedStats() {
    const box = document.getElementById('advancedStats');
    if (!box) return;
    const rows = trades.filter(t => t.status === 'closed')
        .sort((a, b) => new Date(a.closedDate || a.date) - new Date(b.closedDate || b.date))
        .map(t => { const pnl = calculateTradePnL(t); return { t, pnl, r: t.totalRiskAmount > 0 ? pnl / t.totalRiskAmount : 0 }; });
    if (!rows.length) {
        box.innerHTML = '<h2 class="section-title"><i class="fas fa-microscope"></i> تحلیل پیشرفته</h2><p class="adv-empty">بعد از اولین معامله‌ی بسته، تحلیل اینجا نمایش داده می‌شود.</p>';
        return;
    }
    const n = rows.length;
    const wins = rows.filter(x => x.pnl > 0);
    const losses = rows.filter(x => x.pnl < 0);
    const gp = wins.reduce((s, x) => s + x.pnl, 0);
    const gl = Math.abs(losses.reduce((s, x) => s + x.pnl, 0));
    const pf = gl > 0 ? (gp / gl).toFixed(2) : (gp > 0 ? '∞' : '-');
    const avgR = rows.reduce((s, x) => s + x.r, 0) / n;
    const avgWin = wins.length ? gp / wins.length : 0;
    const avgLoss = losses.length ? gl / losses.length : 0;
    const payoff = avgLoss > 0 ? (avgWin / avgLoss).toFixed(2) : '-';
    let eq = initialAccountBalance, peak = eq, mdd = 0, mddP = 0;
    rows.forEach(x => { eq += x.pnl; if (eq > peak) peak = eq; const d = peak - eq; if (d > mdd) { mdd = d; mddP = peak > 0 ? d / peak * 100 : 0; } });
    let maxW = 0, maxL = 0, cw = 0, cl = 0;
    rows.forEach(x => {
        if (x.pnl > 0) { cw++; cl = 0; } else if (x.pnl < 0) { cl++; cw = 0; } else { cw = 0; cl = 0; }
        maxW = Math.max(maxW, cw); maxL = Math.max(maxL, cl);
    });
    const cur = cw > 0 ? `${cw} برد` : (cl > 0 ? `${cl} باخت` : '-');
    const sgn = v => (v >= 0 ? '+' : '-') + formatCurrency(Math.abs(v));
    const tile = (l, v, c) => `<div class="adv-tile"><div class="adv-label">${l}</div><div class="adv-value ${c || ''}">${v}</div></div>`;
    const days = ['یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه','شنبه'];
    const group = keyFn => {
        const m = new Map();
        rows.forEach(x => {
            const k = keyFn(x.t) || 'نامشخص';
            const g = m.get(k) || { n: 0, w: 0, pnl: 0, r: 0 };
            g.n++; if (x.pnl > 0) g.w++; g.pnl += x.pnl; g.r += x.r;
            m.set(k, g);
        });
        return [...m.entries()].sort((a, b) => b[1].pnl - a[1].pnl);
    };
    const table = (title, list) => `<div class="adv-block"><h3>${title}</h3><div class="adv-table-wrap"><table class="adv-table"><thead><tr><th>مورد</th><th>تعداد</th><th>وین‌ریت</th><th>میانگین R</th><th>سود/زیان</th></tr></thead><tbody>` +
        list.map(([k, g]) => `<tr><td>${escapeHTML(k)}</td><td>${g.n}</td><td>${Math.round(g.w / g.n * 100)}%</td><td>${(g.r / g.n).toFixed(2)}</td><td class="${g.pnl >= 0 ? 'profit' : 'loss'}">${sgn(g.pnl)}</td></tr>`).join('') +
        '</tbody></table></div></div>';
    box.innerHTML = '<h2 class="section-title"><i class="fas fa-microscope"></i> تحلیل پیشرفته</h2><div class="adv-grid">' +
        tile('ضریب سود (Profit Factor)', pf, parseFloat(pf) >= 1 || pf === '∞' ? 'profit' : 'loss') +
        tile('میانگین R', avgR.toFixed(2) + 'R', avgR >= 0 ? 'profit' : 'loss') +
        tile('امید ریاضی (هر معامله)', sgn((gp - gl) / n), gp - gl >= 0 ? 'profit' : 'loss') +
        tile('میانگین سود / ضرر', `${formatCurrency(avgWin)} / ${formatCurrency(avgLoss)}`) +
        tile('نسبت سود به ضرر', payoff) +
        tile('حداکثر دراودان', `${formatCurrency(mdd)} (${mddP.toFixed(1)}%)`, mdd > 0 ? 'loss' : '') +
        tile('بیشترین برد پیاپی', maxW) +
        tile('بیشترین باخت پیاپی', maxL) +
        tile('رگه‌ی فعلی', cur) + '</div>' +
        table('بر اساس نماد', group(t => t.symbol)) +
        table('بر اساس استراتژی', group(t => t.strategy)) +
        table('بر اساس روز هفته', group(t => { const d = new Date(t.date); return isNaN(d) ? '' : days[d.getDay()]; }));
}
