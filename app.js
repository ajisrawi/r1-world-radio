'use strict';
const $ = (id) => document.getElementById(id);
const PAGE = 100;

/* ---------- Saved data: r1 creationStorage when present, else localStorage ---------- */
const saved = { favs: [], last: null, volume: 1 };
// btoa only takes Latin-1, so go through UTF-8 for Arabic and other names.
const pack = (v) => btoa(unescape(encodeURIComponent(JSON.stringify(v))));
const unpack = (s) => JSON.parse(decodeURIComponent(escape(atob(s))));
async function loadSaved() {
  let raw = null;
  try { raw = await window.creationStorage?.plain.getItem('radio'); } catch {}
  try { raw = raw || localStorage.getItem('radio'); } catch {}
  try { if (raw) Object.assign(saved, unpack(raw)); } catch {}
}
function save() {
  const raw = pack(saved);
  try { localStorage.setItem('radio', raw); } catch {}
  try { Promise.resolve(window.creationStorage?.plain.setItem('radio', raw)).catch(() => {}); } catch {}
}

/* ---------- Radio Browser directory ---------- */
let hosts = ['all', 'de1', 'de2', 'fi1', 'at1'];
async function api(path) {
  for (const host of [...hosts]) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 9000);
    try {
      const res = await fetch(`https://${host}.api.radio-browser.info/json/${path}`, { signal: ctl.signal });
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      hosts = [host, ...hosts.filter((h) => h !== host)]; // stay on the one that works
      return data;
    } catch {} finally { clearTimeout(timer); }
  }
  throw new Error('offline');
}
const audio = $('audio');
const canHls = !!audio.canPlayType('application/vnd.apple.mpegurl');

// One feed = one country or one search; the player tunes through the same feed.
const feeds = new Map();
function getFeed(params) {
  if (!feeds.has(params)) feeds.set(params, { params, items: [], seen: new Set(), offset: 0, done: false, pending: null });
  return feeds.get(params);
}
const fixedFeed = (items) => ({ items, done: true });
function loadMore(feed) {
  if (feed.done) return Promise.resolve();
  if (feed.pending) return feed.pending;
  feed.pending = (async () => {
    // Only https streams: a creation is served over https, so http audio is blocked.
    const rows = await api(`stations/search?${feed.params}&hidebroken=true&is_https=true&order=clickcount&reverse=true&limit=${PAGE}&offset=${feed.offset}`);
    feed.offset += PAGE;
    feed.done = rows.length < PAGE;
    for (const r of rows) {
      const url = r.url_resolved || r.url;
      const name = (r.name || '').trim();
      if (!name || !/^https:/i.test(url) || (r.hls && !canHls) || feed.seen.has(url)) continue;
      feed.seen.add(url);
      feed.items.push({
        id: r.stationuuid, name, url, cc: r.countrycode,
        sub: (r.tags || '').split(',').filter(Boolean).slice(0, 3).join(', ') || (r.bitrate ? `${r.bitrate} kbps` : countryName(r.countrycode || 'ZZ')),
      });
    }
  })().finally(() => { feed.pending = null; });
  return feed.pending;
}

/* ---------- Screens ---------- */
let stack = [];        // open list screens; each remembers its selected row
let inPlayer = false;
const screen = () => stack[stack.length - 1];

function open(scr) { scr.sel = scr.sel || 0; stack.push(scr); show(); }
function back() {
  if (inPlayer) { inPlayer = false; setVolumeMode(false); return show(); }
  if (stack.length > 1) { stack.pop(); show(); }
}
function show() {
  const s = screen();
  $('player').hidden = !inPlayer;
  $('browse').hidden = inPlayer;
  $('mini').hidden = inPlayer || !current;
  $('title').textContent = inPlayer ? feedTitle : s.title;
  $('back').classList.toggle('off', !inPlayer && stack.length === 1);
  $('searchBtn').style.visibility = !inPlayer && s.search ? 'hidden' : '';
  if (inPlayer) { document.activeElement?.blur(); return drawPlayer(); }
  $('searchForm').hidden = !s.search;
  render();
}

