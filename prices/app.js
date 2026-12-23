'use strict';
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const ROW = 48, STOCK_MS = 30000, COIN_MS = 60000; // CoinGecko's free limit is low, so coins refresh less often

/* ---------- Saved data: r1 creationStorage when present, else localStorage ---------- */
// An item is { k: 's' (stock) or 'c' (coin), id, sym, name }
let items = [
  { k: 's', id: '.SPX', sym: 'S&P 500', name: 'S&P 500 Index' },
  { k: 'c', id: 'bitcoin', sym: 'BTC', name: 'Bitcoin' },
  { k: 's', id: 'AAPL', sym: 'AAPL', name: 'Apple' },
  { k: 's', id: 'NVDA', sym: 'NVDA', name: 'NVIDIA' },
  { k: 's', id: 'TSLA', sym: 'TSLA', name: 'Tesla' },
  { k: 'c', id: 'ethereum', sym: 'ETH', name: 'Ethereum' },
  { k: 'c', id: 'solana', sym: 'SOL', name: 'Solana' },
];
let quotes = {}; // key -> { price, change, pct, cur, index, at, ext? }
const key = (it) => it.k + ':' + it.id;
const pack = (v) => btoa(unescape(encodeURIComponent(JSON.stringify(v))));
const unpack = (s) => JSON.parse(decodeURIComponent(escape(atob(s))));
async function loadSaved() {
  let raw = null;
  try { raw = await window.creationStorage?.plain.getItem('prices'); } catch {}
  try { raw = raw || localStorage.getItem('prices'); } catch {}
  try { const v = raw && unpack(raw); if (Array.isArray(v)) items = v; } catch {}
  try { quotes = JSON.parse(localStorage.getItem('prices-last')) || {}; } catch {}
}
function save() {
  const raw = pack(items);
  try { localStorage.setItem('prices', raw); } catch {}
  try { Promise.resolve(window.creationStorage?.plain.setItem('prices', raw)).catch(() => {}); } catch {}
}

/* ---------- Data: CNBC for stocks, CoinGecko for coins ---------- */
async function getJson(url) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(res.status);
    return await res.json();
  } finally { clearTimeout(timer); }
}
// CNBC now and then refuses a single request, so ask once more past any cache.
async function cnbc(url) {
  try { return await getJson(url); } catch {
    await new Promise((r) => setTimeout(r, 1000));
    return getJson(`${url}&_=${Date.now()}`);
  }
}
const GECKO = 'https://api.coingecko.com/api/v3/';
const num = (s) => parseFloat(String(s ?? '').replace(/[,%+]/g, '')); // "UNCH" gives NaN
async function fetchStocks(list) {
  const syms = encodeURIComponent(list.map((i) => i.id).join('|'));
  const data = await cnbc(`https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${syms}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json`);
  const rows = data.FormattedQuoteResult?.FormattedQuote;
  if (!rows) throw new Error('no quotes');
  for (const r of [].concat(rows)) {
    const price = num(r.last);
    if (!Number.isFinite(price)) continue;
    const x = r.ExtendedMktQuote, extPrice = num(x?.last);
    quotes['s:' + r.symbol] = {
      price, change: num(r.change) || 0, pct: num(r.change_pct) || 0, cur: r.currencyCode, index: r.type === 'INDEX', at: Date.now(),
      ext: Number.isFinite(extPrice) ? { label: x.type === 'PRE_MKT' ? 'Pre-market' : 'After hours', price: extPrice, pct: num(x.change_pct) || 0 } : null,
    };
  }
}
async function fetchCoins(list) {
  const rows = await getJson(`${GECKO}coins/markets?vs_currency=usd&per_page=250&ids=${encodeURIComponent(list.map((i) => i.id).join(','))}`);
  for (const r of rows) {
    if (r.current_price == null) continue;
    quotes['c:' + r.id] = { price: r.current_price, change: r.price_change_24h || 0, pct: r.price_change_percentage_24h || 0, cur: 'USD', at: Date.now() };
  }
}
const feeds = {
  s: { every: STOCK_MS, fetch: fetchStocks, next: 0, busy: false, bad: false },
  c: { every: COIN_MS, fetch: fetchCoins, next: 0, busy: false, bad: false },
};
async function refresh(kind) {
  const f = feeds[kind], list = items.filter((i) => i.k === kind);
  if (f.busy) return;
  if (viewing?.k === kind && !list.some((i) => i.id === viewing.id)) list.push(viewing);
  if (!list.length) { f.bad = false; return; }
  f.busy = true;
  f.next = Date.now() + f.every;
  try {
    await f.fetch(list);
    f.bad = false;
    try { localStorage.setItem('prices-last', JSON.stringify(quotes)); } catch {}
  } catch { f.bad = true; }
  f.busy = false;
  if (viewing) drawDetail(); else if (!searching) render(true);
}
function tick() {
  if (document.hidden) return;
  for (const k of ['s', 'c']) if (Date.now() >= feeds[k].next) refresh(k);
}

