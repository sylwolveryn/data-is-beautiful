/* global d3 */
import { choose, years } from './link.js';
const [D, SRC, STATUS] = await Promise.all(['index', 'sources', 'status'].map(f => fetch(`data/${f}.json`).then(r => (r.ok ? r.json() : null)).catch(() => null))).then(([d, s, ...r]) => { if (!d || !s) throw new Error('data/index.json is missing'); return [d, s.filter(q => q.category !== 'games'), ...r]; });
const $ = id => document.getElementById(id), cause = new Map(D.causes.map(c => [c.id, c])), group = new Map(D.groups.map(g => [g.id, g]));
const OFFICIAL = new Set(['intergovernmental', 'government']), camp = d => (OFFICIAL.has(d.kind) ? 'official' : 'independent');
const CAMP = { official: 'Governments and UN agencies', independent: 'Independent: academics, historians, news, NGOs' };
const KIND = { intergovernmental: 'UN agencies', government: 'Governments', academic: 'Academics', historian: 'Historians', news: 'News organisations', ngo: 'NGOs and advocates', crowd: 'Crowd-sourced' };

// ---------- formatting ----------
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const yr = y => (y < 0 ? `${(-y >= 10000 ? d3.format(',')(-y) : -y)} BC` : String(Math.max(1, y)));
const num = v => { const a = Math.abs(v); return a >= 1e9 ? `${d3.format('.2~f')(v / 1e9)}bn` : a >= 1e6 ? `${d3.format(a >= 1e7 ? '.1~f' : '.2~f')(v / 1e6)}M` : a >= 1e4 ? `${d3.format('.0f')(v / 1e3)}k` : a >= 1 || a === 0 ? d3.format(',.0f')(v) : v.toPrecision(1); };
const parseYear = s => { const m = String(s).trim().match(/^(-)?([\d,]+)\s*(bc|bce)?\s*(ad|ce)?$/i); if (!m) return null; const n = +m[2].replace(/,/g, ''); return m[1] || m[3] ? -n : n; };
const fmtM = v => (S.measure === 'share' ? `${d3.format(v < 1 ? '.2f' : '.1f')(v)}%` : S.measure === 'rate' ? d3.format(v < 10 ? '.1f' : ',.0f')(v) : num(v));
const css = n => getComputedStyle(document.documentElement).getPropertyValue(`--${n}`).trim();

// ---------- state ----------
const PLACE = new Map(D.places.map(p => [p.id, p])), LOADED = new Map();
async function load(id) {
  if (LOADED.has(id)) return; const r = await fetch(`data/geo/${id}.json`); if (!r.ok) throw new Error(`${id}: HTTP ${r.status}`); const g = await r.json();
  for (const d of g.datasets) for (const c of Object.values(d.causes)) c.at = new Map(c.y.map((y, i) => [y, i])); for (const d of g.datasets) if (d.total) d.years = new Set(d.total.y); LOADED.set(id, g);
}
await load('World');
const S = { tab: 'time', geos: ['World'], sel: new Map([['World', new Set(PLACE.get('World').defaults)]]), layout: 'split', merge: 'mean', detail: 'groups', measure: 'deaths', from: 1800, to: 2023, abortion: true, hidden: new Set(), shape: 'stack', cmp: 'violence.war', frame: 2017 };
const inGeo = g => LOADED.get(g).datasets, chosen = g => inGeo(g).filter(d => S.sel.get(g).has(d.id)), popOf = g => LOADED.get(g).population, placeName = g => PLACE.get(g).name, multi = () => S.geos.length > 1;
const list = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);

