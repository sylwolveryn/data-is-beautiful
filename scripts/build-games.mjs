// Builds web/data/games.json for the Game tab. Every figure keeps its source, and estimates are marked as such.
import fs from 'node:fs'; import * as cheerio from 'cheerio'; import ExcelJS from 'exceljs'; import * as d3 from 'd3';
import { csvRows } from './lib/csvstream.mjs'; import { budget, revenue, copies, team, partial, bucket } from './lib/figures.mjs'; import { SOLO } from './lib/wikitext.mjs';
import { needRawData } from './lib/lfs.mjs'; needRawData();
const RAW = 'data/raw/games', read = f => fs.readFileSync(`${RAW}/${f}`, 'utf8'), json = f => JSON.parse(read(f)), csv = f => d3.csvParse(read(`zenodo/${f}`).replace(/^\uFEFF/, ''));
const wikiPage = t => cheerio.load(JSON.parse(fs.readFileSync(`data/raw/wikipedia/${t}.json`, 'utf8')).parse.text['*']);
const FIRST = 1990, LAST = 2026, MAXPRICE = 100, r3 = x => (x == null ? null : +(+x).toPrecision(3));
const GENRES = [['action', 'Action'], ['shooter', 'Shooter'], ['rpg', 'Role-playing'], ['strategy', 'Strategy'], ['simulation', 'Simulation'], ['sports', 'Sports & racing'], ['adventure', 'Adventure'], ['puzzle', 'Puzzle & casual']].map(([id, name]) => ({ id, name }));
const key = t => t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[™®©]/g, '').replace(/\s*\((?:\d{4} ?)?(?:video )?(?:game|series)?\)$/, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

// ---------- money ----------
const CPI = Object.fromEntries(csv('bls_cpi_u_annual_CUUR0000SA0.csv').map(r => [r.year, +Object.values(r)[1]])), fx = new Map(csv('fx_annual_averages.csv').map(r => [`${r.series}|${r.year}`, +r.value]));
const FX = { GBP: ['AEXUSUK', 1], EUR: ['AEXUSEU', 1], JPY: ['AEXJPUS', -1], CNY: ['AEXCHUS', -1], KRW: ['AEXKOUS', -1], PLN: ['USDPLN', -1] };
function usd(a, year) { if (a.currency === 'USD') return a; const f = FX[a.currency]; if (!f) return null; let q; for (const d of [0, -1, 1, -2, 2]) q ??= fx.get(`${f[0]}|${Math.min(2025, year) + d}`); if (!q) return null; const k = f[1] > 0 ? q : 1 / q; return { value: a.value * k, low: a.low * k, high: a.high * k }; }

// ---------- stores ----------
const multiplier = y => (y <= 2013 ? 90 : y >= 2021 ? 30 : 90 - (y - 2013) * 7.5); // copies per Steam review; VG Insights: about 90 in 2013, 30 in 2021
const steam = new Map(), steamId = new Map(), S = { y: new Map(), dev: new Map() }, rows = []; let skipped = 0;
for await (const [id, name, date, owners, price, off, pos, neg, genres, tags, devs, pubs, recs] of csvRows(`${RAW}/steam.csv`, ['AppID', 'Name', 'Release date', 'Estimated owners', 'Price', 'Discount', 'Positive', 'Negative', 'Genres', 'Tags', 'Developers', 'Publishers', 'Recommendations'])) {
  const y = +(date.match(/\d{4}/) || [0])[0], software = /Utilities|Design & Illustration|Animation & Modeling|Video Production|Audio Production|Software Training|Photo Editing|Web Publishing|Accounting|Game Development/.test(genres);
  if (!y || y > LAST || software || !genres || /\b(playtest|demo|soundtrack|dedicated server)\b/i.test(name)) { skipped++; continue; }
  const g = genres.split(','), t5 = tags.split(',').slice(0, 6).join(','), has = x => g.includes(x);
  const genre = has('Sports') || has('Racing') ? 'sports' : /shooter|\bfps\b|shoot 'em up|bullet hell/i.test(t5) ? 'shooter' : has('RPG') || has('Massively Multiplayer') ? 'rpg' : has('Strategy') ? 'strategy' : /puzzle|match 3|hidden object/i.test(t5) ? 'puzzle' : has('Simulation') ? 'simulation' : has('Action') ? 'action' : has('Adventure') ? 'adventure' : has('Casual') ? 'puzzle' : null;
  const list = Math.min(MAXPRICE, +price / (1 - Math.min(95, +off || 0) / 100)), reviews = Math.max(+pos + +neg, +recs || 0), known = reviews > 0 || owners !== '0 - 0', sold = reviews * multiplier(y), free = !(list > 0) || has('Free To Play');
  const o = { id: +id, t: name.trim(), y, genre, indie: has('Indie'), price: free ? 0 : Math.round(list * 100) / 100, reviews, gross: free || !known ? null : sold * list, sold, devs: devs.split(',').map(x => x.trim()).filter(x => x && !/^(inc|ltd|llc|co|s\.?a|l\.?l\.?c|corp|gmbh|limited)\.?$/i.test(x)), pub: pubs, self: devs.trim().toLowerCase() === pubs.trim().toLowerCase() };
  rows.push(o); steamId.set(o.id, o); const k = key(o.t), p = steam.get(k); if (!p || p.reviews < reviews) steam.set(k, o);
}
// The dataset has no review counts yet for 76% of 2025 games and 99% of 2026 games, so sales statistics stop at 2024.
const SALES_TO = 2024, steamYears = {}; for (const [y, l] of d3.group(rows, r => r.y)) for (const [g, m] of d3.group(l, r => r.genre)) { if (!g) continue; const paid = m.filter(r => r.gross !== null).map(r => r.gross).sort(d3.ascending); (steamYears[y] ||= {})[g] = { n: m.length, paid: paid.length, sum: r3(d3.sum(paid)), med: r3(d3.quantileSorted(paid, 0.5)), p90: r3(d3.quantileSorted(paid, 0.9)) }; }
// One number per genre over all years, from every paid game rather than from yearly medians.
const summary = l => { const v = l.filter(r => r.gross !== null).map(r => r.gross).sort(d3.ascending), sum = d3.sum(v), top = v.slice(Math.floor(v.length * 0.99)); return { n: l.length, paid: v.length, med: r3(d3.quantileSorted(v, 0.5)), p90: r3(d3.quantileSorted(v, 0.9)), over100k: v.filter(x => x >= 1e5).length / v.length, over1m: v.filter(x => x >= 1e6).length / v.length, top1: d3.sum(top) / sum, sum: r3(sum) }; };
const steamGenre = Object.fromEntries(GENRES.map(({ id }) => [id, summary(rows.filter(r => r.genre === id && r.y <= SALES_TO))])); steamGenre.all = summary(rows.filter(r => r.y <= SALES_TO));
// What a developer who publishes their own game can expect: every paid, self-published Steam game, hit or not.
const own = rows.filter(r => r.self && r.price > 0 && r.gross !== null && r.y <= SALES_TO).map(r => r.gross).sort(d3.ascending), selfPublished = { n: own.length, med: r3(d3.quantileSorted(own, 0.5)), bands: [[0, 1e3], [1e3, 1e4], [1e4, 1e5], [1e5, 1e6], [1e6, null]].map(([a, b]) => ({ from: a, to: b, n: own.filter(v => v >= a && (b === null || v < b)).length })) };
const count = (list, year, genre) => { const o = {}; for (const g of list) { const y = year(g), b = genre(g); if (b && y >= 1980 && y <= LAST) (o[y] ||= {})[b] = (o[y]?.[b] || 0) + 1; } return o; };
const gogRows = json('gog.json'), epicRows = json('epic.json');
const names = new Map(json('wikidata-genre-names.json').results.bindings.map(r => [r.genre.value, r.genreLabel.value])), wd = {};
for (const r of json('wikidata-genres.json').results.bindings) { const y = +r.y.value, b = bucket(names.get(r.genre.value)); if (b && y >= 1980 && y <= LAST) { (wd[y] ||= {})[b] = (wd[y][b] || 0) + +r.n.value; } }
const releases = { wikidata: wd, steam: Object.fromEntries(Object.entries(steamYears).map(([y, g]) => [y, Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.n]))])), gog: count(gogRows, g => +g.released?.slice(0, 4), g => bucket(g.genres.join(', '))), epic: count(epicRows, g => +g.releaseDate?.slice(0, 4), g => bucket((g.tags || []).filter(t => t.groupName === 'genre').map(t => t.name).filter(t => t !== 'Indie').join(', '))) };
const storePrice = new Map(); for (const g of epicRows) { const p = (g.price?.totalPrice?.originalPrice || 0) / 100; if (p) storePrice.set(key(g.title), p); } for (const g of gogRows) if (g.price > 0) storePrice.set(key(g.title), g.price); for (const [k, g] of steam) if (g.price) storePrice.set(k, g.price);

