const VIP_FEE_RATES = {
    vip0: { maker: 0.0002,  taker: 0.0006 },
    vip1: { maker: 0.0002,  taker: 0.0005 },
    vip2: { maker: 0.00016, taker: 0.0005 },
    vip3: { maker: 0.00014, taker: 0.0004 },
    vip4: { maker: 0.00012, taker: 0.000375 },
    vip5: { maker: 0.0001,  taker: 0.00035 },
    vip6: { maker: 0.00008, taker: 0.000315 },
    vip7: { maker: 0.00006, taker: 0.0003 }
};
const VIP_LEVELS = Object.keys(VIP_FEE_RATES);
const DEFAULT_ENTRY_ORDER = 'taker';
const DEFAULT_EXIT_ORDER = 'taker';

function normalizeVip(vipLevel) { return VIP_FEE_RATES[vipLevel] ? vipLevel : 'vip0'; }
function getFeeRate(vipLevel, orderType) {
    const rates = VIP_FEE_RATES[normalizeVip(vipLevel)];
    return orderType === 'maker' ? rates.maker : rates.taker;
}
function getTotalFeePercent(vipLevel, entryType = DEFAULT_ENTRY_ORDER, exitType = DEFAULT_EXIT_ORDER) {
    const total = getFeeRate(vipLevel, entryType) + getFeeRate(vipLevel, exitType);
    return Math.round(total * 100 * 1e6) / 1e6;
}
function vipLabel(vipLevel) { return 'VIP ' + normalizeVip(vipLevel).replace('vip', ''); }
function vipOptionsHTML(selected) {
    const sel = normalizeVip(selected);
    return VIP_LEVELS.map(v => `<option value="${v}"${v === sel ? ' selected' : ''}>${vipLabel(v)}</option>`).join('');
}

const DIGIT_MAP = { '۰':'0','۱':'1','۲':'2','۳':'3','۴':'4','۵':'5','۶':'6','۷':'7','۸':'8','۹':'9','٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6','٧':'7','٨':'8','٩':'9' };

function normalizeDigits(str) {
    return String(str ?? '').split('').map(c => DIGIT_MAP[c] || c).join('');
}

// Strict number parser: accepts Persian/Arabic digits, Persian decimal separator (٫) and
// sensible comma grouping. Returns NaN for anything that is not a complete finite number.
function parseStrictNumber(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
    if (value == null) return NaN;
    let s = normalizeDigits(String(value)).trim();
    if (!s) return NaN;
    s = s.replace(/[\s\u00a0\u200c\u200f\u200e]/g, '').replace(/٬/g, '').replace(/٫/g, '.');
    if (s.includes('.') && s.includes(',')) {
        s = s.replace(/,/g, '');
    } else if (s.includes(',')) {
        if (/^[+-]?[1-9]\d{0,2}(,\d{3})+$/.test(s)) s = s.replace(/,/g, '');
        else if (/^[+-]?\d+,\d+$/.test(s)) s = s.replace(',', '.');
        else return NaN;
    }
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)) return NaN;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
}