// ---------- merging datasets ----------
const AGG = { mean: d3.mean, median: d3.median, min: d3.min, max: d3.max };
const REST = { infectious: 'infectious.unspecified', chronic: 'chronic.unspecified', birth: 'birth.infant_any', accidents: 'accidents.unspecified' };
const nearest = (s, y) => { const i = d3.bisector(d => d).left(s.y, y); return i < s.y.length && s.y[i] === y ? s.v[i] : i > 0 && i < s.y.length ? s.v[i - 1] + (s.v[i] - s.v[i - 1]) * (y - s.y[i - 1]) / (s.y[i] - s.y[i - 1]) : s.v[Math.min(i, s.v.length - 1)]; };
/** One place, chosen datasets merged: [{ year, v: {cause: deaths}, denom, pop }] */
function mergePlace(g) {
  const ds = chosen(g), full = ds.filter(d => d.full), real = ds.filter(d => !d.totalOnly), totals = ds.find(d => d.totalOnly), agg = AGG[S.merge], pop = popOf(g), fallback = LOADED.get(g).deaths ?? inGeo(g).find(d => d.full)?.total;
  // With a complete dataset chosen, years it lacks would look like a collapse, so they are left out.
  const years = [...new Set(ds.flatMap(d => Object.values(d.causes).flatMap(c => c.y)))].filter(y => y >= S.from && y <= S.to && (!full.length || full.some(d => d.years.has(y)))).sort((a, b) => a - b), rows = [];
  for (const year of years) {
    const vals = {}, v = {};
    for (const d of real) for (const [id, c] of Object.entries(d.causes)) { const i = c.at.get(year); if (i !== undefined) (vals[id] ??= []).push([d, c.v[i]]); }
    // A "floor" (officially reported only) is averaged in only when nothing more complete exists for that year.
    const pick = a => { const solid = a.filter(([d]) => !d.floor); return agg((solid.length && (S.merge === 'mean' || S.merge === 'median') ? solid : a).map(q => q[1])); };
    const buckets = Object.keys(vals).filter(id => Object.values(REST).includes(id) || (id === 'other.unclassified' && vals[id].some(([d]) => d.residual)));
    for (const id in vals) if (!buckets.includes(id)) v[id] = pick(vals[id]);
    // "Not broken down" buckets already contain causes that only another dataset names: take those out, dataset by dataset.
    for (const b of buckets.sort((p, q) => (p === 'other.unclassified') - (q === 'other.unclassified'))) v[b] = pick(vals[b].map(([d, x]) => {
      const rest = b === 'other.unclassified'; if (rest && !d.residual) return [d, x];
      for (const id in v) if (id !== 'birth.stillborn' && !id.startsWith('abortion') && !d.causes[id]?.at.has(year) && (rest ? !(REST[cause.get(id).group] in d.causes) : REST[cause.get(id).group] === b)) x -= v[id];
      return [d, Math.max(0, x)];
    }));
    const deathSum = () => d3.sum(Object.keys(v).filter(id => !id.startsWith('abortion')), id => v[id]), complete = real.some(d => d.full && d.years.has(year));
    if (!complete && totals?.years.has(year)) v['other.unclassified'] = Math.max(0, nearest(totals.total, year) - deathSum()) + (v['other.unclassified'] || 0);
    if (!S.abortion) delete v['abortion.induced'];
    const known = complete || totals?.years.has(year), covered = fallback && year >= fallback.y[0] && year <= fallback.y.at(-1), ab = v['abortion.induced'] || 0;
    rows.push({ year, v, denom: known ? deathSum() + ab : covered ? nearest(fallback, year) + ab : NaN, pop: pop && year >= pop.y[0] ? nearest(pop, year) : NaN });
  }
  return rows;
}
/** Sum of several places, only for years that all of them cover. */
function addPlaces(parts) {
  const maps = parts.map(rows => new Map(rows.map(r => [r.year, r])));
  return parts[0].filter(r => maps.every(m => m.has(r.year))).map(({ year }) => { const rs = maps.map(m => m.get(year)), v = {}; for (const r of rs) for (const id in r.v) v[id] = (v[id] || 0) + r.v[id]; return { year, v, denom: d3.sum(rs, r => r.denom || NaN) && rs.every(r => r.denom) ? d3.sum(rs, r => r.denom) : NaN, pop: rs.every(r => r.pop) ? d3.sum(rs, r => r.pop) : NaN }; });
}
/** Applies measure and level of detail. */
function finish(id, name, raw, geos) {
  const rows = []; for (const { year, v, denom, pop } of raw) {
    const k = S.measure === 'share' ? 100 / denom : S.measure === 'rate' ? 1e5 / pop : 1; if (!Number.isFinite(k)) continue;
    const out = {}; for (const c in v) { const g = cause.get(c).group, key = S.detail === 'groups' ? g : c; if (S.detail !== 'groups' && S.detail !== 'all' && g !== S.detail) continue; out[key] = (out[key] || 0) + v[c] * k; }
    rows.push({ year, v: out, deaths: denom - (v['abortion.induced'] || 0), abortions: v['abortion.induced'] || 0 });
  }
  const gaps = []; if (id !== 'World') for (let i = 1; i < rows.length; i++) if (rows[i].year - rows[i - 1].year > 1) gaps.push([rows[i - 1].year + 1, rows[i].year - 1]);
  return { id, name, rows, geos, gaps, world: id === 'World' };
}
/** What to draw: one panel per place, or one for all places together. */
function panels(split) {
  if (S.layout === 'sum' && multi() && !split) return S.geos.includes('World') ? [finish('World', 'World', mergePlace('World'), ['World'])] : [finish('sum', S.geos.map(placeName).join(' + '), addPlaces(S.geos.map(mergePlace)), S.geos)];
  return S.geos.map(g => finish(g, placeName(g), mergePlace(g), [g]));
}
const keysOf = ps => { const present = new Set(ps.flatMap(p => p.rows.flatMap(r => Object.keys(r.v)))), at = id => D.groups.findIndex(g => g.id === cause.get(id).group); return (S.detail === 'groups' ? D.groups.map(g => g.id) : D.causes.map(c => c.id).sort((a, b) => at(a) - at(b))).filter(k => present.has(k)); };
const nameOf = k => (group.get(k) || cause.get(k)).name;
const SLOTS = ['infectious', 'chronic', 'birth', 'violence', 'abortion', 'hunger', 'accidents', 'suicide'];
const HUED = { infectious: ['tb', 'influenza', 'covid', 'hiv', 'malaria', 'cholera', 'smallpox', 'plague'] };
/** Hue = group. Within a group, causes are told apart by tint, white gaps and labels. When one group is shown alone, up to 8 causes get their own hue. */
function color(k) {
  if (group.has(k)) return css(k);
  if (S.detail === cause.get(k).group && S.tab !== 'compare') { const [g, c] = k.split('.'), l = HUED[g] || D.causes.filter(q => q.group === g).map(q => q.id.split('.')[1]), i = l.indexOf(c); return i >= 0 && i < 8 ? css(SLOTS[i]) : css('other'); }
  const g = cause.get(k).group, sib = D.causes.filter(c => c.group === g), i = sib.findIndex(c => c.id === k), t = sib.length < 2 ? 0 : (i % 4) * 0.17;
  return d3.interpolateRgb(css(g), css('surface'))(t);
}
const spanLong = () => S.to - S.from > 3000;
/** Long spans use a "years ago" log scale so that recent centuries stay readable. */
function xScale(a, b) {
  if (!spanLong()) return d3.scaleLinear([S.from, S.to], [a, b]);
  const ref = S.to + 30, l = d3.scaleLog([ref - S.from, ref - S.to], [a, b]), f = y => l(ref - y);
  f.invert = p => ref - l.invert(p); f.long = true; return f;
}
function xAxis(svg, x, h, W) {
  let t = x.long ? [-190000, -100000, -50000, -20000, -10000, -5000, -2000, 1, 1000, 1500, 1800, 1900, 1950, 2000].filter(y => y >= S.from && y <= S.to) : d3.ticks(S.from, S.to, Math.min(10, W / 90)).filter(Number.isInteger);
  let last = -99; t = t.filter(y => { const p = x(y); if (p - last < 62) return false; last = p; return true; });
  const g = svg.append('g'); for (const y of t) { g.append('line').attr('x1', x(y)).attr('x2', x(y)).attr('y1', h).attr('y2', h + 5).attr('stroke', css('line')); g.append('text').attr('x', x(y)).attr('y', h + 19).attr('text-anchor', 'middle').text(yr(y)); }
}
const yAxis = (svg, y, x0, x1, fmt, n = 5) => { const g = svg.append('g').attr('class', 'axis').attr('transform', `translate(${x0},0)`).call(d3.axisLeft(y).ticks(n).tickFormat(fmt).tickSize(-(x1 - x0))); g.selectAll('text').attr('x', -8); return g; };
const tip = $('tip');
const showTip = (e, html) => { tip.innerHTML = html; tip.hidden = false; const r = tip.getBoundingClientRect(); tip.style.left = `${Math.max(8, e.clientX + 16 + r.width > innerWidth ? e.clientX - r.width - 16 : e.clientX + 16)}px`; tip.style.top = `${Math.max(8, Math.min(innerHeight - r.height - 8, e.clientY - 20))}px`; };
const hideTip = () => { tip.hidden = true; };
const svgIn = (el, h) => { if (typeof el === 'string') el = $(el); const W = Math.max(300, el.clientWidth); el.replaceChildren(); return [d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${h}`).attr('height', h).attr('role', 'img'), W]; };
const empty = (id, msg) => { $(id).innerHTML = `<p class="sub">${esc(msg)}</p>`; };
const MEASURE = { deaths: 'per year', share: 'as a share of deaths', rate: 'per 100,000 people per year' };
const measureText = () => (S.measure === 'share' && S.abortion ? 'as a share of deaths plus abortions' : MEASURE[S.measure]);

// ---------- over time ----------
/** Splits rows where years are missing, so that no line is drawn across a gap. A lone year becomes a thin column. */
function runs(p) {
  const out = []; let cur = []; for (const r of p.rows) { if (cur.length && !p.world && r.year - cur.at(-1).year > 1) { out.push(cur); cur = []; } cur.push(r); } if (cur.length) out.push(cur);
  return out.map(c => (c.length > 1 ? c.map(r => ({ ...r, x: r.year })) : [{ ...c[0], x: c[0].year - 0.45 }, { ...c[0], x: c[0].year + 0.45 }]));
}
const NONE = 'No data for this choice. Pick another dataset or a wider period.';
/** Adds one titled box per panel to a container and returns the boxes. */
function boxes(id, ps) {
  const c = $(id); c.replaceChildren(); c.classList.toggle('grid', ps.length > 1);
  return ps.map(p => { const b = document.createElement('div'); b.className = 'panel'; if (ps.length > 1 || p.id === 'sum') { const h = document.createElement('h3'); h.textContent = p.name; b.append(h); } const e = document.createElement('div'); b.append(e); c.append(b); return e; });
}
function drawTime() {
  const ps = panels(S.layout === 'lines'), keys = keysOf(ps), where = ps.length === 1 && !ps[0].world ? `, ${ps[0].name}` : '';
  $('timeTitle').textContent = `${S.detail === 'groups' || S.detail === 'all' ? 'Deaths by cause' : nameOf(S.detail)}${where}, ${measureText()}, ${yr(S.from)} to ${yr(S.to)}`;
  $('legend').innerHTML = keys.map(k => `<button data-k="${k}" aria-pressed="${!S.hidden.has(k)}"><i class="key" style="background:${color(k)}"></i>${esc(nameOf(k))}</button>`).join('') + (keys.length > 3 ? '<button data-k="+">Show all</button><button data-k="-">Hide all</button>' : '');
  $('legend').querySelectorAll('button').forEach(b => { b.onclick = () => { const k = b.dataset.k; if (k === '+') S.hidden.clear(); else if (k === '-') keys.forEach(q => S.hidden.add(q)); else S.hidden.has(k) ? S.hidden.delete(k) : S.hidden.add(k); drawTime(); }; });
  const vis = keys.filter(k => !S.hidden.has(k)); if (!$('tableWrap').hidden) drawTable();
  if (keys.length && !vis.length) return empty('timeChart', 'All causes are hidden. Click one above to show it.');
  if (S.layout === 'lines' && multi()) {
    const ab = vis.includes('abortion') || vis.includes('abortion.induced'), what = vis.length <= 3 ? list(vis.map(nameOf)) : vis.length === keys.length ? `${S.detail === 'groups' || S.detail === 'all' ? 'All deaths' : nameOf(S.detail)}${ab ? ' plus abortions' : ''}` : `${vis.length} selected causes${ab ? ', including abortion' : ''}`;
    $('timeTitle').textContent = `${what}, ${measureText()}, ${yr(S.from)} to ${yr(S.to)}`; return drawPlaceLines(ps, vis);
  }
  const total = r => d3.sum(vis, k => r.v[k] || 0), shared = S.measure === 'deaths' ? null : d3.max(ps, p => d3.max(p.rows, total));
  boxes('timeChart', ps).forEach((el, i) => drawPanel(el, ps[i], vis, shared, ps.length > 1 ? 280 : 460));
}
function hoverYears(svg, m, W, H, ys, x, html) {
  const cross = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).attr('stroke', css('ink')).attr('stroke-width', 1).attr('opacity', 0);
  svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).attr('fill', 'transparent').on('pointermove', e => { const i = Math.min(ys.length - 1, d3.bisectCenter(ys, x.invert(d3.pointer(e, svg.node())[0]))); cross.attr('x1', x(ys[i])).attr('x2', x(ys[i])).attr('opacity', 0.5); showTip(e, html(i)); }).on('pointerleave', () => { hideTip(); cross.attr('opacity', 0); });
}
const tipTable = (title, l) => `<b>${title}</b><table>${l.slice(0, 12).map(([c, n, v]) => `<tr><td><i class="key" style="background:${c}"></i>${esc(n)}</td><td>${fmtM(v)}</td></tr>`).join('')}${l.length > 12 ? `<tr><td>${l.length - 12} smaller</td><td>${fmtM(d3.sum(l.slice(12), q => q[2]))}</td></tr>` : ''}</table>`;
function drawPanel(el, p, vis, shared, H) {
  const m = { t: p.world ? 58 : 14, r: 12, b: 28, l: 58 }, rows = p.rows.filter(r => vis.some(k => r.v[k] > 0)); if (!rows.length) { el.innerHTML = `<p class="sub">${NONE}</p>`; return; }
  const [svg, W] = svgIn(el, H), x = xScale(m.l, W - m.r), R0 = runs(p); svg.attr('aria-label', `${p.name}: ${$('timeTitle').textContent}`); let y;
  if (S.shape === 'stack') {
    const st = R0.map(r => d3.stack().keys(vis).value((q, k) => q.v[k] || 0)(r));
    y = d3.scaleLinear([0, shared || d3.max(st, s => d3.max(s.at(-1), d => d[1])) || 1], [H - m.b, m.t]); if (S.measure !== 'share') y.nice(); yAxis(svg, y, m.l, W - m.r, fmtM);
    const area = d3.area().x(d => Math.max(m.l, Math.min(W - m.r, x(d.data.x)))).y0(d => y(d[0])).y1(d => y(d[1]));
    svg.append('g').selectAll('path').data(st.flat()).join('path').attr('d', area).attr('fill', s => color(s.key)).attr('stroke', css('surface')).attr('stroke-width', s => (s.length === 2 ? 0 : s.length > 400 ? 0.4 : 1));
  } else {
    const pos = rows.flatMap(r => vis.map(k => r.v[k]).filter(v => v > 0)), hi = d3.max(pos);
    y = d3.scaleLog([Math.max(d3.min(pos), hi / 1e5), hi], [H - m.b, m.t]).nice().clamp(true); yAxis(svg, y, m.l, W - m.r, v => (Number.isInteger(+Math.log10(v).toFixed(6)) ? fmtM(v) : ''), 6);
    const line = k => d3.line().defined(r => r.v[k] > 0).x(r => x(r.x)).y(r => y(r.v[k]));
    svg.append('g').attr('fill', 'none').attr('stroke-width', 2).attr('stroke-linejoin', 'round').selectAll('path').data(vis.flatMap(k => R0.map(r => [k, r]))).join('path').attr('stroke', d => color(d[0])).attr('d', ([k, r]) => line(k)(r));
  }
  xAxis(svg, x, H - m.b, W); if (p.world) eventStrip(svg, x, m, W);
  hoverYears(svg, m, W, H, rows.map(r => r.year), x, i => { const r = rows[i]; return tipTable(`${S.geos.length > 1 ? `${esc(p.name)}, ` : ''}${yr(r.year)}`, vis.filter(k => r.v[k] > 0).sort((a, b) => r.v[b] - r.v[a]).map(k => [color(k), nameOf(k), r.v[k]])); });
}
/** One line per place: the sum of the causes switched on in the legend. */
function drawPlaceLines(ps, vis) {
  const [el] = boxes('timeChart', [{ id: 'lines' }]), H = 460, [svg, W] = svgIn(el, H), wide = W >= 640, m = { t: 14, r: wide ? 170 : 12, b: 28, l: 58 }, x = xScale(m.l, W - m.r);
  const ss = ps.map((p, i) => ({ p, c: css(SLOTS[i % 8]), dash: ['', '7 4', '2 4'][Math.floor(i / 8) % 3], runs: runs(p).map(r => r.map(q => ({ x: q.x, year: q.year, v: d3.sum(vis, k => q.v[k] || 0) }))) })).filter(s => s.runs.length), all = ss.flatMap(s => s.runs.flat()).filter(q => q.v > 0);
  if (!all.length) return empty('timeChart', NONE);
  const log = S.shape === 'lines', hi = d3.max(all, q => q.v), y = (log ? d3.scaleLog([Math.max(d3.min(all, q => q.v), hi / 1e5), hi], [H - m.b, m.t]).clamp(true) : d3.scaleLinear([0, hi], [H - m.b, m.t])).nice();
  yAxis(svg, y, m.l, W - m.r, log ? v => (Number.isInteger(+Math.log10(v).toFixed(6)) ? fmtM(v) : '') : fmtM, 6); xAxis(svg, x, H - m.b, W); svg.attr('aria-label', $('timeTitle').textContent);
  for (const s of ss) for (const r of s.runs) svg.append('path').attr('fill', 'none').attr('stroke', s.c).attr('stroke-width', 2).attr('stroke-dasharray', s.dash).attr('d', d3.line().defined(q => !log || q.v > 0).x(q => x(q.x)).y(q => y(q.v))(r));
  if (wide) { const lab = ss.map(s => { const q = s.runs.at(-1).at(-1); return { s, x: x(q.x), at: y(Math.max(q.v, log ? y.domain()[0] : 0)) }; }).map(l => ({ ...l, y: l.at })).sort((a, b) => a.y - b.y); for (let i = 1; i < lab.length; i++) lab[i].y = Math.max(lab[i].y, lab[i - 1].y + 17); for (let i = lab.length - 1, lim = H - m.b; i >= 0; i--) { lab[i].y = Math.min(lab[i].y, lim); lim = lab[i].y - 17; }
    for (const l of lab) { svg.append('path').attr('fill', 'none').attr('stroke', css('line')).attr('d', `M${l.x + 4},${l.at}L${W - m.r + 6},${l.y}`); svg.append('line').attr('x1', W - m.r + 8).attr('x2', W - m.r + 26).attr('y1', l.y).attr('y2', l.y).attr('stroke', l.s.c).attr('stroke-width', 2).attr('stroke-dasharray', l.s.dash); svg.append('text').attr('x', W - m.r + 31).attr('y', l.y + 4).attr('class', 'strong').text(l.s.p.name.length > 20 ? `${l.s.p.name.slice(0, 19)}…` : l.s.p.name); }
  } else el.insertAdjacentHTML('afterbegin', `<div class="keys">${ss.map(s => `<span><i class="key" style="background:${s.c}"></i>${esc(s.p.name)}</span>`).join('')}</div>`);
  const ys = [...new Set(all.map(q => q.year))].sort((a, b) => a - b), maps = ss.map(s => new Map(s.runs.flat().map(q => [q.year, q.v])));
  hoverYears(svg, m, W, H, ys, x, i => tipTable(yr(ys[i]), ss.map((s, j) => [s.c, s.p.name, maps[j].get(ys[i])]).filter(q => q[2] !== undefined).sort((a, b) => b[2] - a[2])));
}
function eventStrip(svg, x, m, W) {
  const ev = D.events.filter(e => e.to >= S.from && e.from <= S.to && e.v >= 1e6 && e.to - e.from < 180).sort((a, b) => b.v - a.v), lanes = [[], []], g = svg.append('g');
  for (const e of ev) {
    const a = x(Math.max(S.from, e.from)), b = Math.max(a + 3, x(Math.min(S.to, e.to))), label = short(e.name), w = Math.max(b - a, label.length * 6.6) + 10, s = a + w > W - m.r ? W - m.r - w : a;
    const lane = lanes.findIndex(l => l.every(([p, q]) => s > q || s + w < p)); if (lane < 0) continue; lanes[lane].push([s, s + w]); const y = 12 + lane * 24;
    const q = g.append('g').on('pointermove', ev2 => showTip(ev2, `<b>${esc(e.name)}</b>${yr(e.from)} to ${yr(e.to)}<br>${e.lo === e.hi ? num(e.v) : `${num(e.lo)} to ${num(e.hi)}`} deaths (Wikipedia)`)).on('pointerleave', hideTip);
    q.append('text').attr('x', s).attr('y', y).text(label); q.append('rect').attr('x', a).attr('y', y + 4).attr('width', b - a).attr('height', 4).attr('rx', 2).attr('fill', color(cause.get(e.id).group)); q.append('rect').attr('x', s).attr('y', y - 12).attr('width', w).attr('height', 22).attr('fill', 'transparent');
  }
}
const short = n => { const t = n.replace(/\(.*?(\)|$)/g, '').replace(/^The /, '').split(/[.,;]|\bwhich\b|\bcaused\b| Some /)[0].replace(/^\d{4}(–\d{4})? (?=[A-Z])/, '').trim(); return t.length > 26 ? `${t.slice(0, 24)}…` : t; };
function drawTable() {
  const ps = panels(S.layout === 'lines'), keys = keysOf(ps), many = ps.length > 1; let step = 1;
  const body = ps.map(p => { const s = Math.max(1, Math.ceil(p.rows.length / 60)); step = Math.max(step, s); return p.rows.filter((_, i) => i % s === 0 || i === p.rows.length - 1).map(r => `<tr>${many ? `<td>${esc(p.name)}</td>` : ''}<td>${yr(r.year)}</td>${keys.map(k => `<td class="n">${r.v[k] === undefined ? '' : fmtM(r.v[k])}</td>`).join('')}</tr>`).join(''); }).join('');
  $('tableWrap').innerHTML = `<table class="data"><thead><tr>${many ? '<th>Place</th>' : ''}<th>Year</th>${keys.map(k => `<th class="n">${esc(nameOf(k))}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>${step > 1 ? '<p class="sub">Not every year is listed. The CSV has all of them.</p>' : ''}`;
}
function csv() {
  const ps = panels(S.layout === 'lines'), keys = keysOf(ps), a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([d3.csvFormatRows([['place', 'year', ...keys.map(nameOf)], ...ps.flatMap(p => p.rows.map(r => [p.name, r.year, ...keys.map(k => r.v[k] ?? '')]))])], { type: 'text/csv' })); a.download = `deaths-${S.geos.length > 3 ? `${S.geos.length}-places` : S.geos.join('-')}-${S.from}-${S.to}.csv`; a.click(); URL.revokeObjectURL(a.href);
}

// ---------- animation ----------
const R = { t: 0, playing: false, last: 0, panels: [] };
function drawRace() {
  const ps = panels(); $('raceTitle').textContent = `Leading causes${ps.length === 1 && !ps[0].world ? `, ${ps[0].name}` : ''}, ${measureText()}, ${yr(S.from)} to ${yr(S.to)}`;
  if (!ps.some(p => p.rows.length)) { R.panels = []; return empty('raceChart', NONE); }
  const els = boxes('raceChart', ps); R.panels = ps.map((p, i) => ({ ...p, el: els[i], head: els[i].previousElementSibling, keys: keysOf([p]), ys: p.rows.map(r => r.year), shown: new Map(), prevYear: null })); frame(true);
}
function frame(jump, dt = 16) { $('scrub').value = R.t * 1000; const year = Math.round(xScale(0, 1).invert(R.t)); for (const p of R.panels) framePanel(p, year, jump, 1 - Math.exp(-dt / 180), R.panels.length > 1); }
function framePanel(p, year, jump, ease, many) {
  const { rows, keys, ys } = p, i1 = d3.bisectRight(ys, year) - 1;
  if (i1 < 0) { p.prevYear = null; p.shown.clear(); p.el.innerHTML = `<p class="sub">${rows.length ? `Records start in ${yr(ys[0])}.` : NONE}</p>`; if (p.head) p.head.textContent = p.name; return; }
  // While playing, average every year passed since the last frame, so short crises are not skipped.
  let i0 = i1; if (!jump && p.prevYear !== null && p.prevYear < ys[i1]) i0 = Math.min(i1, d3.bisectRight(ys, p.prevYear)); p.prevYear = ys[i1];
  const win = rows.slice(i0, i1 + 1), row = rows[i1], N = many ? 8 : 13;
  const bars = keys.map(k => ({ k, target: d3.mean(win, r => r.v[k] || 0) }));
  for (const b of bars) { const q = p.shown.get(b.k); b.v = jump || q === undefined ? b.target : q + (b.target - q) * ease; p.shown.set(b.k, b.v); }
  bars.sort((a, b) => b.v - a.v); const top = bars.filter(b => b.v > 0).slice(0, N);
  let svg = d3.select(p.el).select('svg'); const rowH = 34, H = N * rowH + 10; if (svg.empty() || jump) { [svg] = svgIn(p.el, H); svg.append('g').attr('class', 'bars'); svg.append('g').attr('class', 'info'); }
  const W = +svg.attr('viewBox').split(' ')[2], small = W < 640, L = small ? 0 : 256, x = d3.scaleLinear([0, d3.max(top, b => b.v) || 1], [0, W - L - (small || many ? 90 : 330)]);
  const g = svg.select('.bars').selectAll('g').data(top, b => b.k).join(e => { const q = e.append('g').attr('transform', (_, i) => `translate(0,${i * rowH})`); q.append('rect').attr('height', small ? 12 : 24).attr('x', L).attr('y', small ? 18 : 2).attr('rx', 4); q.append('text').attr('class', 'strong n1'); q.append('text').attr('class', 'strong n2'); return q; });
  g.each(function (b, i) {
    const q = d3.select(this), cur = +(this.dataset.y ?? i * rowH), ny = jump ? i * rowH : cur + (i * rowH - cur) * ease; this.dataset.y = ny; q.attr('transform', `translate(0,${ny})`);
    q.select('rect').attr('width', Math.max(2, x(b.v))).attr('fill', color(b.k)); q.select('.n1').attr('x', small ? 0 : L - 10).attr('y', small ? 14 : 19).attr('text-anchor', small ? 'start' : 'end').style('font-size', '14px').text(nameOf(b.k)); q.select('.n2').attr('x', L + x(b.v) + 8).attr('y', small ? 29 : 19).style('font-size', '14px').text(fmtM(b.v));
  });
  const facts = [...(row.deaths ? [`${num(row.deaths)} deaths a year`] : []), ...(row.abortions ? [`${num(row.abortions)} abortions a year`] : [])];
  if (p.head) p.head.textContent = `${p.name}, ${yr(row.year)}${facts.length ? ` · ${facts.join(', ')}` : ''}`; if (many) return;
  const ev = p.world ? D.events.filter(e => e.from <= row.year && e.to >= row.year && e.to - e.from < 180).sort((a, b) => b.v / (b.to - b.from + 1) - a.v / (a.to - a.from + 1)).slice(0, 3) : [];
  const info = [[yr(row.year), small ? 30 : 54, true], ...facts.map(f => [f, 15]), ...ev.map(e => [short(e.name), 14])];
  const yy = H - 30 - (info.length - 1) * 21; svg.select('.info').selectAll('text').data(info).join('text').attr('x', W - 4).attr('text-anchor', 'end').attr('class', d => (d[2] ? 'strong' : '')).style('font-size', d => `${d[1]}px`).style('font-weight', d => (d[2] ? 700 : 400)).attr('y', (d, i) => yy + i * 21).text(d => d[0]);
}
function tick(now) {
  if (!R.playing) return; const dt = Math.min(1000, now - R.last); R.last = now; R.t = Math.min(1, R.t + dt / 1000 / +$('speed').value); frame(false, dt);
  if (R.t >= 1) { stop(); return frame(true); } // settle on the exact final values
  requestAnimationFrame(tick);
}
function stop() { R.playing = false; $('play').textContent = 'Play'; }
$('play').onclick = () => { if (R.playing) { stop(); return frame(true); } if (R.t >= 1) { R.t = 0; frame(true); } R.playing = true; R.last = performance.now(); $('play').textContent = 'Pause'; requestAnimationFrame(tick); };
$('scrub').oninput = e => { stop(); R.t = e.target.value / 1000; frame(true); };

// ---------- compare sources ----------
const TOPICS = { 'accidents.*': 'All accidents & disasters', total: 'All deaths' };
const series = (d, id) => {
  if (id === 'total') return d.full ? d.total.y.map((y, i) => ({ y, v: d.total.v[i], lo: d.total.v[i], hi: d.total.v[i], e: 0 })) : [];
  if (id === 'other.unclassified') return []; // leftovers of different datasets are not comparable
  // points of one dataset for a cause or a whole group ("accidents.*")
  const ids = id.endsWith('.*') ? (d.full ? Object.keys(d.causes).filter(k => k.startsWith(id.slice(0, -1))) : []) : d.causes[id] ? [id] : [], m = new Map();
  for (const k of ids) d.causes[k].y.forEach((y, i) => { const c = d.causes[k], p = m.get(y) || { y, v: 0, lo: 0, hi: 0, e: 0 }; p.v += c.v[i]; p.lo += c.lo ? c.lo[i] : c.v[i]; p.hi += c.hi ? c.hi[i] : c.v[i]; p.e ||= c.e[i]; m.set(y, p); });
  return [...m.values()].sort((a, b) => a.y - b.y);
};
const topicName = id => TOPICS[id] || nameOf(id);
const inRange = p => p.y >= S.from && p.y <= S.to;
function gaps() {
  const out = [];
  for (const geo of S.geos) { const ds = inGeo(geo).filter(d => d.id !== 'longrun'); for (const id of [...D.causes.map(c => c.id), ...Object.keys(TOPICS)]) {
    const s = ds.map(d => ({ d, p: new Map(series(d, id).filter(inRange).map(p => [p.y, p.v])) })).filter(s => s.p.size); let best = null;
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
      if (id.startsWith('infectious') && !s[i].d.outbreaks !== !s[j].d.outbreaks) continue; // outbreak lists and all-deaths estimates measure different things
      const ys = [...s[i].p.keys()].filter(y => s[j].p.has(y)); if (!ys.length) continue; const a = d3.sum(ys, y => s[i].p.get(y)), b = d3.sum(ys, y => s[j].p.get(y)); if (!(a > 0 && b > 0)) continue;
      const [lo, hi, lv, hv] = a < b ? [s[i].d, s[j].d, a, b] : [s[j].d, s[i].d, b, a], r = hv / lv; if (!best || r > best.r) best = { geo, id, lo, hi, lv, hv, r, y0: d3.min(ys), y1: d3.max(ys) };
    }
    if (best) out.push(best);
  } }
  return out.sort((a, b) => b.r - a.r);
}
/** Every source for the chosen cause in one place. */
function drawSourceLines(el, g) {
  const list = inGeo(g).map(d => ({ d, p: series(d, S.cmp).filter(inRange) })).filter(s => s.p.length);
  if (!list.length) el.innerHTML = '<p class="sub">No source covers this cause in this period. Widen the years.</p>';
  else {
    const H = multi() ? 300 : 420, m = { t: 14, r: 210, b: 28, l: 58 }, [svg, W] = svgIn(el, H); if (W < 640) m.r = 12; svg.attr('aria-label', $('cmpTitle').textContent);
    const x = xScale(m.l, W - m.r), all = list.flatMap(s => s.p), log = $('cmpScale').value === 'log', pos = all.map(p => p.v).filter(v => v > 0), y = (log ? d3.scaleLog([Math.max(1, d3.min(pos)), d3.max(all, p => p.hi)], [H - m.b, m.t]).clamp(true) : d3.scaleLinear([0, d3.max(all, p => p.hi)], [H - m.b, m.t])).nice();
    yAxis(svg, y, m.l, W - m.r, log ? v => (Number.isInteger(+Math.log10(v).toFixed(6)) ? num(v) : '') : num, 6); xAxis(svg, x, H - m.b, W);
    const DASH = ['', '7 4', '2 4', '10 3 2 3', '1 3', '14 5'], count = {}, Y = p => y(log ? Math.max(p, 1) : p);
    for (const s of list) { const c = camp(s.d); s.dash = DASH[(count[c] = (count[c] ?? -1) + 1) % DASH.length]; s.c = css(c); }
    for (const s of list) if (s.p.some(p => p.hi > p.lo * 1.01) && s.d.id !== 'wikipedia') svg.append('path').attr('fill', s.c).attr('opacity', 0.13).attr('d', d3.area().x(p => x(p.y)).y0(p => Y(p.lo)).y1(p => Y(p.hi))(s.p));
    for (const s of list) {
      svg.append('path').attr('fill', 'none').attr('stroke', s.c).attr('stroke-width', 2).attr('stroke-dasharray', s.dash).attr('d', d3.line().defined((p, i, a) => log ? p.v > 0 : true).x(p => x(p.y)).y(p => Y(p.v))(s.p));
      if (s.p.length < 6) svg.append('g').selectAll('circle').data(s.p).join('circle').attr('cx', p => x(p.y)).attr('cy', p => Y(p.v)).attr('r', 5).attr('fill', s.c).attr('stroke', css('surface')).attr('stroke-width', 2);
    }
    if (W >= 640) { const lab = list.map(s => ({ s, y: Y(s.p.at(-1).v), at: Y(s.p.at(-1).v) })).sort((a, b) => a.y - b.y); for (let i = 1; i < lab.length; i++) lab[i].y = Math.max(lab[i].y, lab[i - 1].y + 17); const over = lab.at(-1).y - (H - m.b); if (over > 0) { lab.at(-1).y -= over; for (let i = lab.length - 2; i >= 0; i--) lab[i].y = Math.min(lab[i].y, lab[i + 1].y - 17); }
      for (const l of lab) { const x0 = x(l.s.p.at(-1).y); svg.append('path').attr('fill', 'none').attr('stroke', css('line')).attr('d', `M${x0 + 4},${l.at}L${W - m.r + 6},${l.y}`); svg.append('line').attr('x1', W - m.r + 8).attr('x2', W - m.r + 30).attr('y1', l.y).attr('y2', l.y).attr('stroke', l.s.c).attr('stroke-width', 2).attr('stroke-dasharray', l.s.dash); svg.append('text').attr('x', W - m.r + 35).attr('y', l.y + 4).attr('class', 'strong').text(l.s.d.name.length > 27 ? `${l.s.d.name.slice(0, 25)}…` : l.s.d.name); } }
    const cross = svg.append('line').attr('y1', m.t).attr('y2', H - m.b).attr('stroke', css('ink')).attr('opacity', 0), ys = [...new Set(all.map(p => p.y))].sort((a, b) => a - b);
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', H - m.t - m.b).attr('fill', 'transparent').on('pointermove', e => { const Yr = ys[d3.bisectCenter(ys, x.invert(d3.pointer(e, svg.node())[0]))]; cross.attr('x1', x(Yr)).attr('x2', x(Yr)).attr('opacity', 0.4); showTip(e, `<b>${yr(Yr)}</b><table>${list.map(s => [s, s.p.find(p => p.y === Yr)]).filter(a => a[1]).sort((a, b) => b[1].v - a[1].v).map(([s, p]) => `<tr><td><i class="key" style="background:${s.c}"></i>${esc(s.d.name)}</td><td>${num(p.v)}${p.e ? ' est.' : ''}</td></tr>`).join('')}</table>`); }).on('pointerleave', () => { hideTip(); cross.attr('opacity', 0); });
  }
  return list;
}
function drawCompare() {
  const opts = [...D.causes.map(c => c.id), ...Object.keys(TOPICS)].map(id => [id, new Set(S.geos.flatMap(g => inGeo(g).filter(d => series(d, id).length).map(d => d.id))).size]).filter(o => o[1]); if (!opts.some(o => o[0] === S.cmp)) S.cmp = d3.greatest(opts, o => o[1])[0];
  $('cmpCause').innerHTML = opts.sort((a, b) => b[1] - a[1]).map(([id, n]) => `<option value="${id}">${esc(topicName(id))} (${n} source${n > 1 ? 's' : ''})</option>`).join(''); $('cmpCause').value = S.cmp;
  $('cmpTitle').textContent = `${topicName(S.cmp)}${multi() || S.geos[0] === 'World' ? '' : `, ${placeName(S.geos[0])}`}: what each source says, per year`;
  const shown = [], els = boxes('cmpChart', S.geos.map(g => ({ id: g, name: placeName(g) }))); $('cmpChart').classList.remove('grid'); S.geos.forEach((g, i) => shown.push(...drawSourceLines(els[i], g)));
  const list = [...new Map(shown.map(s => [s.d.id, s])).values()];
  $('cmpLegend').innerHTML = [...new Set(list.map(s => camp(s.d)))].map(c => `<span><i class="key" style="background:${css(c)}"></i>${CAMP[c]}</span>`).join('');
  $('cmpNotes').innerHTML = [...d3.group(shown, s => `${s.d.id}|${s.d.method}`).values()].map(l => { const d = l[0].d, own = multi() && l.length < shown.filter(s => s.d.id === d.id).length; return `<p><b>${esc(d.name)}</b> (${own ? `${esc(l.map(s => placeName(s.d.geo)).join(', '))}; ` : ''}${KIND[d.kind]}): ${esc(d.method)}</p>`; }).join('');
  $('gapTable').innerHTML = `<div class="scroll"><table class="data"><thead><tr>${multi() ? '<th>Place</th>' : ''}<th>Cause</th><th>Years</th><th>Lowest source</th><th class="n">Total</th><th>Highest source</th><th class="n">Total</th><th class="n">Gap</th></tr></thead><tbody>${gaps().map(g => `<tr class="click" tabindex="0" data-id="${g.id}">${multi() ? `<td>${esc(placeName(g.geo))}</td>` : ''}<td>${esc(topicName(g.id))}</td><td>${yr(g.y0)}–${yr(g.y1)}</td><td>${esc(g.lo.name)}</td><td class="n">${num(g.lv)}</td><td>${esc(g.hi.name)}</td><td class="n">${num(g.hv)}</td><td class="n">${g.r < 1.05 ? 'same' : `×${d3.format(g.r < 10 ? '.1f' : ',.0f')(g.r)}`}</td></tr>`).join('') || '<tr><td colspan="8">No two sources overlap here.</td></tr>'}</tbody></table></div>`;
  $('gapTable').querySelectorAll('tr.click').forEach(r => { r.onclick = () => { S.cmp = r.dataset.id; drawCompare(); $('compare').scrollIntoView({ behavior: 'smooth' }); }; r.onkeydown = e => { if (e.key === 'Enter') r.onclick(); }; });
}

// ---------- sources ----------
function drawSources() {
  const mine = new Set(SRC.map(s => s.id)), st = new Map((STATUS?.endpoints || []).filter(e => mine.has(e.source)).map(e => [e.id, e.status])), n = SRC.reduce((a, s) => a + s.endpoints.length, 0), ok = [...st.values()].filter(v => v === 200).length;
  $('srcSummary').textContent = `${SRC.length} sources, ${n} endpoints${STATUS ? `. ${ok} of ${st.size} answered when last tested on ${STATUS.checked.slice(0, 10)}` : ''}. The same list is in sources/*.json.`;
  const A = { open: 'Open', token: 'Free key needed', restricted: 'Licence blocks reuse' }, C = { intergovernmental: 'UN agencies', government: 'Governments', academic: 'Academics', historians: 'Historians', news: 'News organisations', ngo_and_other: 'NGOs and others' };
  $('srcTable').innerHTML = `<div class="scroll"><table class="data"><thead><tr><th>Source</th><th>Type</th><th>Covers</th><th>Access</th><th>Endpoints</th></tr></thead><tbody>${SRC.slice().sort((a, b) => Object.keys(C).indexOf(a.category) - Object.keys(C).indexOf(b.category)).map(s => `<tr><td><a href="${esc(s.docs)}" target="_blank" rel="noreferrer">${esc(s.name)}</a><br><span class="sub">${esc(s.publisher)}</span></td><td>${C[s.category]}</td><td>${esc(s.covers)}${s.note ? `<br><span class="sub">${esc(s.note)}</span>` : ''}</td><td>${A[s.access]}</td><td>${s.endpoints.map(e => `<a href="${esc(e.url)}" target="_blank" rel="noreferrer">${esc(e.id)}</a>${st.has(e.id) && st.get(e.id) !== 200 ? ` (${st.get(e.id)})` : ''}`).join('<br>') || (s.apiBase ? esc(s.apiBase) : '–')}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---------- controls ----------
const PRESETS = { Recommended: g => PLACE.get(g).defaults, 'Governments and UN': g => inGeo(g).filter(d => camp(d) === 'official').map(d => d.id), Independent: g => inGeo(g).filter(d => camp(d) === 'independent').map(d => d.id), 'Average everything': g => inGeo(g).map(d => d.id) };
const PG = { world: 'World', country: 'Countries', history: 'Cities and former countries' };
function autoRange() {
  const r = (multi() ? S.geos.filter(g => g !== 'World') : S.geos).map(g => PLACE.get(g).range), a = d3.min(r, q => q[0]), b = d3.max(r, q => q[1]);
  if (S.rangeTouched && r.some(q => q[0] < S.to && q[1] > S.from)) return; S.rangeTouched = false; [S.from, S.to] = [a, b]; R.t = 0;
}
let asked = 0;
async function setPlaces(ids) {
  if (!ids.length) return drawPlaces(); const mine = ++asked;
  try { await Promise.all(ids.map(load)); } catch (e) { drawPlaces(); $('notice').textContent = `Could not load that place (${e.message}). Check that the server is running.`; return; }
  if (mine !== asked) return; for (const g of ids) if (!S.sel.has(g)) S.sel.set(g, new Set(PLACE.get(g).defaults)); S.geos = ids; autoRange(); update();
}
function drawPlaces() {
  const q = $('geoq').value.trim().toLowerCase(), on = new Set(S.geos), hit = D.places.filter(p => !q || p.name.toLowerCase().includes(q) || p.id.toLowerCase() === q);
  const row = p => `<div class="place"><label><input type="checkbox" value="${p.id}" ${on.has(p.id) ? 'checked' : ''}>${esc(p.name)}<small>${p.causes ? `${yr(p.range[0])}–${yr(p.range[1])}` : 'few causes'}</small></label><button data-only="${p.id}" aria-label="Show only ${esc(p.name)}">only</button></div>`;
  const sel = q ? [] : S.geos.map(g => PLACE.get(g)), rest = hit.filter(p => q || !on.has(p.id)).sort((a, b) => d3.ascending(a.name, b.name));
  $('geolist').innerHTML = (sel.length ? `<h3>Selected</h3>${sel.map(row).join('')}` : '') + Object.entries(PG).map(([k, n]) => { const l = rest.filter(p => p.group === k); return l.length ? `<h3>${n}</h3>${l.map(row).join('')}` : ''; }).join('') || '<p class="sub">No place matches.</p>';
  $('geosum').textContent = S.geos.length > 2 ? `${S.geos.length} places` : S.geos.map(placeName).join(', ');
}
$('geolist').onchange = e => { const id = e.target.value; setPlaces(e.target.checked ? [...S.geos, id] : S.geos.filter(g => g !== id)); };
$('geolist').onclick = e => { const id = e.target.dataset.only; if (id) { setPlaces([id]); $('geobox').open = false; } };
$('geoq').oninput = drawPlaces; $('geobox').ontoggle = () => { if ($('geobox').open) { $('geoq').value = ''; drawPlaces(); $('geoq').focus(); } };
function syncControls() {
  drawPlaces(); $('layoutBox').hidden = !multi(); $('from').value = yr(S.from); $('to').value = yr(S.to); $('period').value = [...$('period').options].some(o => o.value === `${S.from},${S.to}`) ? `${S.from},${S.to}` : '';
  $('presets').innerHTML = Object.keys(PRESETS).map(p => `<button data-p="${p}">${p}</button>`).join(''); $('presets').querySelectorAll('button').forEach(b => { b.onclick = () => { for (const g of S.geos) S.sel.set(g, new Set(PRESETS[b.dataset.p](g))); update(); }; });
  const fam = d3.group(S.geos.flatMap(g => inGeo(g).map(d => ({ g, d }))), q => q.d.id), isOn = l => l.filter(q => S.sel.get(q.g).has(q.d.id)).length;
  $('dslist').innerHTML = Object.entries(KIND).map(([k, n]) => { const l = [...fam].filter(([, v]) => v[0].d.kind === k); return l.length ? `<h3>${n}</h3>${l.map(([id, v]) => { const ys = v.flatMap(q => Object.values(q.d.causes).flatMap(c => [c.y[0], c.y.at(-1)])), c = isOn(v); return `<label title="${esc(v[0].d.method)}"><input type="checkbox" value="${id}" ${c === v.length ? 'checked' : ''} ${c && c < v.length ? 'data-some' : ''}>${esc(v[0].d.name)}<small>${multi() && v.length < S.geos.length ? `${v.length > 1 ? `${v.length} places` : esc(placeName(v[0].g))}, ` : ''}${yr(d3.min(ys))}–${yr(d3.max(ys))}</small></label>`; }).join('')}` : ''; }).join('');
  $('dslist').querySelectorAll('input').forEach(i => { i.indeterminate = 'some' in i.dataset; i.onchange = () => { for (const { g } of fam.get(i.value)) i.checked ? S.sel.get(g).add(i.value) : S.sel.get(g).delete(i.value); const t = $('dslist').parentElement.scrollTop; update(); $('dslist').parentElement.scrollTop = t; }; });
  const c = [...fam.values()].filter(isOn); $('dssum').textContent = c.length === 0 ? 'None' : c.length === 1 ? c[0][0].d.name : `${c.length} selected`;
  document.querySelectorAll('#death [data-for]').forEach(e => { e.style.display = e.dataset.for.split(' ').includes(S.tab) ? '' : 'none'; }); $('filters').style.display = S.tab === 'sources' ? 'none' : '';
}
function notice() {
  const n = []; if (S.tab === 'time' || S.tab === 'race') {
    const G = S.geos, sum = S.layout === 'sum' && multi(), used = sum && G.includes('World') ? ['World'] : G, names = l => list(l.map(placeName)), ps = panels(S.layout === 'lines' && S.tab === 'time');
    if (sum && G.includes('World')) n.push('World already includes the other places, so only World is shown.');
    if (sum && used.length > 1 && used.some(g => PLACE.get(g).group === 'history')) n.push('Former countries overlap with today\'s, so some deaths may be counted twice.');
    if (used.includes('World') && chosen('World').some(d => d.modelled) && S.from < 1950) n.push('Before 1950, world totals by cause are a model built from historians\' evidence, not records.');
    if (used.includes('CHN') && S.sel.get('CHN').has('china-sample') && S.from < 2000) n.push('China 1987–1999 is scaled up from sample areas; before that only totals and famines are known.');
    const part = used.filter(g => chosen(g).length && !chosen(g).some(d => d.full)); if (part.length) n.push(`The selected datasets cover only some causes${multi() ? ` for ${names(part)}` : ''}, so this is not all deaths.`);
    const ab = g => chosen(g).some(d => d.causes['abortion.induced']); if (S.abortion && used.some(ab)) { n.push('Health agencies do not count abortions as deaths; they are added here because you chose to include them.'); const no = used.filter(g => !ab(g)); if (no.length && no.length < 6) n.push(`No abortion figures for ${names(no)}.`); }
    if (S.abortion && used.includes('World') && S.sel.get('World').has('johnston') && S.sel.get('World').has('guttmacher') && S.from < 1990) n.push('World abortions before 1990 cover only officially reported cases, so the jump in 1990 is better counting, not a surge. There are no figures before 1921.');
    const short = ps.filter(p => p.rows.length && (p.world ? p.rows.at(-1).year < S.to : p.rows[0].year > S.from || p.rows.at(-1).year < S.to || p.gaps.length)); // what each place really covers
    if (short.length && short.length < 7) n.push(`Data shown: ${short.map(p => `${ps.length > 1 ? `${p.name} ` : ''}${yr(p.rows[0].year)}–${yr(p.rows.at(-1).year)}${p.gaps.length ? ` (none for ${p.gaps.length > 3 ? `${d3.sum(p.gaps, q => q[1] - q[0] + 1)} of those years` : list(p.gaps.map(([a, b]) => (a === b ? a : `${a}–${b}`)))})` : ''}`).join('; ')}.`);
    if (S.measure === 'rate') { const no = used.filter(g => !popOf(g)); if (no.length) n.push(`No population figures for ${names(no)}, so no rate.`); }
    if (ps.length > 1 && S.measure === 'deaths' && !(S.layout === 'lines' && S.tab === 'time')) n.push('Each place has its own scale. To compare sizes, switch Measure to "Per 100,000 people".');
  }
  $('notice').textContent = n.join(' ');
}
function update() {
  stop(); if ($('death').hidden) return; syncControls(); notice(); hideTip();
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === S.tab)); document.querySelectorAll('#death .view').forEach(v => { v.hidden = v.id !== S.tab; });
  ({ time: drawTime, race: drawRace, compare: drawCompare, sources: drawSources })[S.tab]();
}
$('detail').innerHTML = `<option value="groups">Grouped</option><option value="all">Full breakdown</option><optgroup label="Only one group">${D.groups.filter(g => !['other', 'suicide', 'abortion'].includes(g.id)).map(g => `<option value="${g.id}">${g.name}</option>`).join('')}</optgroup>`;
let opening = 0; const autoDetail = tab => (tab === 'race' ? 'all' : 'groups'), same = (a, b) => a.size === b.size && [...a].every(q => b.has(q));
export function show(tab) { opening++; if (['time', 'race', 'compare', 'sources'].includes(tab)) S.tab = tab; if (S.tab === 'race') { R.t = 0; if (!S.touched) S.detail = $('detail').value = 'all'; } else if (S.tab === 'time' && !S.touched) S.detail = $('detail').value = 'groups'; update(); }
/** The open tab and its settings, for a link. Places that use their recommended datasets are not listed under datasets. */
export function state() {
  const t = S.tab, chart = t === 'time' || t === 'race'; if (t === 'sources') return [t, {}];
  const own = S.geos.filter(g => !same(S.sel.get(g), new Set(PLACE.get(g).defaults))).map(g => `${g}:${[...S.sel.get(g)].join(',') || 'none'}`);
  return [t, { places: S.geos.join(','), from: S.from, to: S.to,
    ...(chart && { layout: multi() ? S.layout : '', datasets: own.join('~'), overlap: S.merge, causes: S.detail, measure: S.measure, abortion: S.abortion ? 'yes' : 'no' }),
    ...(t === 'time' && { chart: S.shape, hide: [...S.hidden].join(','), table: $('tableWrap').hidden ? '' : 'yes' }),
    ...(t === 'race' && { year: Math.round(xScale(0, 1).invert(R.t)), seconds: $('speed').value }),
    ...(t === 'compare' && { cause: S.cmp, scale: $('cmpScale').value }) }];
}
/** Opens a tab with the settings of a link. Whatever the link leaves out goes back to its default. */
export async function openLink(tab, p) {
  const ids = [...new Set((p.places || '').split(','))].filter(g => PLACE.has(g)), mine = ++asked, turn = ++opening; if (!ids.length) ids.push('World');
  await Promise.all(ids.map(load)); if (mine !== asked || turn !== opening) return; // something newer was asked for meanwhile
  const sets = new Map((p.datasets || '').split('~').map(q => q.split(':')).filter(q => q.length === 2));
  S.tab = ['time', 'race', 'compare', 'sources'].includes(tab) ? tab : 'time'; S.geos = ids;
  S.sel = new Map(ids.map(g => { const want = (sets.get(g) || '').split(','), l = want.filter(id => inGeo(g).some(d => d.id === id)); return [g, new Set(l.length || want[0] === 'none' ? l : PLACE.get(g).defaults)]; }));
  S.rangeTouched = false; autoRange(); const auto = [S.from, S.to]; [S.from, S.to] = years(p, -190000, 2025, auto); S.rangeTouched = S.from !== auto[0] || S.to !== auto[1];
  for (const [k, v] of [['layout', p.layout], ['merge', p.overlap], ['detail', p.causes || autoDetail(S.tab)], ['measure', p.measure], ['shape', p.chart]]) S[k] = choose($(k), v); S.touched = S.detail !== autoDetail(S.tab);
  S.abortion = $('abortion').checked = p.abortion !== 'no'; S.hidden = new Set((p.hide || '').split(',').filter(k => cause.has(k) || group.has(k))); toggleTable(p.table === 'yes');
  choose($('speed'), p.seconds); choose($('cmpScale'), p.scale); S.cmp = cause.has(p.cause) || Object.hasOwn(TOPICS, p.cause || '') ? p.cause : 'violence.war';
  const y = Number(p.year || NaN); R.t = y >= S.from && y <= S.to ? Math.max(0, Math.min(1, xScale(0, 1)(y))) : 0; update();
}
$('tabs').onclick = e => { if (e.target.dataset.tab) location.hash = `death/${e.target.dataset.tab}`; };
for (const k of ['layout', 'merge', 'detail', 'measure', 'shape']) $(k).onchange = e => { S[k] = e.target.value; if (k === 'detail') { S.hidden.clear(); S.touched = true; } update(); };
$('abortion').onchange = e => { S.abortion = e.target.checked; update(); };
$('period').onchange = e => { if (e.target.value) { [S.from, S.to] = e.target.value.split(',').map(Number); S.rangeTouched = true; R.t = 0; update(); } };
for (const k of ['from', 'to']) $(k).onchange = e => { const y = parseYear(e.target.value); if (y !== null) { const v = Math.max(-190000, Math.min(2025, y)); if (k === 'from' ? v < S.to : v > S.from) { S[k] = v; S.rangeTouched = true; } } R.t = 0; update(); };
$('cmpCause').onchange = e => { S.cmp = e.target.value; drawCompare(); }; $('cmpScale').onchange = drawCompare;
function toggleTable(on) { $('tableWrap').hidden = !on; $('tableBtn').textContent = on ? 'Hide table' : 'Show table'; $('tableBtn').setAttribute('aria-expanded', on); }
$('tableBtn').onclick = () => { toggleTable($('tableWrap').hidden); if (!$('tableWrap').hidden) drawTable(); };
$('csvBtn').onclick = csv;
document.addEventListener('click', e => { for (const b of ['dsbox', 'geobox']) if (!$(b).contains(e.target) && document.contains(e.target)) $(b).open = false; });
let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(update, 150); }); addEventListener('themechange', update); addEventListener('hashchange', () => { if ($('death').hidden) stop(); });