// ---------- games with a published budget, team size or sales figure ----------
// Remakes share a name, so a record matches on name and year (one year apart at most).
const G = [], byKey = new Map(), at = (t, y, gap = 1) => { const k = key(t), l = byKey.get(k) || byKey.set(k, []).get(k); let g = l.find(q => Math.abs(q.y - y) <= gap); if (!g) { g = { k, t: t.replace(/ \((?:\d{4} ?)?(?:video )?(?:game)?\)$/, ''), y, B: [], R: [], C: [], T: [] }; l.push(g); G.push(g); } return g; };
const part = fs.existsSync(`${RAW}/wikipedia.jsonl`) ? 'wikipedia.jsonl' : 'wikipedia.jsonl.part', wikiUrl = t => `https://en.wikipedia.org/wiki/${encodeURIComponent(t.replace(/ /g, '_'))}`;
const articles = fs.existsSync(`${RAW}/${part}`) ? read(part).split('\n').filter(Boolean).map(l => JSON.parse(l)) : []; if (fs.existsSync(`${RAW}/wikipedia-indie.jsonl`)) { const have = new Map(articles.map((a, i) => [a.id, i])); for (const a of read('wikipedia-indie.jsonl').split('\n').filter(Boolean).map(l => JSON.parse(l))) { a.indie = true; if (have.has(a.id)) articles[have.get(a.id)] = a; else articles.push(a); } }
if (part.endsWith('.part')) console.warn('WARNING: Wikipedia download is not finished; using what there is.');
const FIX = fs.existsSync('sources/game-corrections.json') ? JSON.parse(fs.readFileSync('sources/game-corrections.json', 'utf8')) : { reject: [] }, isRejected = (game, field, s) => FIX.reject.some(r => r.game === game && r.field === field && s.startsWith(r.starts || ''));
for (const a of articles) {
  const y = Math.min(...[...`${a.released || a.release || ''} ${a.t.match(/\((\d{4}) /)?.[1] || ''}`.matchAll(/(?<!\d)(19[5-9]\d|20[0-3]\d)(?!\d)/g)].map(m => +m[1])); if (!isFinite(y)) continue;
  const g = at(a.t, y); g.y = y; g.genre = bucket(a.genre || ''); { const devs = (a.developer || '').split(/;|, (?=[A-Z])/).map(x => x.trim()).filter(Boolean); g.dev = devs.find(x => !/[()]/.test(x)) || devs[0] || null; } g.pub = (a.publisher || '').split(/;|, (?=[A-Z])/)[0].trim() || null; g.wiki = a.t; g.indie = a.indie; g.console = /playstation|xbox|nintendo|switch|wii|gamecube|dreamcast|saturn|genesis|mega drive|\bios\b|android|stadia/i.test(a.platforms || '');
  for (const s of a.s) { const src = { q: s.slice(0, 420), url: wikiUrl(a.t), s: 'Wikipedia article' }, add = (field, list, v) => { if (v && !isRejected(a.t, field, s)) list.push({ ...src, ...v }); }; const b = budget(s), r = revenue(s), c = copies(s), t = team(s);
    add('budget', g.B, b && usd(b, y) && { ...usd(b, y), rank: 1 }); add('revenue', g.R, r && usd(r, y) && { v: usd(r, y).value, rank: 1 }); add('copies', g.C, c && { v: c }); add('team', g.T, t && { v: t }); if (SOLO.test(s) && !partial(s) && !isRejected(a.t, 'solo', s)) g.S ??= src; }
}
// Wikidata names a person, not a company, as the only developer. Where the article credits someone else, the article wins.
for (const r of json('wikidata-solo.json').results.bindings) { const t = r.gLabel.value, who = r.people.value, st = steamId.get(+r.steam?.value), y = +r.y?.value || st?.y; if (+r.devs.value !== 1 || who.includes('|') || !y || /^Q\d+$/.test(t) || isRejected(t, 'solo', '')) continue;
  const g = at(t, y); if (isRejected(g.wiki, 'solo', '')) continue; if (g.wiki && g.dev && !key(g.dev).split(' ').some(w => w.length > 2 && key(who).split(' ').includes(w))) continue; g.dev ??= who; g.st ??= st; g.S = { s: 'Wikidata', url: r.g.value, q: `Wikidata names one person as the only developer: ${who}.` }; }
