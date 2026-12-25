// JournalMe v15 — manual two-way sync. Nothing is transferred unless the user presses the button.
(() => {
    const STATE = 'syncState15', KEY = 'jm_device';
    let busy = false;

    // ---------- record model ----------
    const canon = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x)
        ? Object.fromEntries(Object.keys(x).sort().filter(n => x[n] !== null && x[n] !== '').map(n => [n, x[n]])) : x);
    const digest = async s => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))),
        b => b.toString(16).padStart(2, '0')).join('');
    // Fields that depend on each other stay together in one group; a group is merged as a whole.
    function groups(k, v) {
        const { id, uid, ...rest } = v;
        const take = (...names) => Object.fromEntries(names.map(n => { const x = rest[n]; delete rest[n]; return [n, x]; }));
        if (k[0] === 's') return { name: { name: v.name } };
        const g = k[0] === 'a'
            ? { name: take('name'), balance: take('balance'), vip: take('vipLevel') }
            : { notes: take('notes'), strategy: take('strategy'),
                entry: take('entryScreenshot', 'entryScreenshotName'), exit: take('exitScreenshot', 'exitScreenshotName') };
        g.core = rest;
        return g;
    }
    async function hashes(k, v) {
        if (!v) return null;
        const out = {};
        for (const [n, g] of Object.entries(groups(k, v))) out[n] = await digest(canon(g));
        return out;
    }
    const same = (a, b) => canon(a) === canon(b);
    const pristine = (k, v) => k === 'a:1' && v && v.name === 'حساب اصلی' && !v.balance;

    function toLocal(accounts, trades, strategies) {
        const out = {};
        accounts.forEach(a => out['a:' + a.id] = a);
        trades.forEach(t => out['t:' + t.uid] = t);
        let names = [];
        try { names = JSON.parse(strategies || '[]'); } catch (e) {}
        names.forEach(name => out['s:' + name] = { name });
        return out;
    }
    const readLocal = async () => toLocal(await db.getAccounts(), await db.getAllTrades(), await db.getSetting('customStrategies'));
    const emptyState = () => ({ sid: null, cursor: 0, base: {}, remote: {}, choice: {}, synced: false, last: null });
    const loadState = async () => ({ ...emptyState(), ...(await db.getSetting(STATE)) });

    // ---------- merge plan ----------
    // l = local value, r = changed server record (undefined = server unchanged), b = hashes at last sync
    async function decide(k, l, r, b, choice) {
        const hl = await hashes(k, l);
        if (!r) {
            if (b ? same(hl, b) : !l) return { result: l };
            return { result: l, push: true };
        }
        const s = r.del ? null : r.v, hs = await hashes(k, s);
        if (same(hl, hs)) return { result: l };
        const take = side => side === 'local' ? { result: l, push: true } : { result: s, pull: true };
        const whole = () => choice ? { ...take(choice), resolved: true } : { conflict: true, result: l || s };
        if (!b) {
            if (!l) return s ? take('remote') : { result: null };
            if (s && pristine(k, l)) return take('remote');
            return whole();
        }
        if (!l) return same(hs, b) ? take('local') : whole();
        if (!s) return same(hl, b) ? take('remote') : whole();
        const gl = groups(k, l), gs = groups(k, s), parts = [], clash = [];
        for (const n of Object.keys(gl)) {
            if (hl[n] === hs[n] || hs[n] === b[n]) parts.push(gl[n]);
            else if (hl[n] === b[n]) parts.push(gs[n]);
            else { clash.push(n); parts.push(choice === 'remote' ? gs[n] : gl[n]); }
        }
        if (clash.length && !choice) return { conflict: true, result: l, clash };
        const merged = Object.assign(k[0] === 's' ? {} : { id: l.id }, k[0] === 't' ? { uid: l.uid } : {}, ...parts);
        const hm = await hashes(k, merged);
        return { result: merged, push: !same(hm, hs), pull: !same(hm, hl), resolved: clash.length > 0 };
    }

    const signature = async r => digest(canon(r.del ? { del: true } : r.v));

    async function makePlan(state, local, delta) {
        const remote = { ...state.remote, ...delta }, plan = {};
        for (const k of new Set([...Object.keys(local), ...Object.keys(state.base), ...Object.keys(remote)])) {
            const c = state.choice[k];
            const choice = c && remote[k] && c.sig === await signature(remote[k]) ? c.side : null;
            plan[k] = await decide(k, local[k] || null, remote[k], state.base[k], choice);
        }
        // Never delete an account that still has trades without asking.
        for (const [k, p] of Object.entries(plan)) {
            if (k[0] !== 'a' || p.result || (!p.push && !p.pull && !p.conflict)) continue;
            const id = Number(k.slice(2));
            const used = Object.keys(plan).filter(t => t[0] === 't' && plan[t].result && plan[t].result.accountId === id);
            if (!used.length) continue;
            const value = local[k] || (remote[k] && remote[k].v);
            if (!value) continue;
            const c = state.choice[k];
            if (c && c.side === 'keep') plan[k] = { result: value, push: !remote[k] || remote[k].del || !!state.base[k], pull: !local[k] };
            else if (c && c.side === 'delete') {
                plan[k] = { result: null, push: true, pull: !!local[k], resolved: true };
                used.forEach(t => plan[t] = { result: null, push: true, pull: !!local[t], resolved: true });
            } else plan[k] = { conflict: true, inUse: used.length, result: value };
        }
        return { plan, remote };
    }

    // After a restore the user may choose: the server follows this device exactly.
    async function mirrorPlan(local, records) {
        const plan = {};
        for (const k of new Set([...Object.keys(local), ...Object.keys(records)])) {
            const l = local[k] || null, r = records[k];
            const s = r && !r.del ? r.v : null;
            if (l || s) plan[k] = { result: l, push: !same(await hashes(k, l), await hashes(k, s)), resolved: !!s };
        }
        return { plan, remote: records };
    }

    // ---------- write received changes and sync state in ONE transaction ----------
    function commit(plan, local, state) {
        const skipped = [];
        return new Promise((resolve, reject) => {
            const tx = db.db.transaction(['accounts', 'trades', 'settings'], 'readwrite');
            const A = tx.objectStore('accounts'), T = tx.objectStore('trades'), S = tx.objectStore('settings');
            tx.oncomplete = () => resolve(skipped);
            tx.onabort = () => reject(tx.error || new Error('ذخیره انجام نشد'));
            const qa = A.getAll(), qt = T.getAll(), qs = S.get('customStrategies');
            qs.onsuccess = () => {
                try {
                    const now = toLocal(qa.result, qt.result, qs.result && qs.result.value);
                    const ids = new Set(qt.result.map(t => t.id));
                    const names = new Set(Object.keys(now).filter(k => k[0] === 's').map(k => k.slice(2)));
                    const writes = [];
                    for (const [k, p] of Object.entries(plan)) {
                        if (!p.pull) continue;
                        if (!same(now[k], local[k])) { skipped.push(k); continue; }  // edited meanwhile
                        const v = p.result;
                        if (k[0] === 's') v ? names.add(k.slice(2)) : names.delete(k.slice(2));
                        else if (!v) { if (now[k]) (k[0] === 'a' ? A : T).delete(now[k].id); }
                        else if (k[0] === 'a') A.put({ ...v, id: Number(k.slice(2)) });
                        else writes.push([now[k], v]);
                    }
                    for (const [old, v] of writes) {
                        let id = old ? old.id : v.id;
                        if (!old) { while (!id || ids.has(id)) id = generateTradeId(); }
                        ids.add(id);
                        T.put({ ...v, id });
                    }
                    S.put({ key: 'customStrategies', value: JSON.stringify([...names]) });
                    for (const k of skipped) { delete state.base[k]; if (state.pendingBase[k]) state.base[k] = state.pendingBase[k]; state.remote[k] = state.seen[k]; }
                    const { pendingBase, seen, ...clean } = state;
                    S.put({ key: STATE, value: clean });
                } catch (e) { console.warn('sync apply:', e.message); tx.abort(); }
            };
        });
    }

    // ---------- network ----------
    async function api(path, options = {}) {
        const res = await fetch('api/v15/' + path, { cache: 'no-store', ...options,
            headers: { 'X-Device-Key': localStorage.getItem(KEY) || '', 'Content-Type': 'application/json' } });
        if (res.status === 401) { localStorage.removeItem(KEY); throw new Error('دستگاه مجاز نیست؛ دوباره متصل کنید.'); }
        if (res.status === 409) throw new Error('سرور هم‌زمان تغییر کرد؛ دوباره دکمه را بزنید.');
        if (!res.ok) throw new Error('خطای سرور ' + res.status);
        return res.json();
    }
    async function pair() {
        if (localStorage.getItem(KEY)) return true;
        const code = (prompt('کد ۸ رقمی اتصال (از مک):') || '').trim();
        if (!code) return false;
        const name = /iPad|iPhone/.test(navigator.userAgent) || navigator.maxTouchPoints > 1 ? 'iPad' : 'Mac';
        const res = await fetch('api/v15/pair', { method: 'POST', body: JSON.stringify({ code: normalizeDigits(code), name }) });
        if (res.status === 429) throw new Error('تلاش زیاد؛ ده دقیقه بعد امتحان کنید.');
        if (res.status === 401) throw new Error('کد اتصال اشتباه است.');
        if (!res.ok) throw new Error('خطای سرور ' + res.status);
        localStorage.setItem(KEY, (await res.json()).key);
        return true;
    }

    // ---------- UI ----------
    const $ = id => document.getElementById(id);
    const status = t => { if ($('syncStatus')) $('syncStatus').textContent = t; };
    const connection = t => { if ($('syncConnection')) $('syncConnection').textContent = 'اتصال به مک: ' + t; };
    const report = t => { if ($('syncReport')) $('syncReport').textContent = t; };
    const otherInfo = others => { if ($('syncOthers')) $('syncOthers').textContent = (others || []).filter(o => o.seen)
        .map(o => `${o.name}: ${o.pending ?? 0} تغییر ارسال‌نشده در آخرین همگام‌سازی خودش (${formatPersianDate(new Date(o.seen), true)})`).join(' | '); };

    async function countPending(state, local) {
        let n = 0;
        for (const k of new Set([...Object.keys(local), ...Object.keys(state.base)])) {
            if (!state.base[k] && pristine(k, local[k])) continue;
            if (!same(await hashes(k, local[k]), state.base[k] || null)) n++;
        }
        return n;
    }

    const label = (k, v) => k[0] === 'a' ? 'حساب ' + (v ? v.name : k.slice(2)) : k[0] === 's' ? 'استراتژی ' + k.slice(2)
        : v ? `${v.symbol} — ${formatPersianDate(v.date, true)}` : 'معامله';
    const FIELDS = { symbol: 'نماد', type: 'نوع', entryPrice: 'ورود', stopLoss: 'حد ضرر', takeProfit: 'حد سود', riskPercent: 'ریسک٪',
        status: 'وضعیت', closedPrice: 'خروج', totalFee: 'کارمزد', strategy: 'استراتژی', notes: 'یادداشت', name: 'نام', balance: 'سرمایه', vipLevel: 'VIP' };

    function versionBox(title, v, other) {
        const box = document.createElement('div');
        box.className = 'sync-version';
        const head = document.createElement('strong');
        head.textContent = title + (v ? '' : ': حذف شده');
        box.appendChild(head);
        if (!v) return box;
        for (const [f, name] of Object.entries(FIELDS)) {
            if (v[f] == null || v[f] === '') continue;
            const line = document.createElement('div');
            line.textContent = `${name}: ${v[f]}`;
            if (other && canon(other[f]) !== canon(v[f])) line.className = 'sync-diff';
            box.appendChild(line);
        }
        for (const f of ['entryScreenshot', 'exitScreenshot']) {
            if (!String(v[f] || '').startsWith('data:image/')) continue;
            const img = document.createElement('img');
            img.src = v[f]; img.alt = f === 'entryScreenshot' ? 'تصویر ورود' : 'تصویر خروج';
            img.onclick = () => openImageModal(img.src);
            box.appendChild(img);
        }
        return box;
    }

    async function render() {
        if (!db.isReady || !$('syncPanel')) return;
        const state = await loadState(), local = await readLocal();
        $('syncPending').textContent = `تغییرات ارسال‌نشده در این دستگاه: ${await countPending(state, local)}`;
        $('syncLast').textContent = state.last ? 'آخرین همگام‌سازی موفق: ' + formatPersianDate(new Date(state.last), true) : 'هنوز همگام‌سازی نشده است.';
        const { plan, remote } = await makePlan(state, local, {});
        const list = Object.entries(plan).filter(([k, p]) => p.conflict && remote[k]);
        $('syncConflictCount').textContent = `تعارض حل‌نشده: ${list.length}`;
        const box = $('syncConflicts');
        box.textContent = '';
        const simple = list.filter(([, p]) => !p.inUse);
        if (simple.length > 1) {
            for (const [side, text] of [['local', 'همه: نسخه این دستگاه'], ['remote', 'همه: نسخه سرور']]) {
                const b = document.createElement('button');
                b.type = 'button'; b.className = 'modal-btn modal-btn-secondary'; b.textContent = text;
                b.onclick = async () => {
                    if (busy) return;
                    const s = await loadState();
                    for (const [k] of simple) s.choice[k] = { side, sig: await signature(remote[k]) };
                    await db.saveSetting(STATE, s);
                    await render();
                    status('انتخاب برای همه ثبت شد. برای اعمال، «همگام‌سازی اکنون» را بزنید.');
                };
                box.appendChild(b);
            }
        }
        for (const [k, p] of list) {
            const mine = local[k] || null, theirs = remote[k].del ? null : remote[k].v;
            const card = document.createElement('div');
            card.className = 'sync-conflict';
            const title = document.createElement('div');
            title.textContent = label(k, mine || theirs || remote[k].v) + (p.inUse ? ` — حذف شده ولی ${p.inUse} معامله دارد` : '');
            card.appendChild(title);
            card.append(versionBox('این دستگاه', mine, theirs), versionBox('سرور', theirs, mine));
            const options = p.inUse ? [['keep', 'حساب بماند'], ['delete', 'حساب و معاملاتش حذف شوند']]
                : [['local', 'نسخه این دستگاه'], ['remote', 'نسخه سرور']];
            for (const [side, text] of options) {
                const b = document.createElement('button');
                b.type = 'button'; b.className = 'modal-btn modal-btn-secondary'; b.textContent = text;
                b.onclick = async () => {
                    if (busy) return;
                    const s = await loadState();
                    s.choice[k] = { side, sig: await signature(remote[k]) };
                    await db.saveSetting(STATE, s);
                    status('انتخاب ثبت شد. برای اعمال، «همگام‌سازی اکنون» را بزنید.');
                    card.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
                };
                const chosen = state.choice[k] && state.choice[k].side === side;
                b.setAttribute('aria-pressed', !!chosen);
                card.appendChild(b);
            }
            box.appendChild(card);
        }
    }

    async function refresh() {
        const list = await db.getAccounts();
        if (list.length && !list.some(a => a.id === activeAccountId)) await db.saveSetting('activeAccountId', String(list[0].id));
        try { customStrategies = JSON.parse((await db.getSetting('customStrategies')) || '[]'); } catch (e) {}
        await loadAccountsFromDB(); await loadTradesFromDB();
        refreshStrategyList();
        updateBalanceDisplay(); updateStats(); updateDetailedStats(); updateTotalRisk(); updateGrowthChart();
        setInitialMonthBasedOnLastTrade(); updateMonthlyDashboard(); updateMonthlyGrowthChart();
    }

    const summary = (plan, dir) => {
        const c = { t: 0, a: 0, s: 0 };
        Object.entries(plan).forEach(([k, p]) => { if (p[dir]) c[k[0]]++; });
        return `${c.t} معامله، ${c.a} حساب، ${c.s} استراتژی`;
    };

    async function run() {
        if (!await pair()) return;
        status('در حال همگام‌سازی…'); report('');
        let state = await loadState();
        const mirror = await db.getSetting('syncMirror15') === '1';
        const ids = new Set((await db.getAccounts()).map(a => 'a:' + a.id));
        const deletedAccount = Object.keys(state.base).some(k => k[0] === 'a' && !ids.has(k));
        let server = await api('pull?since=' + (mirror || deletedAccount ? 0 : state.cursor));
        connection('برقرار');
        if (state.sid !== server.sid) { state = emptyState(); server = await api('pull?since=0'); }
        const local = await readLocal();
        const { plan, remote } = mirror ? await mirrorPlan(local, server.records) : await makePlan(state, local, server.records);

        if (mirror) {
            const sent = Object.values(plan).filter(p => p.push);
            const removed = sent.filter(p => !p.result).length;
            if (!confirm(`سرور مثل این دستگاه می‌شود\nارسال: ${sent.length - removed} مورد\nحذف از سرور: ${removed} مورد\nادامه؟`)) {
                if (confirm('حالت «مثل بکاپ» کنار گذاشته شود و دفعه بعد ادغام امن انجام شود؟')) await db.saveSetting('syncMirror15', '');
                status('لغو شد؛ چیزی تغییر نکرد.'); return;
            }
        } else if (!state.synced) {
            const last = parseInt(await db.getSetting('lastBackupAt')) || 0;
            if (Object.keys(local).some(k => k[0] === 't') && Date.now() - last > 86400000) {
                status('اولین همگام‌سازی: ابتدا همین پایین «دانلود پشتیبان» را بزنید، سپس دوباره همگام‌سازی کنید.');
                return;
            }
            const clashes = Object.values(plan).filter(p => p.conflict).length;
            if (!confirm(`اولین همگام‌سازی\nارسال: ${summary(plan, 'push')}\nدریافت: ${summary(plan, 'pull')}\nتعارض: ${clashes}\nادامه؟`)) { status('لغو شد؛ چیزی تغییر نکرد.'); return; }
        }

        const next = { ...state, sid: server.sid, synced: true, base: { ...state.base }, remote: {}, choice: { ...state.choice }, pendingBase: state.base, seen: {} };
        const ops = [], archive = [];
        for (const [k, p] of Object.entries(plan)) {
            if (p.conflict) { next.remote[k] = remote[k]; continue; }
            if (p.push) ops.push(p.result ? { k, v: p.result } : { k, del: true });
            if (p.resolved) archive.push({ k, v: local[k] || null, note: 'local-before-resolve' });
            const h = await hashes(k, p.result);
            if (h) next.base[k] = h; else delete next.base[k];
            // if a received record cannot be written, keep the server version for the next run
            if (p.pull) next.seen[k] = p.result ? { del: false, v: p.result } : { del: true, v: null };
            delete next.choice[k];
        }
        const conflicts = Object.keys(next.remote).length;
        const up = await api('push', { method: 'POST', body: JSON.stringify({ sid: server.sid, baseSeq: server.seq,
            opId: Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'), ops, archive, pending: conflicts }) });
        next.cursor = up.seq;
        next.last = Date.now();
        const skipped = await commit(plan, local, next);
        if (mirror) await db.saveSetting('syncMirror15', '');
        await refresh();
        otherInfo(server.others);
        report(`ارسال شد: ${summary(plan, 'push')}\nدریافت شد: ${summary(plan, 'pull')}\n`
            + (conflicts ? `${conflicts} تعارض نیاز به تصمیم شما دارد.` : 'هیچ تعارضی وجود ندارد.')
            + (skipped.length ? `\n${skipped.length} مورد حین همگام‌سازی ویرایش شد و دفعه بعد بررسی می‌شود.` : ''));
        status(conflicts ? 'تعارض شناسایی شد.' : 'همگام‌سازی کامل شد.');
    }

    window.syncNow = async () => {
        if (busy || !db.isReady) return;
        if (editingTradeId !== null || $('closeTradeModal').style.display === 'flex') {
            status('اول ویرایش در حال انجام را ذخیره یا پاک کنید.'); return;
        }
        busy = true; $('syncButton').disabled = true;
        try {
            if (navigator.locks) await navigator.locks.request('jm-sync', { ifAvailable: true }, l => l && run());
            else await run();
        } catch (e) {
            console.warn('sync:', e.message);
            const offline = e instanceof TypeError;
            if (offline) connection('قطع');
            status('همگام‌سازی ناموفق: ' + (offline ? 'سرور در دسترس نیست. داده‌ها روی همین دستگاه می‌مانند.' : e.message));
        } finally { busy = false; $('syncButton').disabled = false; await render(); }
    };

    // Connection check only: reads the server status, transfers no journal data.
    window.syncCheck = async () => {
        try {
            if (!localStorage.getItem(KEY)) { connection('این دستگاه هنوز متصل نشده است.'); return; }
            const info = await api('ping');
            connection('برقرار، آماده همگام‌سازی');
            otherInfo(info.others);
        } catch (e) { connection(e instanceof TypeError ? 'قطع' : e.message); }
    };
    window.syncRender = render;   // local display only
})();