/* ---------- Charts ---------- */
const RANGES = [
  { id: '1D', days: 1 }, { id: '1W', days: 7, says: 'past week' },
  { id: '1M', days: 30, says: 'past month' }, { id: '1Y', days: 365, says: 'past year' },
];
const cache = new Map();
async function cached(url, get = getJson) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 180000) return hit.data;
  const data = await get(url);
  cache.set(url, { at: Date.now(), data });
  return data;
}
async function history(it, r) { // -> array of prices, oldest first
  if (it.k === 'c') return (await cached(`${GECKO}coins/${encodeURIComponent(it.id)}/market_chart?vs_currency=usd&days=${r.days}`)).prices.map((p) => p[1]);
  // CNBC's "1M" file holds a year of daily prices, so it serves both long ranges.
  const file = r.days === 1 ? '1D' : r.days === 7 ? '5D' : '1M';
  const data = await cached(`https://ts-api.cnbc.com/harmony/app/charts/${file}.json?symbol=${encodeURIComponent(it.id)}`, cnbc);
  let bars = data.barData?.priceBars || [];
  if (r.days <= 7 && !/[-@=]/.test(it.id)) { // US listings: regular hours only
    const day = bars.filter((b) => { const t = b.tradeTime.slice(8, 12); return t >= '0930' && t <= '1600'; });
    if (day.length) bars = day;
  }
  if (r.days === 1) { const last = bars.at(-1)?.tradeTime.slice(0, 8); bars = bars.filter((b) => b.tradeTime.startsWith(last)); }
  else bars = bars.filter((b) => b.tradeTimeinMills >= Date.now() - (r.days + 1) * 864e5);
  return bars.map((b) => num(b.close)).filter(Number.isFinite);
}