// Figures looked up by hand for small games, each with its own source.
const HAND = fs.existsSync('sources/small-games.json') ? JSON.parse(fs.readFileSync('sources/small-games.json', 'utf8')).games : [], site = u => new URL(u).hostname.replace(/^www\./, '');
// Early access and full release can be years apart, so a name that exists only once matches on the name alone.
for (const h of HAND) { const same = (byKey.get(key(h.t)) || []).filter(q => q.y >= FIRST), g = same.length === 1 && Math.abs(same[0].y - h.y) <= 14 ? same[0] : at(h.t, h.y), src = k => ({ q: h[`${k}Note`], url: h[`${k}Url`], s: site(h[`${k}Url`]) });
  g.hand = true; if (h.team) { g.T = [{ v: h.team, ...src('team') }]; g.S = null; } if (h.budget) g.B.push({ value: h.budget, low: h.budgetLow || h.budget, high: h.budgetHigh || h.budget, rank: 5, cash: h.cashOnly, ...src('budget') }); if (h.copies) g.C.push({ v: h.copies, est: h.copiesEst, ...src('copies') }); if (h.revenue != null) g.R.push({ v: h.revenue, rank: 5, net: h.revenueNet || undefined, early: h.early, kind: h.revenueEst ? 'tracker' : undefined, ...src('revenue') }); }