// A row: { code?, label, sub?, go }
function render() {
  const s = screen(), list = $('list');
  s.rows = s.build();
  list.textContent = '';
  if (s.rows.length) appendRows(0);
  if (s.note && (!s.rows.length || (s.search && !s.feed?.items.length))) list.append(note(s.note, s.retry));
  s.sel = Math.min(s.sel, Math.max(0, s.rows.length - 1));
  select(s.sel);
}
function appendRows(from) {
  const s = screen(), frag = document.createDocumentFragment();
  s.rows.slice(from).forEach((r, i) => {
    const b = document.createElement('button');
    b.className = 'row';
    b.tabIndex = -1;
    if (r.code) { const c = document.createElement('b'); c.textContent = r.code; b.append(c); }
    const box = document.createElement('span'), top = document.createElement('span');
    top.dir = 'auto'; top.textContent = r.label; box.append(top);
    if (r.sub) { const sm = document.createElement('small'); sm.dir = 'auto'; sm.textContent = r.sub; box.append(sm); }
    b.append(box);
    b.onclick = () => { select(from + i); r.go(); };
    frag.append(b);
  });
  $('list').append(frag);
}
function note(text, retry) {
  const d = document.createElement('div');
  d.className = 'note'; d.textContent = text;
  if (retry) { const b = document.createElement('button'); b.textContent = 'Try again'; b.onclick = retry; d.append(b); }
  return d;
}
function select(i) {
  const s = screen(), list = $('list');
  if (!s.rows.length) return;
  list.querySelector('.sel')?.classList.remove('sel');
  s.sel = Math.max(0, Math.min(s.rows.length - 1, i));
  const el = list.children[s.sel];
  el.classList.add('sel');
  list.scrollTop = s.sel * 44 - (list.clientHeight - 44) / 2;
  if (s.feed && s.sel > s.rows.length - 15) more(s);
}
async function more(s) {
  if (s.feed.done || s.feed.pending) return;
  const before = s.feed.items.length;
  try { await loadMore(s.feed); } catch { return; }
  if (s !== screen() || inPlayer || s.feed.items.length === before) return;
  const from = s.rows.length;
  s.rows = s.build();
  appendRows(from);
}
$('list').addEventListener('scroll', () => {
  const s = screen(), l = $('list');
  if (s.feed && l.scrollTop + l.clientHeight > l.scrollHeight - 500) more(s);
}, { passive: true });

const countryRows = (codes) => codes.map((c) => ({ code: c, label: countryName(c), go: () => openCountry(c) }));
const stationRows = (feed, title) => feed.items.map((st, i) => ({ label: st.name, sub: st.sub, go: () => tuneTo(feed, i, title) }));

const home = {
  title: 'World Radio',
  build() {
    const rows = [];
    if (saved.last && !current) rows.push({ label: 'Resume', sub: saved.last.name, go: () => tuneTo(fixedFeed([saved.last]), 0, countryName(saved.last.cc || 'ZZ')) });
    if (saved.favs.length) rows.push({ label: 'Saved stations', sub: String(saved.favs.length), go: openSaved });
    for (const r of REGIONS) rows.push({ label: r.name, sub: `${r.codes.length} countries and territories`, go: () => open({ title: r.name, build: () => countryRows(r.codes) }) });
    rows.push({ label: 'All countries', sub: 'A to Z', go: () => open({ title: 'All countries', build: () => countryRows(ALL_CODES) }) });
    return rows;
  },
};
function openSaved() {
  open({ title: 'Saved stations', note: 'No saved stations. Tap the heart on a station to keep it here.', build: () => stationRows(fixedFeed([...saved.favs]), 'Saved stations') });
}
function openCountry(code) {
  const title = countryName(code), feed = getFeed(`countrycode=${code}`);
  const s = { title, feed, build: () => stationRows(feed, title) };
  open(s);
  fill(s, `No playable stations are listed for ${title} right now.`);
}
async function fill(s, empty) {
  const { feed } = s;
  const refresh = () => { if (s === screen() && !inPlayer) render(); };
  if (feed.items.length) return;
  s.note = 'Finding stations…'; s.retry = null; refresh();
  try {
    while (!feed.items.length && !feed.done) await loadMore(feed);
    s.note = empty;
  } catch {
    s.note = "Can't reach the station directory. Check your connection.";
    s.retry = () => fill(s, empty);
  }
  refresh();
}