/* ---------- Formatting ---------- */
function money(v, q) {
  const n = Math.abs(v);
  const opt = n >= 1 || n === 0 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { minimumFractionDigits: 2, maximumSignificantDigits: 4 };
  if (n < 1 && n > 0) delete opt.minimumFractionDigits;
  if (q.index || !q.cur) return v.toLocaleString('en-US', opt);
  // Codes like "GBp" mean pence, so only plain ISO codes get a currency sign.
  if (/^[A-Z]{3}$/.test(q.cur)) try { return v.toLocaleString('en-US', { ...opt, style: 'currency', currency: q.cur }); } catch {}
  return `${v.toLocaleString('en-US', opt)} ${q.cur}`;
}
const dir = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');
const ARROW = { up: '▲', down: '▼', flat: '–' };
const pctText = (n) => `${ARROW[dir(n)]} ${Math.abs(n).toFixed(2)}%`;
const clock = (t) => {
  const d = new Date(t), today = d.toDateString() === new Date().toDateString();
  return today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

/* ---------- List and search screens ---------- */
let viewing = null, searching = false, sel = 0, searchSel = 0;
let results = [], searchMsg = '';
const rowsNow = () => (searching ? results : items);

function show() {
  $('browse').hidden = !!viewing;
  $('detail').hidden = !viewing;
  $('back').classList.toggle('off', !viewing && !searching);
  $('add').hidden = !!viewing;
  $('add').style.visibility = searching ? 'hidden' : '';
  $('watch').hidden = !viewing;
  $('searchForm').hidden = !searching;
  $('summary').hidden = searching;
  if (viewing) { document.activeElement?.blur(); drawDetail(); drawChart(); return; }
  $('title').textContent = searching ? 'Add' : 'Prices';
  render();
}
function render(keepScroll) {
  const list = $('list'), top = list.scrollTop, rows = rowsNow();
  list.textContent = '';
  rows.forEach((it, i) => {
    const b = el('button', null, 'row'); b.tabIndex = -1;
    const left = el('span'); left.append(el('b', it.sym), el('small', it.name)); b.append(left);
    const q = quotes[key(it)];
    if (searching) { const r = el('span'); r.append(el('small', it.k === 'c' ? 'Crypto' : it.type)); b.append(r); }
    else {
      const r = el('span');
      r.append(el('b', q ? money(q.price, q) : '…'), el('small', q ? pctText(q.pct) : '', q && dir(q.pct)));
      b.append(r);
    }
    b.onclick = () => { select(i); openItem(it); };
    list.append(b);
  });
  if (!rows.length) list.append(el('p', searching ? searchMsg : 'Nothing here yet. Tap + to add a stock or coin.', 'msg'));
  if (!searching) drawSummary();
  if (keepScroll) { list.scrollTop = top; mark(); } else select(searching ? searchSel : sel);
}
function mark() {
  const i = searching ? searchSel : sel;
  $('list').querySelector('.sel')?.classList.remove('sel');
  if (rowsNow().length) $('list').children[i]?.classList.add('sel');
}
function select(i) {
  i = Math.max(0, Math.min(rowsNow().length - 1, i));
  if (searching) searchSel = i; else sel = i;
  mark();
  $('list').scrollTop = i * ROW - ($('list').clientHeight - ROW) / 2;
}
function drawSummary() {
  const have = items.map((i) => quotes[key(i)]).filter(Boolean), s = $('summary');
  const count = (d) => have.filter((q) => dir(q.pct) === d).length;
  const bad = feeds.s.bad || feeds.c.bad;
  const status = feeds.s.bad && feeds.c.bad ? 'No connection' : feeds.s.bad ? 'Stocks delayed' : feeds.c.bad ? 'Crypto delayed' : have.length ? clock(Math.max(...have.map((q) => q.at))) : '';
  s.replaceChildren(el('span', `▲ ${count('up')} up`, 'up'), el('span', `▼ ${count('down')} down`, 'down'), el('span', status));
  s.lastChild.style.color = bad ? 'var(--text)' : '';
}

function openSearch() {
  searching = true; results = []; searchSel = 0; searchMsg = 'Type a company, ticker or coin.';
  $('q').value = '';
  show();
  $('q').focus();
}
let searchTimer, searchToken = 0;
$('q').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 700); });
$('searchForm').addEventListener('submit', (e) => { e.preventDefault(); $('q').blur(); runSearch(); });
async function runSearch() {
  clearTimeout(searchTimer);
  const t = $('q').value.trim(), mine = ++searchToken;
  if (!t) return;
  results = []; searchMsg = 'Searching…'; render();
  const q = encodeURIComponent(t);
  const [s, c] = await Promise.allSettled([
    cnbc(`https://symlookup.cnbc.com/symservice/symlookup.do?prefix=${q}&partnerid=20064&pgok=1&pgsize=12&output=json`),
    getJson(`${GECKO}search?query=${q}`),
  ]);
  if (mine !== searchToken || !searching || viewing) return;
  const TYPES = { STOCK: 'Stock', ETF: 'ETF', INDEX: 'Index' };
  const stocks = (s.value || []).filter((r) => r.symbolName).map((r) => ({ k: 's', id: r.symbolName, sym: r.symbolName, name: r.companyName, type: TYPES[r.issueType] || 'Other' }));
  const coins = (c.value?.coins || []).slice(0, 6).map((r) => ({ k: 'c', id: r.id, sym: r.symbol, name: r.name, rank: r.market_cap_rank || 1e9 }));
  // An exact name or ticker match goes first; large coins beat look-alike tickers.
  const low = t.toLowerCase();
  const score = (r) => (r.sym.toLowerCase() === low || r.name.toLowerCase() === low ? (r.k === 'c' && r.rank <= 50 ? -1 : r.k === 's' || r.rank <= 200 ? 0 : 2) : r.k === 's' ? 1 : r.rank <= 200 ? 1 : 3);
  results = [...stocks, ...coins].map((r, i) => [score(r), i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
  searchMsg = s.status === 'rejected' && c.status === 'rejected' ? "Can't search right now. Check your connection." : `Nothing matches “${t}”.`;
  searchSel = 0;
  render();
}

/* ---------- One stock or coin ---------- */
let range = 0, chartToken = 0, points = null;
const isWatched = (it) => items.some((i) => key(i) === key(it));
function openItem(it) {
  if (searching) { // picking a result adds it; the star undoes that
    it = { k: it.k, id: it.id, sym: it.sym, name: it.name };
    if (!isWatched(it)) { items.unshift(it); save(); }
    searching = false;
    sel = items.findIndex((i) => key(i) === key(it));
  }
  viewing = it;
  if (!quotes[key(it)]) feeds[it.k].next = 0;
  show();
  tick();
}
function drawDetail() {
  const it = viewing, q = quotes[key(it)], r = RANGES[range];
  $('title').textContent = it.sym;
  $('dName').textContent = it.name;
  $('watch').setAttribute('aria-pressed', isWatched(it));
  const price = q ? money(q.price, q) : feeds[it.k].bad ? 'No price' : '…';
  $('dPrice').textContent = price;
  $('dPrice').classList.toggle('long', price.length > 11);
  const move = $('dMove');
  move.textContent = ''; $('dNote').textContent = '';
  if (q) {
    let change = q.change, pct = q.pct, says = it.k === 'c' ? '24 hours' : 'today';
    if (r.days > 1) {
      if (points?.length) { change = q.price - points[0]; pct = (change / points[0]) * 100; says = r.says; } else change = null;
    }
    if (change !== null) {
      move.className = dir(pct);
      move.append(`${ARROW[dir(pct)]} ${money(Math.abs(change), q)} (${Math.abs(pct).toFixed(2)}%) `, el('i', says));
    }
    $('dNote').textContent = feeds[it.k].bad ? `Can't update. Price from ${clock(q.at)}`
      : q.ext ? `${q.ext.label} ${money(q.ext.price, q)} ${pctText(q.ext.pct)}` : `Updated ${clock(q.at)}`;
  }
  for (const b of $('ranges').children) b.setAttribute('aria-pressed', b.textContent === r.id);
  paint();
}
async function drawChart() {
  const mine = ++chartToken;
  points = null; $('chartMsg').textContent = 'Loading chart…'; drawDetail();
  let got = [], msg = 'No chart for this one';
  try { got = await history(viewing, RANGES[range]); } catch { msg = "Can't load the chart"; }
  if (mine !== chartToken || !viewing) return;
  points = got.length > 1 ? got : null;
  $('chartMsg').textContent = points ? '' : msg;
  drawDetail();
}
function paint() {
  const c = $('chart'), w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1;
  c.width = w * dpr; c.height = h * dpr;
  if (!points || !w) return;
  const q = quotes[key(viewing)], g = c.getContext('2d');
  g.scale(dpr, dpr);
  const base = range === 0 && q ? q.price - q.change : points[0];
  const gap = Math.max(1, Math.floor(points.length / w));
  const pts = points.filter((_, i) => i % gap === 0 || i === points.length - 1);
  const lo = Math.min(base, ...pts), hi = Math.max(base, ...pts), pad = 4;
  const x = (i) => 1 + (i / (pts.length - 1)) * (w - 5), y = (v) => pad + (1 - (v - lo) / (hi - lo || 1)) * (h - pad * 2);
  const css = getComputedStyle(document.documentElement);
  const d = dir(range === 0 && q ? q.pct : (q?.price ?? points.at(-1)) - points[0]);
  g.strokeStyle = css.getPropertyValue('--dim'); g.globalAlpha = 0.6; g.setLineDash([2, 4]);
  g.beginPath(); g.moveTo(0, y(base)); g.lineTo(w, y(base)); g.stroke(); // where the period started
  g.globalAlpha = 1; g.setLineDash([]); g.lineWidth = 2; g.lineJoin = 'round';
  g.strokeStyle = g.fillStyle = css.getPropertyValue(`--${d}`);
  g.beginPath(); pts.forEach((v, i) => g.lineTo(x(i), y(v))); g.stroke();
  g.beginPath(); g.arc(x(pts.length - 1), y(pts.at(-1)), 3, 0, 7); g.fill();
  c.setAttribute('aria-label', `${viewing.name}, ${RANGES[range].id} price chart, ${d}`);
}
function setRange(i) { range = i; drawChart(); }
RANGES.forEach((r, i) => { const b = el('button', r.id); b.onclick = () => setRange(i); $('ranges').append(b); });
$('watch').onclick = () => {
  if (isWatched(viewing)) items = items.filter((i) => key(i) !== key(viewing));
  else items.splice(Math.min(sel, items.length), 0, viewing);
  save(); drawDetail();
};

/* ---------- Input: wheel, side button, touch, and keyboard for desktop testing ---------- */
let stepTimer;
function wheel(d) {
  if (!viewing) return select((searching ? searchSel : sel) + d);
  if (!items.length) return;
  // From an unwatched item, "next" is whatever slid into its place.
  const at = items.findIndex((i) => key(i) === key(viewing));
  const to = at < 0 ? (d > 0 ? sel : sel - 1) : at + d;
  if (to < 0 || to >= items.length) return;
  sel = to; viewing = items[to];
  points = null; chartToken++; $('chartMsg').textContent = 'Loading chart…';
  drawDetail();
  clearTimeout(stepTimer);
  stepTimer = setTimeout(() => viewing && drawChart(), 350); // load once the wheel rests
}
function press() {
  if (viewing) return setRange((range + 1) % RANGES.length);
  const rows = rowsNow();
  if (searching && !rows.length) return runSearch();
  if (rows.length) openItem(rows[searching ? searchSel : sel]); else openSearch();
}
function back() {
  if (viewing) { viewing = null; chartToken++; }
  else if (searching) { searching = false; searchToken++; clearTimeout(searchTimer); $('q').blur(); }
  else return;
  show();
}
addEventListener('scrollUp', () => wheel(-1));
addEventListener('scrollDown', () => wheel(1));
addEventListener('sideClick', press);
addEventListener('longPressStart', back);
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowUp') wheel(-1);
  else if (e.key === 'ArrowDown') wheel(1);
  else if (e.key === 'Escape') back();
  else if (e.key === 'Enter' && e.target !== $('q') && !(e.target.closest?.('button') && !e.target.classList.contains('row'))) press();
  else return;
  e.preventDefault();
});
$('back').onclick = back;
$('add').onclick = openSearch;
document.addEventListener('visibilitychange', tick);

loadSaved().finally(() => { show(); tick(); setInterval(tick, 5000); });