const money = s => { const m = s.replace(/,/g, '').match(/([\d.]+)(?:\s*[–-]\s*([\d.]+))?/); return m ? { low: +m[1] * 1e6, high: +(m[2] || m[1]) * 1e6, value: (+m[1] + +(m[2] || m[1])) / 2 * 1e6 } : null; };
{ const $ = wikiPage('List_of_most_expensive_video_games_to_develop'); $('style,sup').remove(); $('table.wikitable').each((i, t) => { if (i === 1) return; const carry = []; $(t).find('tr').slice(2).each((_, tr) => {
  const c = []; let k = 0; const cells = $(tr).find('th,td').toArray(); for (let col = 0; col < (i ? 8 : 7); col++) { if (carry[col]?.left > 0) { carry[col].left--; c.push(carry[col].v); continue; } const e = cells[k++]; if (!e) { c.push(''); continue; } const v = $(e).text().replace(/\s+/g, ' ').trim(), rs = +$(e).attr('rowspan') || 1; if (rs > 1) carry[col] = { left: rs - 1, v }; c.push(v); }
  const y = +(c[1].match(/\d{4}/) || [0])[0]; if (!y) return; const o = i ? 1 : 0, total = money(c[4 + o] || ''), dev = money(c[2 + o] || ''), v = total || dev; if (v && !(y < 2000 && !dev && c[3 + o]) && !/film|series/i.test(c[0])) at(c[0], y).B.push({ ...v, rank: i ? 2 : 3, s: 'Wikipedia: most expensive games', url: wikiUrl('List of most expensive video games to develop'), q: `${i ? `Estimate by ${c[2]}` : 'Figure from the company or court papers'}: ${total ? 'total' : 'development'} cost $${(total ? c[4 + o] : c[2 + o])} million${total && c[3 + o] ? `, of which marketing $${c[3 + o]} million` : ''}.` }); }); }); }