/* ---------- Search ---------- */
function openSearch() {
  inPlayer = false; setVolumeMode(false);
  if (!screen().search) {
    $('q').value = '';
    open({ title: 'Search', search: true, note: 'Type a country or station name.', build() {
      return [...countryRows(this.codes || []), ...(this.feed ? stationRows(this.feed, 'Search') : [])];
    } });
  }
  $('q').focus();
}
const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
$('q').addEventListener('input', () => {
  const s = screen(), t = plain($('q').value.trim());
  s.feed = null; s.sel = 0; s.retry = null;
  s.codes = t ? ALL_CODES.filter((c) => plain(countryName(c)).includes(t)).slice(0, 8) : [];
  s.note = t ? 'Press Go to search stations.' : 'Type a country or station name.';
  render();
});
$('searchForm').addEventListener('submit', (e) => { e.preventDefault(); runSearch(); });
function runSearch() {
  const s = screen(), t = $('q').value.trim();
  if (!t) return;
  $('q').blur();
  s.feed = getFeed(`name=${encodeURIComponent(t)}`);
  render();
  fill(s, `No stations match “${t}”.`);
}

/* ---------- Player ---------- */
let current = null, feedNow = null, index = 0, feedTitle = '';
let wantPlay = false, state = 'idle', token = 0, retried = false;
let tuneTimer, waitTimer, volumeMode = false, volumeTimer;

function tuneTo(feed, i, title) {
  const same = current && feed.items[i].url === current.url;
  feedNow = feed; index = i; feedTitle = title; current = feed.items[i];
  inPlayer = true;
  show();
  if (!(same && wantPlay)) start();
}
function step(d) {
  const next = index + d;
  if (!feedNow || next < 0 || next >= feedNow.items.length) return;
  index = next; current = feedNow.items[index];
  // Spin freely; only connect once the wheel rests.
  halt(); wantPlay = true; state = 'tuning';
  drawPlayer(d);
  clearTimeout(tuneTimer);
  tuneTimer = setTimeout(start, 500);
  if (index > feedNow.items.length - 15) loadMore(feedNow).then(() => inPlayer && drawPlayer(), () => {});
}
function halt() {
  token++;
  clearTimeout(tuneTimer); clearTimeout(waitTimer);
  audio.pause(); audio.removeAttribute('src'); audio.load();
}
function start(isRetry) {
  halt();
  retried = isRetry === true;
  wantPlay = true; state = 'tuning';
  drawState();
  const mine = token;
  audio.src = current.url;
  audio.play().catch((e) => {
    if (mine !== token) return;
    if (e.name === 'NotAllowedError') { stop(); state = 'blocked'; drawState(); } else fail();
  });
  waitTimer = setTimeout(() => mine === token && fail(), 15000);
}
function stop() { halt(); wantPlay = false; state = 'idle'; drawState(); }
function fail() { halt(); wantPlay = false; state = 'bad'; drawState(); }
const toggle = () => (wantPlay ? stop() : start());

audio.addEventListener('playing', () => {
  if (!wantPlay || !audio.getAttribute('src')) return;
  clearTimeout(waitTimer);
  if (state !== 'live') {
    state = 'live';
    if (saved.last?.url !== current.url) { saved.last = current; save(); }
    if (!retried && current.id) fetch(`https://${hosts[0]}.api.radio-browser.info/json/url/${current.id}`).catch(() => {}); // directory's play count
  }
  drawState();
});
audio.addEventListener('waiting', () => {
  if (state !== 'live') return;
  state = 'tuning'; drawState();
  const mine = token;
  clearTimeout(waitTimer);
  waitTimer = setTimeout(() => mine === token && dropped(), 15000);
});
// A live stream that ends or errors mid-play gets one reconnect.
function dropped() { if (wantPlay && !retried) start(true); else fail(); }
audio.addEventListener('ended', dropped);
audio.addEventListener('error', () => {
  if (!audio.getAttribute('src') || !wantPlay) return;
  if (state === 'live') dropped(); else fail();
});
audio.addEventListener('timeupdate', () => { if (retried && state === 'live' && audio.currentTime > 30) retried = false; });

