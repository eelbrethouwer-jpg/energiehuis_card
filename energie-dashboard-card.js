// Energie-dashboardkaart voor Home Assistant. Alleen lezen: de kaart roept nooit een service aan en bedient niets.
// Elke waarde in de instellingen is een sensornaam, {entity, attribute} of een Home Assistant-template met {{ }}.
(() => {
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const EMPTY = new Set(['', 'unknown', 'unavailable', 'none', 'nan', 'null', 'undefined']);
const clean = v => v == null || EMPTY.has(String(v).trim().toLowerCase()) ? null : v;
const num = v => { v = clean(v); if (v === null) return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const nl = (v, d = 0) => v === null ? '—' : v.toLocaleString('nl-NL', {minimumFractionDigits: d, maximumFractionDigits: d});
const eur = v => v === null ? '—' : '€\u00a0' + nl(v, Math.abs(v) >= 100 ? 0 : 2);
const watt = v => v === null ? '—' : Math.abs(v) >= 1000 ? nl(v / 1000, 1) + ' kW' : nl(v) + ' W';
const kwh = v => v === null ? '—' : nl(v, Math.abs(v) >= 100 ? 0 : 1) + ' kWh';
const TZ = {timeZone: 'Europe/Amsterdam'};
const clock = d => d.toLocaleTimeString('nl-NL', {hour: '2-digit', minute: '2-digit', ...TZ});
const dayKey = d => d.toLocaleDateString('sv', TZ);
const dayName = (d, now) => { const k = dayKey(d); return k === dayKey(now) ? 'vandaag' : k === dayKey(new Date(+now + 864e5)) ? 'morgen' : d.toLocaleDateString('nl-NL', {weekday: 'long', ...TZ}); };
const date = v => { v = clean(v); if (v === null) return null; const d = new Date(typeof v === 'number' ? v : /^\d{4}-\d\d-\d\d \d/.test(v) ? v.replace(' ', 'T') : v); return isNaN(d) ? null : d; };
const COLOR = {good: '#34d399', mid: '#fbbf24', bad: '#fb7185', info: '#38bdf8', off: '#64748b'};
const WORD = {good: 'Goedkoop', mid: 'Gemiddeld', bad: 'Duur', off: 'Onbekend'};
const PAGES = ['vandaag', 'auto', 'energie', 'huis', 'meer', 'adviezen'];
const ICON = {
  flame: 'M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 1-3-1-6 1-10M5 20h14v2H5z', temp: 'M10 3a3 3 0 0 1 6 0v9.500a5 5 0 1 1-6 0zm3 2a1 1 0 0 0-1 1v8.200a3 3 0 1 0 2 0V6a1 1 0 0 0-1-1', drop: 'M12 2s7 8 7 13a7 7 0 0 1-14 0c0-5 7-13 7-13', moon: 'M20 14A8.500 8.500 0 0 1 10 4a8.500 8.500 0 1 0 10 10', chart: 'M4 20V10h4v10zm6 0V4h4v16zm6 0v-7h4v7z', tool: 'M21 7a5 5 0 0 1-6.500 4.800L7 19.300A2 2 0 0 1 4.700 17l7.500-7.500A5 5 0 0 1 19 4l-3 3 1 1 3-3c.600.600 1 1.300 1 2', book: 'M4 4h7v16H4zm9 0h7v16h-7z', arrow: 'm9 5 7 7-7 7-1.500-1.500L13 12 7.500 6.500z',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z', sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10M11 1h2v4h-2zM11 19h2v4h-2zM1 11h4v2H1zM19 11h4v2h-4z', house: 'M12 3 2 12h3v8h5v-6h4v6h5v-8h3z',
  grid: 'M8 2h8l1 5h4v2h-3.600l2.600 13h-2l-1.200-6H7.200L6 22H4L6.600 9H3V7h4zM9 7h6l-.600-3H9.600zM8.600 9l-1 5h8.800l-1-5z', car: 'M5 11 6.500 6.500A2 2 0 0 1 8.400 5h7.200a2 2 0 0 1 1.900 1.500L19 11a2 2 0 0 1 2 2v6h-3v-2H6v2H3v-6a2 2 0 0 1 2-2m2 0h10l-1-4H8z',
  tip: 'M9 21h6v-2H9zM12 2a7 7 0 0 0-4 12.700V17h8v-2.300A7 7 0 0 0 12 2', warn: 'M1 21h22L12 2zM13 18h-2v-2h2zm0-4h-2v-4h2z', check: 'M9 16.200 4.800 12l-1.400 1.400L9 19 21 7l-1.400-1.400z', wash: 'M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2m1 2v2h3V4zM12 8a6 6 0 1 0 0 12 6 6 0 0 0 0-12m0 3a3 3 0 1 1 0 6 3 3 0 0 1 0-6'
};
const icon = (n, c = 'currentColor', s = 20) => `<svg class="i" viewBox="0 0 24 24" width="${s}" height="${s}" aria-hidden="true"><path fill="${c}" d="${ICON[n] || ICON.bolt}"/></svg>`;
const ring = (pct, color, label, size = 74) => { const r = 32, c = 2 * Math.PI * r, p = pct === null ? 0 : Math.max(0, Math.min(1, pct)); return `<svg class="ring" viewBox="0 0 80 80" width="${size}" height="${size}" role="img" aria-label="${esc(label)}"><circle cx="40" cy="40" r="${r}" fill="none" stroke="#ffffff17" stroke-width="8"/>${p ? `<circle cx="40" cy="40" r="${r}" fill="none" stroke="${color}" stroke-width="8" stroke-linecap="${p > .9 ? 'butt' : 'round'}" stroke-dasharray="${c * p} ${c}" transform="rotate(-90 40 40)"/>` : ''}<text x="40" y="46" text-anchor="middle">${esc(label)}</text></svg>`; };

const CSS = `
:host{display:block}*{box-sizing:border-box}
.w{container-type:inline-size;font-family:var(--primary-font-family,Inter,Roboto,system-ui,sans-serif);color:#f1f5f9;background:radial-gradient(90% 420px at 85% -60px,var(--glow),transparent 70%),#0a0f1a;border-radius:var(--edc-radius,28px);padding:16px;-webkit-font-smoothing:antialiased}
.g{display:grid;gap:14px;max-width:1080px;margin:auto}
.c{background:linear-gradient(160deg,#ffffff12,#ffffff08);border:1px solid #ffffff14;border-radius:24px;padding:18px;min-width:0}
.c[data-more],.c[data-nav]{cursor:pointer}.c:focus-visible{outline:2px solid #7dd3fc}
.hero{padding:22px 20px 16px;background:linear-gradient(155deg,color-mix(in srgb,var(--tone) 30%,#0f172a),#0f172a 75%);border-color:color-mix(in srgb,var(--tone) 35%,transparent)}
.pill{display:inline-flex;align-items:center;gap:7px;border-radius:99px;padding:5px 12px;font-size:13px;font-weight:650;background:#00000040}.pill:before{content:"";width:9px;height:9px;border-radius:9px;background:var(--tone);box-shadow:0 0 12px var(--tone)}
.top{display:flex;justify-content:space-between;align-items:center;gap:10px;color:#cbd5e1;font-size:14px}
.big{font-size:68px;line-height:1;font-weight:750;letter-spacing:-3px;margin:16px 0 8px}.big{white-space:nowrap}.big small{font-size:clamp(17px,6cqi,24px);letter-spacing:0;font-weight:600;color:#cbd5e1;margin-left:8px}
.nw{white-space:nowrap}.mid{font-size:clamp(24px,8.2cqi,38px);line-height:1.1;font-weight:750;letter-spacing:-1px;margin:14px 0 6px}
.sub{color:#cbd5e1;font-size:16px;line-height:1.4}.sub b{color:#fff}
.mut{color:#94a3b8;font-size:13px}.ttl{color:#94a3b8;font-size:13px;font-weight:600;margin-bottom:10px}
.bars{display:flex;align-items:flex-end;gap:2px;height:112px;margin-top:18px;border-bottom:1px solid #ffffff1f}.bars i{flex:1;height:100%;display:flex;align-items:flex-end;justify-content:center;cursor:pointer}.bars i:before{content:"";width:100%;max-width:24px;height:var(--h);background:var(--b);border-radius:4px 4px 0 0;opacity:.72}.bars i.now:before,.bars i.sel:before,.bars i:hover:before{opacity:1;box-shadow:0 0 16px var(--b)}
.ax{display:flex;justify-content:space-between;margin-top:6px}.lg{display:flex;gap:14px;flex-wrap:wrap;margin-top:10px}.lg span{display:flex;align-items:center;gap:6px}.lg i{width:9px;height:9px;border-radius:3px}
.two{display:grid;grid-template-columns:1fr 1fr;gap:14px}.tile{display:flex;align-items:center;gap:13px;padding:15px}.tile b{display:block;font-size:17px}.ring text{fill:#fff;font-size:19px;font-weight:750;font-family:inherit}.ring{flex:none}
.flow svg{display:block;width:100%;max-width:400px;margin:auto;height:auto}.flow text{fill:#f1f5f9;font-family:inherit}.flow .l{fill:#94a3b8}
.dash{stroke-dasharray:2 12;stroke-linecap:round;animation:f 1.1s linear infinite}@keyframes f{to{stroke-dashoffset:-14}}@media(prefers-reduced-motion:reduce){.dash{animation:none}}
.row{display:flex;gap:13px;align-items:flex-start}.row b{display:block;font-size:17px;line-height:1.3}.row+.row{margin-top:14px;padding-top:14px;border-top:1px solid #ffffff14}
.ic{flex:none;width:42px;height:42px;border-radius:14px;display:grid;place-items:center;background:color-mix(in srgb,var(--tone) 20%,transparent);color:var(--tone)}
.st{display:grid;grid-template-columns:repeat(auto-fit,minmax(84px,1fr));gap:12px}.st b{display:block;font-size:21px;letter-spacing:-.5px}
.line{position:relative;height:16px;background:#ffffff14;border-radius:9px;margin:20px 0 8px}.line i{position:absolute;top:0;bottom:0;border-radius:9px;background:${COLOR.good};box-shadow:0 0 18px ${COLOR.good}88}
.line u{position:absolute;top:-5px;bottom:-5px;width:3px;margin-left:-3px;border-radius:3px;background:#f1f5f9}
@container (min-width:760px){.g.split{grid-template-columns:1.25fr 1fr;align-items:start}.g.split>.col{display:grid;gap:14px}.big{font-size:92px}.bars{height:150px}}
@container (max-width:759px){.col{display:contents}.v>.col>*{order:3}.v>.col>.hero,.v>.col>.al{order:0}.v>.col>.a{order:1}.v>.col>.flow{order:2}}
@container (max-width:350px){.two{grid-template-columns:1fr}}`;

class EnergieDashboardCard extends HTMLElement {
  setConfig(c) {
    if (!PAGES.includes(c.page)) throw new Error('Kies page: ' + PAGES.join(', '));
    this._stop(); this._c = c; this._t = {}; this._stat = {}; this._html = ''; if (!this.shadowRoot) this._init(); if (this.isConnected) this._start();
  }
  set hass(h) { const first = !this._h; this._h = h; if (first) this._start(); this._draw(); }
  getCardSize() { return 12; }
  getGridOptions() { return {columns: 'full'}; }
  connectedCallback() { this._start(); this._timer = setInterval(() => { if (Date.now() - (this._at || 0) > 18e5) this._load(); this._draw(); }, 6e4); }
  disconnectedCallback() { clearInterval(this._timer); this._stop(); }
  _init() {
    const r = this.attachShadow({mode: 'open'}); r.innerHTML = `<style>${CSS}</style><div class="w"></div>`;
    const act = e => {
      const bar = e.target.closest?.('[data-bar]'); if (bar) { this._sel = bar.dataset.bar; this._draw(); return; }
      if (e.type === 'pointerover') return;
      const el = e.target.closest?.('[data-more],[data-nav]'); if (!el) return;
      if (el.dataset.nav) { history.pushState(null, '', el.dataset.nav); window.dispatchEvent(new CustomEvent('location-changed', {detail: {replace: false}})); }
      else this.dispatchEvent(new CustomEvent('hass-more-info', {bubbles: true, composed: true, detail: {entityId: el.dataset.more}}));
    };
    r.addEventListener('click', act); r.addEventListener('pointerover', act); r.addEventListener('keydown', e => { if (e.key === 'Enter') act(e); });
  }
  // Templates worden door Home Assistant zelf uitgerekend (zelfde manier als de tekstkaart).
  _start() {
    if (this._subs || !this._h || !this._c || !this.isConnected) return; this._subs = [];
    const found = new Set(); (function walk(v) { if (typeof v === 'string') { if (v.includes('{{') || v.includes('{%')) found.add(v); } else if (v && typeof v === 'object') Object.values(v).forEach(walk); })(this._c);
    for (const t of found) this._subs.push(this._h.connection.subscribeMessage(m => { this._t[t] = m.error ? null : m.result; this._draw(); }, {type: 'render_template', template: t}).catch(() => { this._t[t] = null; }));
    this._load();
  }
  _stop() { for (const s of this._subs || []) Promise.resolve(s).then(u => typeof u === 'function' && u()); this._subs = null; }
  // Dagcijfers uit de statistieken van Home Assistant (alleen lezen), hooguit eens per half uur.
  async _load() {
    const ids = [...new Set(['km_entity', 'solar_day_entity', 'grid_day_entity', 'gas_day_entity', 'practice_day_entity'].map(k => this._c[k]).filter(Boolean))]; if (!ids.length || !this._h) return;
    this._at = Date.now();
    try { const r = await this._h.callWS({type: 'recorder/statistics_during_period', start_time: new Date(Date.now() - 13 * 864e5).toISOString(), statistic_ids: ids, period: 'day', types: ['change']}); for (const i of ids) this._stat[i] = (r[i] || []).filter(x => typeof x.change === 'number' && date(x.start)).slice(-14); this._draw(); } catch { /* geen statistieken: het blok blijft weg */ }
  }
  _days(k, title, unit, color, d = 0) {
    const l = this._stat[this._c[k]]; if (!l?.length) return ''; const top = Math.max(...l.map(x => x.change), 0), key = x => k + +date(x.start), sel = l.find(x => key(x) === this._sel);
    const dm = x => date(x.start).toLocaleDateString('nl-NL', {day: 'numeric', month: 'short', ...TZ}), say = v => nl(v, d) + ' ' + unit;
    return `<div class="c"><div class="top" style="font-size:13px;color:#94a3b8"><b>${esc(title)}</b><span style="color:#f1f5f9">${sel ? `${dm(sel)} · ${say(sel.change)}` : ''}</span></div><div class="bars" style="height:100px" role="img" aria-label="${esc(title)}, meeste ${say(top)}">${l.map(x => `<i data-bar="${key(x)}" title="${dm(x)} · ${say(x.change)}" class="${sel === x ? 'sel' : ''}" style="--h:${top > 0 ? Math.max(1, 100 * x.change / top) : 1}%;--b:${color}"></i>`).join('')}</div><div class="ax mut"><span>${dm(l[0])}</span><span>meeste ${say(top)}</span><span>${dm(l.at(-1))}</span></div></div>`;
  }
  _raw(ref) {
    if (ref == null) return null; if (typeof ref === 'number') return ref;
    if (typeof ref === 'string') { if (ref.includes('{{') || ref.includes('{%')) return clean(this._t[ref]); return /^[a-z_]+\.[a-z0-9_]+$/.test(ref) ? clean(this._h.states[ref]?.state) : ref; }
    const s = this._h.states[ref.entity]; return s && !EMPTY.has(s.state) ? clean(ref.attribute ? s.attributes[ref.attribute] : s.state) : null;
  }
  n(k) { return num(this._raw(this._c[k])); }
  s(k) { return this._raw(this._c[k]); }
  d(k) { return date(this._raw(this._c[k])); }
  _id(k) { const r = this._c[k]; return typeof r === 'string' && /^[a-z_]+\.[a-z0-9_]+$/.test(r) ? r : r?.entity; }
  _tap(k) { const i = this._id(k); return i ? `data-more="${esc(i)}" tabindex="0" role="button"` : ''; }
  // Uurprijzen in ct vanaf dit uur. Kwartierprijzen worden per uur gemiddeld.
  _prices(now) {
    const p = this._c.prices; if (!p) return []; let list = p.attribute ? this._h.states[p.entity]?.attributes?.[p.attribute] : this._raw(p.template);
    if (typeof list === 'string') try { list = JSON.parse(list); } catch { return []; }
    if (!Array.isArray(list)) return []; const by = new Map(), from = Math.floor(now / 36e5) * 36e5;
    for (const x of list) { const t = date(x[p.time || 'start']), v = num(x[p.value || 'price']); if (!t || v === null) continue; const h = Math.floor(t / 36e5) * 36e5; if (h >= from) (by.get(h) || by.set(h, []).get(h)).push(v * (p.factor ?? 100)); }
    return [...by].sort((a, b) => a[0] - b[0]).slice(0, 36).map(([t, a]) => ({t: new Date(t), v: a.reduce((s, x) => s + x, 0) / a.length}));
  }
  _tone(v, list) {
    if (v === null) return 'off'; const c = this._c, all = list.map(x => x.v), lo = Math.min(...all), hi = Math.max(...all);
    const a = c.cheap_below ?? (all.length ? lo + (hi - lo) / 3 : null), b = c.expensive_from ?? (all.length ? lo + 2 * (hi - lo) / 3 : null);
    return a === null || b === null ? 'off' : v < a ? 'good' : v >= b ? 'bad' : 'mid';
  }
  _bars(list, now) {
    if (!list.length) return '<p class="mut">Uurprijzen zijn nu niet beschikbaar.</p>';
    const top = Math.max(...list.map(x => x.v)), low = list.reduce((a, b) => b.v < a.v ? b : a), sel = list.find(x => String(+x.t) === this._sel), mid = list[Math.floor((list.length - 1) / 2)];
    const say = x => `${dayName(x.t, now)} ${clock(x.t)} · ${nl(x.v, 1)} ct`;
    return `<div class="bars" role="img" aria-label="Stroomprijs per uur, laagste ${esc(say(low))}">${list.map((x, i) => `<i data-bar="${+x.t}" class="${i ? '' : 'now'} ${sel === x ? 'sel' : ''}" title="${esc(say(x))}" style="--h:${Math.max(3, 100 * x.v / top)}%;--b:${COLOR[this._tone(x.v, list)]}"></i>`).join('')}</div>
      <div class="ax mut"><span>Nu</span><span>${clock(mid.t)}</span><span>${clock(list.at(-1).t)}</span></div>
      <div class="lg mut">${['good', 'mid', 'bad'].map(k => `<span><i style="background:${COLOR[k]}"></i>${WORD[k]}</span>`).join('')}<span style="margin-left:auto;color:#f1f5f9">${sel ? esc(say(sel)) : ''}</span></div>`;
  }
  _flow(bare = false) {
    const sun = this.n('solar_w'), grid = this.n('grid_w'), house = this.n('house_w'), car = this.n('car_w');
    const node = (x, y, ic, c, l, v) => `<circle cx="${x}" cy="${y}" r="25" fill="#111a2b" stroke="${c}" stroke-width="2"/><g transform="translate(${x - 11} ${y - 11}) scale(.92)"><path fill="${c}" d="${ICON[ic]}"/></g><text x="${x}" y="${y + 43}" text-anchor="middle" font-size="15" font-weight="700">${esc(v)}</text><text class="l" x="${x}" y="${y + 59}" text-anchor="middle" font-size="12">${esc(l)}</text>`;
    const link = (d, on, c) => `<path d="${d}" fill="none" stroke="#ffffff1c" stroke-width="2"/>${on ? `<path class="dash" d="${d}" fill="none" stroke="${c}" stroke-width="5"/>` : ''}`;
    const back = grid !== null && grid < 0, on = v => v !== null && Math.abs(v) >= 20;
    return `<div class="${bare ? '' : 'c '}flow">${bare ? '' : '<div class="ttl">Nu in huis</div>'}<svg viewBox="0 0 340 178" role="img" aria-label="Zon ${watt(sun)}, net ${watt(grid)}, huis ${watt(house)}, auto ${watt(car)}">
      ${link('M65 32C125 32 115 82 144 84', on(sun), '#fbbf24')}${link(back ? 'M144 96C115 98 125 118 65 118' : 'M65 118C125 118 115 98 144 96', on(grid), back ? '#34d399' : '#a78bfa')}${link('M196 90H249', on(car), '#38bdf8')}
      ${node(40, 28, 'sun', '#fbbf24', '', '')}${node(40, 122, 'grid', '#a78bfa', '', '')}${node(170, 90, 'house', '#f1f5f9', 'Huis', watt(house))}${node(275, 90, 'car', '#38bdf8', 'Auto', watt(car))}
      <text x="80" y="16" font-size="15" font-weight="700">${esc(watt(sun))}</text>
      <text class="l" x="40" y="68" text-anchor="middle" font-size="12">Zon</text><text class="l" x="40" y="164" text-anchor="middle" font-size="12">Net</text><text x="78" y="150" font-size="15" font-weight="700">${esc(watt(grid === null ? null : Math.abs(grid)))}</text><text class="l" x="78" y="166" font-size="12">${grid === null ? '' : back ? 'terug naar het net' : 'van het net'}</text></svg></div>`;
  }
  _grid(title, l) {
    if (!l?.length) return ''; const show = m => { const r = this._raw(m.value), v = num(r); return m.unit === '€' ? eur(v) : v === null ? esc(m.unit ? '—' : r ?? '—') : nl(v, m.decimals ?? 0) + '\u00a0' + esc(m.unit || ''); };
    return `<div class="c"><div class="ttl">${esc(title)}</div><div class="st" style="grid-template-columns:1fr 1fr">${l.map(m => `<div><b>${show(m)}</b><span class="mut">${esc(m.name)}</span></div>`).join('')}</div></div>`;
  }
  _tile(ic, tone, value, label, tap = '') { return `<div class="c tile" style="--tone:${tone}" ${tap}><span class="ic">${icon(ic)}</span><div><b>${esc(value)}</b><span class="mut">${esc(label)}</span></div></div>`; }
  _advice(now, {max = 2, channels = null, full = false} = {}) {
    const s = this._h.states[this._c.advice_entity || 'sensor.energiehuis_energy_agent_adviezen']; if (!s || EMPTY.has(s.state)) return ''; const tap = full || !this._c.advice_path ? `data-more="${esc(s.entity_id)}"` : `data-nav="${esc(this._c.advice_path)}"`;
    const l = (s.attributes.advice || []).filter(a => !(date(a.validUntil) <= now) && (!channels || channels.includes(a.channel))).slice(0, max); if (!l.length) return '';
    return `<div class="c" ${tap} tabindex="0" role="button"><div class="ttl">Advies van de Energy Agent</div>${l.map(a => `<div class="row" style="--tone:${a.tone === 'good' ? COLOR.good : a.tone === 'watch' ? COLOR.mid : '#38bdf8'}"><span class="ic">${icon(a.tone === 'good' ? 'check' : 'tip')}</span><div><b>${esc(a.title)}</b><span class="mut">${esc(a.text)}</span>${full && a.action ? `<div class="mut" style="color:#f1f5f9;margin-top:4px">${esc(a.action)}</div>` : ''}${full && a.basis ? `<div class="mut" style="margin-top:4px">${esc(a.basis)}</div>` : ''}</div></div>`).join('')}</div>`;
  }
  _vandaag(now) {
    const list = this._prices(now), price = this.n('price_ct') ?? list[0]?.v ?? null, t = this._tone(price, list), low = list.length ? list.reduce((a, b) => b.v < a.v ? b : a) : null;
    const pct = this.n('car_pct'), spent = this.n('budget_spent'), total = this.n('budget_total'), use = spent !== null && total > 0 ? spent / total : null, bc = use === null ? COLOR.off : use > 1 ? COLOR.bad : use > .9 ? COLOR.mid : COLOR.good;
    const alerts = (this._c.alerts || []).map(a => this._raw(a)).filter(Boolean).slice(0, 3), ap = this._c.appliances || [], nav = this._c.auto_path ? `data-nav="${esc(this._c.auto_path)}" tabindex="0" role="button"` : this._tap('car_pct');
    return [t, `<div class="g split v"><div class="col"><div class="c hero"><div class="top"><span>Stroomprijs nu</span><span class="pill">${WORD[t]}</span></div><div class="big">${nl(price, 1)}<small>ct per kWh</small></div>${low ? `<div class="sub">Goedkoopst: <b>${dayName(low.t, now)} ${clock(low.t)}</b> voor <b>${nl(low.v, 1)} ct</b></div>` : ''}${this._bars(list, now)}</div>
      ${alerts.length ? `<div class="c al" style="border-color:#fbbf2455">${alerts.map(a => `<div class="row" style="--tone:${COLOR.mid};align-items:center"><span class="ic">${icon('warn')}</span><b>${esc(a)}</b></div>`).join('')}</div>` : ''}${this._flow()}</div>
      <div class="col"><div class="two a"><div class="c tile" ${nav}>${ring(pct === null ? null : pct / 100, '#38bdf8', pct === null ? '—' : nl(pct) + '%')}<div><b>Auto</b><span class="mut">${esc(this.s('car_line') || '')}</span></div></div>
      <div class="c tile" ${this._tap('budget_spent')}>${ring(use, bc, use === null ? '—' : nl(use * 100) + '%')}<div><b>${eur(spent)}</b><span class="mut">budget ${eur(total)}</span></div></div></div>
      ${this._advice(now)}
      ${ap.length ? `<div class="two">${ap.map(a => `<div class="c tile" style="--tone:#38bdf8"><span class="ic">${icon('wash')}</span><div><b>${esc(this._raw(a.value) || '—')}</b><span class="mut">${esc(a.name)}</span></div></div>`).join('')}</div>` : ''}
      <div class="c"><div class="ttl">Vandaag verbruikt</div><div class="st"><div><b>${eur(this.n('today_cost'))}</b><span class="mut">stroom</span></div><div><b>${kwh(this.n('today_kwh'))}</b><span class="mut">van het net</span></div><div><b>${this.n('today_gas') === null ? '—' : nl(this.n('today_gas'), 1) + ' m³'}</b><span class="mut">gas</span></div></div></div></div></div>`];
  }
  _energie(now) {
    const sun = this.n('solar_w'), grid = this.n('grid_w'), share = sun === null || grid === null ? null : grid <= 0 ? (sun > 0 ? 1 : null) : Math.max(0, sun) / (Math.max(0, sun) + grid), t = share === null ? 'off' : share >= .5 ? 'good' : 'info';
    const spent = this.n('budget_spent'), total = this.n('budget_total'), exp = this.n('budget_expected'), over = exp !== null && total !== null ? exp - total : null, max = Math.max(spent || 0, total || 0, exp || 0, 1), sb = this.n('standby_w'), list = this._prices(now);
    return [t, `<div class="g split"><div class="col"><div class="c hero"><div class="top"><span>Nu van eigen zon</span><span class="pill">${share === null ? 'Onbekend' : grid <= 0 ? 'Je levert terug' : sun < 20 ? 'Geen zon' : 'Zon helpt mee'}</span></div><div class="big">${share === null ? '—' : nl(share * 100)}<small>%</small></div>${this._flow(true)}</div>
      ${this._advice(now, {channels: ['solar', 'gridImportKwh', 'gridExportKwh', 'anomaly', 'house']})}${this._days('solar_day_entity', 'Zonnestroom per dag', 'kWh', '#fbbf24', 1)}</div>
      <div class="col">${total === null ? '' : `<div class="c" ${this._tap('budget_spent')}><div class="top"><span class="ttl" style="margin:0">Stroombudget deze maand</span><span class="pill" style="--tone:${over === null ? COLOR.off : over > 0 ? COLOR.bad : COLOR.good}">${over === null ? 'Verwachting onbekend' : over > 0 ? 'Boven budget' : 'Binnen budget'}</span></div><div class="mid">${eur(spent)}</div><div class="line" style="margin-top:14px"><i style="left:0;width:${100 * (spent || 0) / max}%;background:#38bdf8;box-shadow:none"></i><u style="left:${100 * total / max}%"></u></div><div class="ax mut"><span>budget ${eur(total)}</span><span>verwacht ${eur(exp)}</span></div></div>`}
      ${list.length ? `<div class="c"><div class="ttl">Stroomprijs per uur</div>${this._bars(list, now)}</div>` : ''}
      ${sb === null ? '' : this._tile('moon', '#a78bfa', watt(sb), this._c.standby_label || 'sluipverbruik afgelopen nacht', this._tap('standby_w'))}
      ${this._days('grid_day_entity', 'Stroom van het net per dag', 'kWh', '#a78bfa', 1)}</div></div>`];
  }
  _huis(now) {
    const room = this.n('room_temp'), goal = this.n('target_temp'), out = this.n('outdoor_temp'), next = this.s('next_change'), bar = this.n('water_pressure'), lo = this._c.pressure_min, hi = this._c.pressure_max, bad = bar !== null && ((lo != null && bar < lo) || (hi != null && bar > hi));
    const gas = this.n('gas_today');
    return ['mid', `<div class="g split"><div class="col"><div class="c hero" ${this._c.thermostat ? `data-more="${esc(this._c.thermostat)}" tabindex="0" role="button"` : ''}><div class="top"><span>Binnen</span><span>${out === null ? '' : `Buiten ${nl(out, 1)} °C`}</span></div><div class="big">${nl(room, 1)}<small>°C</small></div><div class="sub">Ingesteld op <b>${goal === null ? '—' : nl(goal, 1) + ' °C'}</b>${next ? `<br>${esc(next)}` : ''}</div></div>
      ${bad ? `<div class="c" style="border-color:#fbbf2455"><div class="row" style="--tone:${COLOR.mid};align-items:center"><span class="ic">${icon('drop')}</span><b>Waterdruk van de cv is ${nl(bar, 1)} bar</b></div></div>` : ''}
      <div class="two">${this._tile('flame', '#fb923c', gas === null ? '—' : nl(gas, 1) + ' m³', 'gas vandaag', this._tap('gas_today'))}${this._tile('flame', '#fb923c', this.n('gas_month') === null ? '—' : nl(this.n('gas_month')) + ' m³', this._c.gas_month_label || 'gas deze maand', this._tap('gas_month'))}</div>
      ${this._days('gas_day_entity', 'Gas per dag', 'm³', '#fb923c', 1)}</div>
      <div class="col">${this._advice(now, {channels: ['gas', 'gasM3', 'practice', 'practiceImportKwh']})}${this._grid('Praktijkruimte', this._c.practice)}${this._days('practice_day_entity', 'Praktijkruimte per dag', 'kWh', '#2dd4bf', 1)}${bar !== null && !bad ? this._tile('drop', '#38bdf8', nl(bar, 1) + ' bar', 'waterdruk cv', this._tap('water_pressure')) : ''}</div></div>`];
  }
  _meer() {
    return ['info', `<div class="g">${(this._c.links || []).map(l => `<div class="c tile" style="--tone:${/^#[0-9a-f]{6}$/i.test(l.color || '') ? l.color : COLOR.info}" data-nav="${esc(l.path)}" tabindex="0" role="button"><span class="ic">${icon(l.icon || 'chart')}</span><div style="flex:1"><b>${esc(l.name)}</b><span class="mut">${esc(l.text || '')}</span></div>${icon('arrow', '#64748b')}</div>`).join('')}</div>`];
  }
  _adviezen(now) {
    const s = this._h.states[this._c.advice_entity || 'sensor.energiehuis_energy_agent_adviezen'], off = !s || EMPTY.has(s.state), list = this._advice(now, {max: 8, full: true}), p = s?.attributes?.practice?.text;
    return [off ? 'off' : 'info', `<div class="g">${list || `<div class="c"><div class="row" style="--tone:${off ? COLOR.off : COLOR.good};align-items:center"><span class="ic">${icon(off ? 'tip' : 'check')}</span><div><b>${off ? 'Adviezen zijn nu niet beschikbaar' : 'Niets opvallends'}</b><span class="mut">${off ? 'Kijk of de Energy Agent Beta draait en adviezen deelt.' : 'Je verbruik ziet er normaal uit.'}</span></div></div></div>`}${!off && p ? `<div class="c"><div class="ttl">Praktijk en buitentemperatuur</div><div class="sub">${esc(p)}</div></div>` : ''}</div>`];
  }
  _auto(now) {
    const pct = this.n('car_pct'), goal = this.n('car_target'), a = this.d('charge_start'), b = this.d('charge_end'), dep = this.d('departure'), need = this.n('charge_kwh'), cost = this.n('charge_cost'), direct = this.n('now_cost');
    const full = pct !== null && goal !== null && pct >= goal, plan = a && b && b > now, ok = full || (plan && dep && b <= dep), t = full || ok ? 'good' : 'mid', win = !dep ? null : +dep - now;
    const day = dayName(a || now, now), head = full ? 'Je auto is klaar' : plan ? `${day[0].toUpperCase() + day.slice(1)}<br><span class="nw">${clock(a)}–${clock(b)}</span>` : 'Nog geen moment bekend', note = this.s('charge_note');
    const pos = x => Math.max(0, Math.min(100, 100 * (x - now) / win));
    const ready = full ? 'Ja, het doel is bereikt' : plan && dep ? (b <= dep ? `Ja, klaar rond ${clock(b)}` : `Nee, pas klaar rond ${clock(b)}`) : 'Nog niet te zeggen';
    return [t, `<div class="g split"><div class="col"><div class="c hero"><div class="top"><span>Goedkoopst laden</span><span class="pill">${full ? 'Klaar' : plan ? 'Gepland' : 'Onbekend'}</span></div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:14px"><div><div class="mid">${head}</div>${full || !plan ? '' : `<div class="sub">Nog <b>${kwh(need)}</b> voor ongeveer <b>${eur(cost)}</b></div>`}</div>${ring(pct === null ? null : pct / 100, '#38bdf8', pct === null ? '—' : nl(pct) + '%', 96)}</div>
      ${plan && win > 0 ? `<div class="line" role="img" aria-label="Laadblok ${clock(a)} tot ${clock(b)}, vertrek ${clock(dep)}"><i style="left:${pos(a)}%;width:${Math.max(3, pos(b) - pos(a))}%"></i></div><div class="ax mut"><span>Nu</span><span>Vertrek ${dayName(dep, now)} ${clock(dep)}</span></div>` : ''}
      ${!full && plan && direct !== null && cost !== null && direct > cost ? `<div class="sub" style="margin-top:12px">Nu laden kost ${eur(direct)}. Wachten scheelt <b>${eur(direct - cost)}</b>.</div>` : ''}${note ? `<div class="mut" style="margin-top:8px">${esc(note)}</div>` : ''}</div>
      <div class="c" style="--tone:${ok ? COLOR.good : COLOR.mid}"><div class="row" style="align-items:center"><span class="ic">${icon(ok ? 'check' : 'warn')}</span><div><span class="mut">Op tijd klaar voor vertrek?</span><b>${ready}</b></div></div></div></div>
      <div class="col">${this._grid('Laden deze maand', this._c.month)}
      ${this._days('km_entity', 'Kilometers per dag', 'km', '#60a5fa')}
      ${this._grid('Over de auto', this._c.car_info)}</div></div>`];
  }
  _draw() {
    if (!this._h || !this._c || !this.shadowRoot) return; const now = this._c.now ? new Date(this._c.now) : new Date();
    let r; try { r = this['_' + this._c.page](now); } catch (e) { r = ['off', `<div class="c">De kaart kon dit niet tonen: ${esc(e.message)}</div>`]; }
    const w = this.shadowRoot.querySelector('.w'); if (r[0] + r[1] === this._html) return; this._html = r[0] + r[1];
    w.style.setProperty('--tone', COLOR[r[0]]); w.style.setProperty('--glow', COLOR[r[0]] + '38'); w.innerHTML = r[1];
  }
}
if (!customElements.get('energie-dashboard-card')) customElements.define('energie-dashboard-card', EnergieDashboardCard);
(window.customCards = window.customCards || []).push({type: 'energie-dashboard-card', name: 'Energie-dashboard', description: 'Energie in één oogopslag. Alleen lezen.'});
})();