const bq = d3.group(csv('src_budgets.csv'), r => r.game), rq = d3.group(csv('src_revenue_units.csv'), r => r.game), Z = 'Data Settles It (Zenodo)', zUrl = 'https://zenodo.org/records/24463178';
for (const r of csv('merged_35_games.csv')) { const g = at(r.game, +r.release_year); g.pub ??= r.publisher; const v = +r.budget_usd_m * 1e6, src = bq.get(r.game)?.[0], ur = rq.get(r.game)?.at(-1);
  g.B.push({ value: v, low: +r.budget_low_usd_m * 1e6 || v, high: +r.budget_high_usd_m * 1e6 || v, rank: 4, s: Z, url: src?.url || zUrl, q: r.budget_note, inc: r.budget_includes });
  if (r.revenue_usd_m !== '') g.R.push({ v: +r.revenue_usd_m * 1e6, rank: 4, s: Z, url: ur?.url || zUrl, q: `${r.revenue_method}. ${r.units_note}`, copies: +r.units_m * 1e6 || null, kind: /units x/.test(r.revenue_method) ? 'copies' : 'reported' }); }
for (const [, l] of d3.group(json('wikidata-units.json').results.bindings, r => r.g.value)) { const r = d3.greatest(l, q => +q.n.value), v = +r.n.value, y = d3.min(l, q => +q.y?.value || undefined); // one item can list many release dates
  if (v >= 500 && v <= 3e8 && y && !/^Q\d+$/.test(r.gLabel.value)) { at(r.gLabel.value, y, 3).C.push({ v, s: 'Wikidata', url: r.g.value, q: `Wikidata records ${d3.format(',')(v)} copies sold.` }); } }