function drawPlayer(dir = 0) {
  if (!current) return;
  $('name').textContent = current.name;
  $('place').textContent = current.cc ? countryName(current.cc) : '';
  const strip = $('strip'), total = feedNow.items.length;
  strip.textContent = '';
  for (let k = -3; k <= 3; k++) {
    const n = index + k;
    if (n < 0 || n >= total) continue;
    const s = document.createElement('span');
    s.textContent = n + 1;
    s.style.left = `${90 + k * 60}px`;
    strip.append(s);
  }
  strip.classList.remove('slide');
  strip.style.transform = `translateX(${dir * 60}px)`;
  strip.offsetWidth; // commit the start position before easing to rest
  strip.classList.add('slide');
  strip.style.transform = 'translateX(0)';
  $('fav').setAttribute('aria-pressed', isFav());
  drawState();
}
function drawState() {
  const st = $('status');
  st.className = state === 'bad' ? 'bad' : '';
  st.textContent = volumeMode ? `Volume ${Math.round(audio.volume * 100)}%`
    : { idle: 'Stopped', blocked: 'Tap play to listen', tuning: 'Tuning…', live: 'On air', bad: 'No signal. Try the next station.' }[state];
  $('play').classList.toggle('on', wantPlay);
  $('play').setAttribute('aria-label', wantPlay ? 'Stop' : 'Play');
  $('mini').classList.toggle('on', state === 'live');
  if (current) $('miniName').textContent = current.name;
}

const isFav = () => !!current && saved.favs.some((f) => f.url === current.url);
$('fav').onclick = () => {
  if (isFav()) saved.favs = saved.favs.filter((f) => f.url !== current.url);
  else saved.favs.unshift(current);
  save();
  $('fav').setAttribute('aria-pressed', isFav());
};

function setVolumeMode(on) {
  volumeMode = on;
  clearTimeout(volumeTimer);
  if (on) volumeTimer = setTimeout(() => setVolumeMode(false), 4000);
  $('vol').setAttribute('aria-pressed', on);
  $('dial').classList.toggle('volume', on);
  $('dial').style.setProperty('--v', audio.volume);
  drawState();
}
function changeVolume(d) {
  audio.volume = Math.max(0, Math.min(1, Math.round(audio.volume * 20 + d) / 20));
  saved.volume = audio.volume; save();
  setVolumeMode(true);
}

/* ---------- Input: wheel, side button, touch, and keyboard for desktop testing ---------- */
function wheel(d) {
  if (!inPlayer) return select(screen().sel + d);
  if (volumeMode) changeVolume(-d); else step(d);
}
function press() {
  if (inPlayer) return toggle();
  const s = screen();
  if (s.search && document.activeElement === $('q') && !s.rows.length) return runSearch();
  if (s.rows.length) s.rows[s.sel].go(); else s.retry?.();
}
addEventListener('scrollUp', () => wheel(-1));
addEventListener('scrollDown', () => wheel(1));
addEventListener('sideClick', press);
addEventListener('longPressStart', back);
addEventListener('keydown', (e) => {
  const typing = e.target === $('q');
  if (e.key === 'ArrowUp') wheel(-1);
  else if (e.key === 'ArrowDown') wheel(1);
  else if (e.key === 'Escape') back();
  else if (e.key === 'Enter' && !typing && !(e.target.closest?.('button') && !e.target.classList.contains('row'))) press();
  else return;
  e.preventDefault();
});
$('back').onclick = back;
$('searchBtn').onclick = openSearch;
$('play').onclick = toggle;
$('vol').onclick = () => setVolumeMode(!volumeMode);
$('mini').onclick = () => { inPlayer = true; show(); };

/* Swipe the dial to tune */
let touchX = null;
$('dial').addEventListener('pointerdown', (e) => { touchX = e.clientX; $('dial').setPointerCapture(e.pointerId); });
$('dial').addEventListener('pointermove', (e) => {
  if (touchX === null) return;
  const d = e.clientX - touchX;
  if (Math.abs(d) >= 40) { touchX = e.clientX; if (volumeMode) changeVolume(d > 0 ? 1 : -1); else step(d > 0 ? -1 : 1); }
});
for (const ev of ['pointerup', 'pointercancel']) $('dial').addEventListener(ev, () => { touchX = null; });
$('dial').style.touchAction = 'none';

loadSaved().finally(() => { audio.volume = saved.volume ?? 1; open(home); });