const typical = y => (y < 2006 ? 50 : y < 2020 ? 60 : 70), clean = x => x && Object.fromEntries(Object.entries({ s: x.s, url: /^http/.test(x.url) ? x.url : zUrl, q: x.q, inc: x.inc }).filter(e => e[1])), games = [];
for (const g of G) { const k = g.k;
  const st0 = steam.get(k), st = g.st || (st0 && Math.abs(st0.y - g.y) <= 1 ? st0 : null); if (!g.y || g.y < FIRST || g.y > LAST) continue;
  const b = g.B.sort((a, c) => c.rank - a.rank || c.value - a.value)[0], rep = g.R.sort((a, c) => c.rank - a.rank || c.v - a.v)[0], c = d3.greatest(g.C, x => x.v), t = d3.greatest(g.T, x => x.v), out = { t: g.t, y: g.y, g: g.genre || st?.genre || null, dev: g.dev || st?.devs[0] || null, pub: g.pub || null };
  if (b) { out.b = r3(b.value); if (b.cash) out.cash = true; if (b.high > b.low * 1.05) out.br = [r3(b.low), r3(b.high)]; out.bs = clean(b); }
  if (t) { out.n = t.v; out.ns = clean(t); }
  else if (g.S) { out.n = 1; out.ns = clean(g.S); }
  if (st) out.id = st.id;
  // Small: ten people or fewer, or an unknown team on at most $1M in 2025 dollars. A sentence about the first months of a big project does not count.
  const cheap = b && b.value * CPI[2025] / CPI[Math.min(2025, g.y)] <= 1e6; if (out.n ? out.n <= 10 && (g.hand || out.n === 1 || !t || !partial(t.q)) : cheap) out.small = true;
  const free = st && !st.price; // copies x price says nothing about a free game
  // Old full-price games are sold cheaply today, so today's price only stands for the launch price of indie and recent games.
  const today = storePrice.get(k), price = today && ((g.y >= 2006 && (st?.indie || g.indie || out.small || (b && b.value < 5e6))) || g.y >= 2021) ? today : null, byCopies = c && !free && (price || !(g.indie || out.small) || g.y < 2006) ? { v: c.v * (price || typical(g.y)), k: c.est ? 'tracker' : 'copies', p: price || typical(g.y), assumed: !price, copies: c.v, ...clean(c) } : null;
  let R = rep ? { v: rep.v, k: rep.kind || 'reported', copies: rep.copies || undefined, net: rep.net, ...clean(rep) } : null; if (byCopies && (!R || (rep.rank < 4 && byCopies.v > R.v * 4))) R = byCopies; // an old milestone, not the lifetime figure
  if ((!R || (out.small && R.k === 'copies' && st?.gross > R.v * 1.5) || (rep?.early && R.v === rep.v && st?.gross > R.v)) && st?.gross && st.reviews >= (out.n <= 10 ? 10 : 50) && (g.console === false || !b || st.gross > b.value)) // Steam alone cannot show that a console game lost money
     R = { v: st.gross, k: 'steam', p: st.price, reviews: st.reviews, s: 'Steam reviews', url: `https://store.steampowered.com/app/${st.id}`, q: `Estimate: ${d3.format(',')(st.reviews)} Steam reviews × ${d3.format('.3~g')(multiplier(st.y))} copies per review × $${st.price}. ${g.console === false ? 'Steam only.' : 'Steam only, so the real figure is higher.'}` };
  if (R) { out.r = r3(R.v); delete R.v; out.rs = R; } if (c || out.rs?.copies) out.c = Math.max(c?.v || 0, out.rs?.copies || 0);
  if (free) out.free = true;
  if (out.b || out.n || (out.r && out.rs.k !== 'steam')) games.push(out);
}
// Well-known Steam games with no published figure, so that a search still finds them.
const listed = new Set(games.map(g => g.id).filter(Boolean)), listedNames = new Set(games.map(g => `${key(g.t)}|${g.y}`)), catalog = rows.filter(r => r.reviews >= 1000 && r.genre && !listed.has(r.id) && !listedNames.has(`${key(r.t)}|${r.y}`)).map(r => [r.t, r.y, r.genre, r.devs[0] || r.pub, r3(r.gross), r.reviews, r.id]);
// ---------- studios ----------
const staff = new Map(); for (const r of json('wikidata-staff.json').results.bindings) { const n = r.dLabel.value, v = +r.n.value, y = +(r.t?.value || '').slice(0, 4) || null; if (/^Q\d+$/.test(n) || !(v > 0)) continue; const k = key(n), p = staff.get(k); if (!p || (y || 0) > (p.y || 0)) staff.set(k, { n: v, y, url: r.d.value, name: n }); }
// Porting houses are listed as developers of games they did not make.
const PORTER = /\((?:mac|linux|osx|macos)[^)]*\)|^(?:aspyr|feral interactive|virtual programming)/i;
const byDev = new Map(); for (const r of rows) for (const d of r.devs) { if (PORTER.test(d)) continue; const k = key(d.replace(/,? (inc|ltd|llc|gmbh|corp|co)\.?$/i, '')); if (!k) continue; const o = byDev.get(k) || byDev.set(k, { name: d, list: [] }).get(k); o.list.push(r); }
const studios = [...byDev].map(([k, o]) => { const s = staff.get(k), paid = o.list.filter(r => r.gross), sum = d3.sum(paid, r => r.gross), best = d3.greatest(paid, r => r.gross), by = d3.rollups(o.list.filter(r => r.genre), v => d3.sum(v, r => (r.gross || 0) + 1), r => r.genre).sort((a, b) => b[1] - a[1]); return { name: o.name, games: o.list.length, first: d3.min(o.list, r => r.y), last: d3.max(o.list, r => r.y), g: by[0]?.[0] || null, sum: r3(sum), best: best?.t, bestShare: best ? +(best.gross / sum).toFixed(2) : null, staff: s?.n, staffYear: s?.y, staffUrl: s?.url }; }).filter(s => s.sum > 0).sort((a, b) => b.sum - a.sum).filter((s, i) => i < 400 || s.staff);

// ---------- industry, layoffs, crowdfunding ----------
const $v = cheerio.load(read('industry-revenue.html')), tab = i => $v('table').eq(i).find('tr').toArray().map(r => $v(r).find('th,td').toArray().map(c => $v(c).text().trim())).filter(r => /^\d{4}$/.test(r[0])), val = s => (/\d/.test(s || '') ? +s.replace(/[^\d.]/g, '') : 0);
const industry = new Map(tab(0).map(r => [+r[0], { year: +r[0], total: val(r[1]), pc: 0, mobile: 0, vr: 0 }])); for (const r of tab(1)) Object.assign(industry.get(+r[0]), { arcade: val(r[1]), console: val(r[2]), handheld: val(r[3]) }); for (const r of tab(2)) Object.assign(industry.get(+r[0]), { pc: val(r[1]), mobile: val(r[2]), vr: val(r[3]) });
const $l = wikiPage('2022-2026_video_game_industry_layoffs'); $l('sup,style').remove(); const layoffs = $l('table').toArray().map(t => $l(t).find('tr').toArray().map(r => $l(r).find('th,td').toArray().map(c => $l(c).text().trim()))).find(t => /layoffs/i.test(t[0]?.[1])).slice(1).filter(r => /^\d{4}$/.test(r[0])).map(r => ({ year: +r[0], jobs: val(r[1]) }));
const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(`${RAW}/kickstarter.xlsx`); const ws = wb.worksheets[1], H = ws.getRow(1).values, cell = (r, k) => { const x = r.getCell(H.indexOf(k)).value; return x?.result ?? x?.text ?? x; }, kick = [];
ws.eachRow((r, i) => { const n = +cell(r, 'teamSize'), p = +cell(r, 'usdPledged'); if (i > 1 && n > 0 && p > 0) kick.push({ t: String(cell(r, 'projectName')), y: +new Date(cell(r, 'launchedAt')).getFullYear(), n, raised: Math.round(p), status: cell(r, 'deliveryStatus'), url: cell(r, 'link') }); });

const out = { built: new Date().toISOString(), genres: GENRES, cpi: CPI, releases, steam: { salesTo: SALES_TO, years: steamYears, genres: steamGenre, self: selfPublished, games: rows.length, skipped }, catalog, games: games.sort((a, b) => a.y - b.y || a.t.localeCompare(b.t)), studios, industry: [...industry.values()], layoffs, kickstarter: kick, counts: { gog: gogRows.length, epic: epicRows.length, articles: articles.length } };
fs.writeFileSync('web/data/games.json', JSON.stringify(out));
const roi = games.filter(g => g.b && g.r); console.log({ steam: rows.length, skipped, games: games.length, budget: games.filter(g => g.b).length, team: games.filter(g => g.n).length, roi: roi.length, kinds: d3.rollup(roi, v => v.length, g => g.rs.k), all3: roi.filter(g => g.n).length, solo: games.filter(g => g.n === 1).length, small: games.filter(g => g.small).length, catalog: catalog.length, self: selfPublished, studios: studios.length, withStaff: studios.filter(s => s.staff).length, kick: kick.length, layoffs, MB: (fs.statSync('web/data/games.json').size / 1e6).toFixed(2) });
