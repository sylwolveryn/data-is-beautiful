// Turns data/raw/* into web/data/datasets.json. Every transformation of the source numbers happens here.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { loadSources } from './lib/sources.mjs';
import { GROUPS, CAUSES } from './lib/causes.mjs';
import { parseToll, parseYears, disease, londonCause } from './lib/parse.mjs';
import { unzipSync, strFromU8 } from 'fflate';
import { national } from './lib/national.mjs';
import { needRawData } from './lib/lfs.mjs'; needRawData();
const require = createRequire(import.meta.url), cheerio = require('cheerio'), ExcelJS = require('exceljs'), d3 = await import('d3');
const RAW = 'data/raw/', read = f => fs.readFileSync(RAW + f, 'utf8'), json = f => JSON.parse(read(f)), csv = f => d3.csvParse(read(f));
const manual = f => JSON.parse(fs.readFileSync(`data/manual/${f}`, 'utf8'));
const NOW = 2026, known = new Set(CAUSES.map(c => c.id)), datasets = [];

// ---- helpers ----
/** Series = Map(year -> {v, lo, hi, est}) */
const S = () => new Map();
const add = (o, id, y, v, lo, hi, est) => {
  if (!known.has(id)) throw new Error(`unknown cause ${id}`);
  const m = (o[id] ??= S()), p = m.get(y) ?? { v: 0, lo: 0, hi: 0, est: 0 };
  p.v += v; p.lo += lo ?? v; p.hi += hi ?? v; p.est ||= est ? 1 : 0; m.set(y, p);
};
const spread = (o, id, [a, b], t) => { const n = b - a + 1; for (let y = a; y <= Math.min(b, NOW - 1); y++) add(o, id, y, t.v / n, t.lo / n, t.hi / n, 1); };
const world = (slug, col) => new Map(csv(`owid/${slug}.csv`).filter(r => r.Entity === 'World' && r[col] !== '').map(r => [+r.Year, +r[col]]));
const interp = (pts, log) => { // piecewise interpolation, flat beyond the ends
  const p = [...pts].sort((a, b) => a[0] - b[0]);
  return y => {
    const i = d3.bisector(d => d[0]).left(p, y);
    if (i === 0) return p[0][1]; if (i >= p.length) return p.at(-1)[1];
    const [a, va] = p[i - 1], [b, vb] = p[i], t = (y - a) / (b - a);
    return log ? va * (vb / va) ** t : va + (vb - va) * t;
  };
};
const pack = m => { const e = [...m].sort((a, b) => a[0] - b[0]), r = v => +v.toPrecision(5); const band = e.some(([, p]) => Math.abs(p.lo - p.hi) > 1); return { y: e.map(d => d[0]), v: e.map(d => r(d[1].v)), ...(band && { lo: e.map(d => r(d[1].lo)), hi: e.map(d => r(d[1].hi)) }), e: e.map(d => d[1].est) }; };
const packN = m => { const e = [...m].sort((a, b) => a[0] - b[0]); return { y: e.map(d => d[0]), v: e.map(d => +d[1].toPrecision(6)) }; };
const emit = (meta, o, total) => {
  for (const [k, m] of Object.entries(o)) { for (const [y, p] of m) if (!Number.isFinite(p.v) || p.v < 0) throw new Error(`${meta.id} ${k} ${y}: ${p.v}`); if (![...m.values()].some(p => p.v > 0)) delete o[k]; }
  datasets.push({ geo: 'World', full: false, ...meta, causes: Object.fromEntries(Object.entries(o).map(([k, m]) => [k, pack(m)])), total: total ? packN(total) : null });
  return o;
};

// ---- WHO Global Health Estimates ----
const GHE = { 30: 'infectious.tb', 100: 'infectious.hiv', 110: 'infectious.diarrhoea', 150: 'infectious.measles', 170: 'infectious.meningitis', 185: 'infectious.hepatitis', 220: 'infectious.malaria', 390: 'infectious.pneumonia', 395: 'infectious.covid', 420: 'birth.maternal', 490: 'birth.neonatal', 540: 'hunger.malnutrition', 610: 'chronic.cancer', 800: 'chronic.diabetes', 950: 'chronic.dementia', 1140: 'chronic.stroke', 1170: 'chronic.lung', 1230: 'chronic.liver', 1270: 'chronic.kidney', 1530: 'accidents.road', 1540: 'accidents.poison', 1550: 'accidents.falls', 1560: 'accidents.fire', 1570: 'accidents.drowning', 1580: 'accidents.disaster', 1610: 'suicide.suicide', 1620: 'violence.homicide', 1630: 'violence.war' };
const gheRaw = new Map(d3.range(2000, 2024).map(y => [y, d3.group(json(`who/ghe-${y}.json`), r => r[0])]));
function ghe(only) {
  const o = {}, tot = new Map();
  for (let y = 2000; y <= 2023; y++) {
    const c = {}; for (const rows of only ? [gheRaw.get(y).get(only)] : gheRaw.get(y).values()) for (const [, k, , v] of rows) c[k] = (c[k] || 0) + v;
    const g = k => c[k] || 0, sum = a => a.reduce((s, k) => s + g(k), 0);
    for (const [k, id] of Object.entries(GHE)) add(o, id, y, g(k));
    add(o, 'chronic.heart', y, g(1100) - g(1140));
    add(o, 'infectious.other', y, Math.max(0, g(10) - sum([30, 100, 110, 150, 170, 185, 220, 390, 395, 420, 490, 540])));
    add(o, 'chronic.other', y, Math.max(0, g(600) - g(1100) - sum([610, 800, 950, 1170, 1230, 1270])));
    add(o, 'accidents.other', y, Math.max(0, g(1520) - sum([1530, 1540, 1550, 1560, 1570, 1580])));
    tot.set(y, g(0));
  }
  return [o, tot];
}
const who = { kind: 'intergovernmental', full: true, source: 'who-ghe', method: 'Country estimates by WHO, summed. Every death gets exactly one cause.' };
const [gheW, gheT] = ghe(); emit({ id: 'who-ghe', name: 'WHO Global Health Estimates', ...who }, gheW, gheT);

// ---- single-topic series, World ----
const single = (meta, slug, map, drop = () => false) => { const o = {}; for (const [col, id] of Object.entries(map)) for (const [y, v] of world(slug, col)) if (!drop(y)) add(o, id, y, v); return emit(meta, o); };
const unaids = single({ id: 'unaids', name: 'UNAIDS', kind: 'intergovernmental', source: 'unaids', method: 'Modelled AIDS deaths.' }, 'deaths-from-aids-un', { 'AIDS-related deaths': 'infectious.hiv' });
const igme = {}; for (const [y, v] of world('number-of-neonatal-deaths-by-region', 'Number of neonatal deaths')) add(igme, 'birth.neonatal', y, v);
emit({ id: 'un-igme', name: 'UN IGME newborn deaths', kind: 'intergovernmental', source: 'un-igme', method: 'All deaths in the first 28 days, whatever the cause. WHO counts only deaths from newborn conditions, so it is lower.' }, igme);
single({ id: 'who-tb', name: 'WHO tuberculosis report', kind: 'intergovernmental', source: 'who-tb', method: 'Includes TB deaths among people with HIV, which WHO Global Health Estimates file under HIV.' }, 'tuberculosis-deaths-who', { 'Estimated number of deaths from all forms of tuberculosis': 'infectious.tb' });
single({ id: 'un-mmeig', name: 'UN maternal mortality', kind: 'intergovernmental', source: 'un-mmeig', method: 'Modelled maternal deaths.' }, 'number-of-maternal-deaths-by-region', { 'Estimated maternal deaths': 'birth.maternal' });
single({ id: 'unodc', name: 'UNODC homicides', kind: 'intergovernmental', source: 'unodc', method: 'Intentional homicides from police and health records.' }, 'homicides-unodc', { Homicides: 'violence.homicide' });
single({ id: 'ucdp', name: 'Uppsala conflict data (UCDP)', kind: 'academic', source: 'ucdp', method: 'Event-by-event count of direct conflict deaths; conservative.' }, 'deaths-in-armed-conflicts-by-region', { 'Deaths in armed conflicts': 'violence.war' }, y => y >= 2026); // 2026 is a partial year
{ const o = {}; for (const c of ['Non-state', 'Extrastate', 'Intrastate', 'Interstate']) for (const [y, v] of world('deaths-in-wars-correlates-of-war', c)) if (y <= 2007) add(o, 'violence.war', y, v); emit({ id: 'cow', name: 'Correlates of War', kind: 'academic', source: 'cow', method: 'Mostly combatant deaths. Years after 2007 are dropped because only civil wars are updated.' }, o); }
{ const o = {}; for (const c of ['Civil wars', 'Interstate wars']) for (const [y, v] of world('deaths-in-wars-project-mars', c)) add(o, 'violence.war', y, v); emit({ id: 'mars', name: 'Project Mars', kind: 'academic', source: 'mars', method: 'Soldiers killed in conventional wars.' }, o); }
const brecke = single({ id: 'brecke', name: 'Brecke Conflict Catalog', kind: 'historian', source: 'brecke', method: 'Known conflicts since 1400, deaths spread across each war. Undercounts: many conflicts have no toll.' }, 'global-deaths-in-violent-political-conflicts-over-the-long-run', { 'Deaths in ongoing conflicts - Conflict type: all': 'violence.war' });
single({ id: 'gtd', name: 'Global Terrorism Database', kind: 'academic', source: 'gtd', method: 'Media-based event count.' }, 'terrorism-deaths', { Fatalities: 'violence.terrorism' }, y => y === 1993);
const emdat = single({ id: 'emdat', name: 'EM-DAT disasters', kind: 'academic', source: 'emdat', method: 'Droughts are left out here because their deaths are famine deaths.' }, 'number-of-deaths-from-natural-disasters', Object.fromEntries(['Earthquakes', 'Volcanoes', 'Floods', 'Landslides', 'Storms', 'Wildfires', 'Extreme temperatures'].map(c => [c, 'accidents.disaster'])), y => y >= 2026);
const famine = single({ id: 'wpf', name: 'World Peace Foundation famines', kind: 'historian', source: 'wpf-famines', method: 'Famines with 100,000+ deaths, spread across their years.' }, 'deaths-from-famines-by-region-and-year', { 'Deaths from famines': 'hunger.famine' });
const yearly = (rows, date, val) => { const last = d3.rollup(rows, r => +r.at(-1)[val], r => +r[date].slice(0, 4)); const ys = [...last.keys()].sort(); return ys.map((y, i) => [y, Math.max(0, last.get(y) - (i ? last.get(ys[i - 1]) : 0))]); };
{ const r = csv('owid/cumulative-covid-deaths-region.csv').filter(d => d.Entity === 'World').sort((a, b) => d3.ascending(a.Day, b.Day)), o = {}; for (const [y, v] of yearly(r, 'Day', 'Total confirmed deaths due to COVID-19')) if (y < NOW) add(o, 'infectious.covid', y, v); emit({ id: 'who-covid', name: 'COVID-19 deaths reported by governments', kind: 'government', source: 'who-covid', method: 'Confirmed deaths as reported by national governments to WHO.' }, o); }
{ const r = csv('news/economist-excess-world.csv'), k = 'cumulative_estimated_daily_excess_deaths', o = {}; const lo = new Map(yearly(r, 'date', `${k}_ci_95_bot`)), hi = new Map(yearly(r, 'date', `${k}_ci_95_top`)); for (const [y, v] of yearly(r, 'date', k)) if (y < 2024) add(o, 'infectious.covid', y, v, Math.min(v, lo.get(y)), Math.max(v, hi.get(y))); emit({ id: 'economist', name: 'The Economist excess deaths', kind: 'news', source: 'economist', method: 'All deaths above normal during the pandemic, not only confirmed COVID-19.' }, o); }

// ---- historians: epidemics ----
const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(RAW + 'marani/epidemics.xlsx');
const marani = {};
wb.worksheets[0].eachRow((r, i) => { const g = n => r.getCell(n).value, v = +g(4) * 1000; if (i > 1 && v > 0 && +g(2)) spread(marani, disease(String(g(8))), [+g(2), Math.max(+g(2), +g(3) || +g(2))], { v, lo: v, hi: v }); });
emit({ id: 'marani', outbreaks: true, name: 'Global Epidemics Dataset', kind: 'historian', source: 'marani', method: 'Epidemic outbreaks only; everyday (endemic) deaths are missing. Tolls spread evenly across each outbreak.' }, marani);

// ---- Wikipedia lists ----
const tables = page => { const $ = cheerio.load(json(`wikipedia/${page}.json`).parse.text['*']); $('style,sup,.sortkey').remove(); return $('table.wikitable').toArray().map(t => $(t).find('tr').toArray().map(r => $(r).find('th,td').toArray().map(c => $(c).text().replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim()))); };
const wiki = {}, events = [];
const wikiEvent = (id, name, years, toll) => { const y = parseYears(years), t = parseToll(toll); if (!y || !t || y[1] - y[0] > 1000) return; spread(wiki, id, y, t); events.push({ name: name.slice(0, 70), id, from: y[0], to: y[1], v: Math.round(t.v), lo: t.lo, hi: t.hi }); };
for (const r of tables('List_of_wars_by_death_toll')[0].slice(1)) wikiEvent('violence.war', r[0], r[2], r[1]);
tables('List_of_epidemics_and_pandemics').forEach((t, i) => { if (i === 0) return; for (const r of t.slice(1)) if (!/COVID-19 pandemic in/i.test(r[0])) wikiEvent(disease(r[3] || ''), r[0], r[1], r[4] || ''); });
for (const r of tables('List_of_famines')[0].slice(1)) if (r.length >= 4) wikiEvent('hunger.famine', r[1], r[0], r[3]);
emit({ id: 'wikipedia', outbreaks: true, name: 'Wikipedia death-toll lists', kind: 'crowd', source: 'wikipedia', method: 'Middle (geometric mean) of each low-high range, spread evenly over the event. War tolls often include famine and disease.' }, wiki);

// ---- abortion ----
const ab = manual('abortion-estimates.json');
{
  const o = {}; for (const p of ab.bayesian) for (let y = p.from; y <= p.to; y++) add(o, 'abortion.induced', y, p.value, p.lo, p.hi);
  const f = interp([[1994, 50.4e6], [2010, 56.3e6]]); for (let y = 1995; y < 2010; y++) add(o, 'abortion.induced', y, f(y), undefined, undefined, 1);
  for (let y = 2020; y <= 2023; y++) add(o, 'abortion.induced', y, 73.3e6, 66.7e6, 82e6, 1);
  emit({ id: 'guttmacher', name: 'Guttmacher-WHO abortion model', kind: 'ngo', source: 'guttmacher', method: 'Includes unreported abortions. 1995-2009 is interpolated; 2020+ repeats the 2015-19 value. The jump after 2014 comes from a new model, not a surge.' }, o);
  const d = {}, g = interp(ab.direct.map(p => [p.from, p.value])); for (let y = 1995; y <= 2003; y++) add(d, 'abortion.induced', y, g(y), undefined, undefined, y !== 1995 && y !== 2003);
  emit({ id: 'sedgh2007', name: 'WHO-Guttmacher 2007 estimate', kind: 'ngo', source: 'guttmacher', method: 'Older method; 1995 and 2003 published, years between interpolated.' }, d);
}
let johnston;
{
  const F = {}; for (const f of fs.readdirSync(RAW + 'johnston').filter(f => f.startsWith('ab-'))) {
    const $ = cheerio.load(fs.readFileSync(`${RAW}johnston/${f}`, 'latin1')), rows = $('table').first().find('tr').toArray().map(r => $(r).find('td,th').toArray().map(c => $(c).text().replace(/\s+/g, ' ').trim()));
    const col = re => (rows[0] || []).findIndex(h => re.test(h)), cols = [col(/abortions \(AWR\)/), col(/abortions, estimated/), col(/abortions, reported/)].filter(i => i > 0), m = new Map();
    for (const r of rows.slice(1)) { if (!/^\d{4}$/.test(r[0])) continue; for (const c of cols) { const x = (r[c] || '').match(/^\(?([\d,]+)\)?/); if (x) { m.set(+r[0], +x[1].replace(/,/g, '')); break; } } }
    F[f.slice(3, -5)] = m;
  }
  const until = {}; // avoid counting a country and its parts twice
  for (const c of 'armenia azerbaijan belarus estonia georgia kazakhstan kyrgyzstan latvia lithuania moldova russia tajikistan turkmenistan ukraine uzbekistan bosniah croatia kosovo macedonia montenegro serbia slovenia'.split(' ')) until[c] = 1991;
  until.czechrep = until.slovakia = 1992;
  const skip = new Set('france guadeloupe martinique reunion frenchguiana mayotte stmartin stpierremiquelon serbiamontenegro crimea abkhazia transnistria nagornokarabakh'.split(' '));
  const o = {}; for (const [c, m] of Object.entries(F)) if (!skip.has(c)) for (const [y, v] of m) if (y > (until[c] || 0) && y <= 2025 && v > 0) add(o, 'abortion.induced', y, v);
  emit({ id: 'johnston', floor: true, name: "Johnston's Archive, reported abortions", kind: 'ngo', source: 'johnston', method: 'Sum of officially reported country figures. Countries without statistics are missing, so it is a floor, not a world total. Recent years are incomplete.' }, o);
  johnston = F;
}


// ---- long-run reconstruction ----
const popW = world('population', 'Population');
const prb = [[-190000, 80], [1, 80], [1200, 60], [1650, 60], [1750, 50], [1850, 40], [1900, 40]]; // PRB births per 1,000
const pop = interp([[-190000, 2], [-50000, 2e6], ...popW], true);
const birthsUN = world('births-and-deaths-projected-to-2100', 'Births'), deathsUN = world('births-and-deaths-projected-to-2100', 'Deaths');
const cbr = interp([...prb, [1950, birthsUN.get(1950) / pop(1950) * 1000]]);
const births = y => birthsUN.get(y) ?? cbr(y) / 1000 * pop(y);
const growth = y => { const h = y < -10000 ? 2000 : y < 1700 ? 50 : 10, a = Math.max(-190000, y - h), b = Math.min(1950, y + h); return (pop(b) - pop(a)) / (b - a); };
// 1900-1949: slide the death rate from the 1900 model value to the UN's 1950 value; crises are added on top below.
const cdr1900 = (births(1900) - growth(1900)) / pop(1900), cdr1950 = deathsUN.get(1950) / pop(1950);
const deathsModel = y => deathsUN.get(y) ?? (y > 1900 ? (cdr1900 + (cdr1950 - cdr1900) * (y - 1900) / 50) * pop(y) : births(y) - growth(y));
const u5 = interp(world('child-mortality', 'Under-five mortality rate (selected)')), infUN = world('number-of-infant-deaths', 'Infant deaths');
const infants = y => infUN.get(y) ?? births(y) * 0.268 * Math.min(1, u5(y) / u5(1800)); // 26.8%: Volk & Atkinson 2013
const LE = interp(world('life-expectancy', 'Life expectancy')), w = y => Math.min(1, Math.max(0, (LE(y) - 28.5) / (LE(2000) - 28.5)));
const G = (o, y, pre) => Object.entries(o).filter(([k]) => k.startsWith(pre)).reduce((s, [, m]) => s + (m.get(y)?.v || 0), 0);
{
  const T = gheT.get(2000), modern = { endemic: (G(gheW, 2000, 'infectious') + G(gheW, 2000, 'birth') + G(gheW, 2000, 'hunger')) / T, chronic: G(gheW, 2000, 'chronic') / T, acc: G(gheW, 2000, 'accidents') / T, hom: gheW['violence.homicide'].get(2000).v / T, war: gheW['violence.war'].get(2000).v / T, sui: G(gheW, 2000, 'suicide') / T, other: 0 };
  const hg = { endemic: 70.1, chronic: 9.2, acc: 8.1, hom: 6.3, war: 5.2, sui: 0, other: 1.9 }, hs = d3.sum(Object.values(hg)); // Gurven & Kaplan 2007, 3,328 deaths
  const names = { chronic: 'chronic.unspecified', acc: 'accidents.unspecified', hom: 'violence.homicide', sui: 'suicide.suicide', other: 'other.unclassified' };
  const o = {}, tot = new Map(), at = (s, id, y) => s[id]?.get(y)?.v || 0;
  const years = [...d3.range(-190000, -10000, 5000), ...d3.range(-10000, -500, 100), ...d3.range(-500, 0), ...d3.range(1, 2024)];
  for (const y of years) {
    let D = y >= 2000 ? gheT.get(y) : deathsModel(y); const inf = Math.min(infants(y), D * 0.6);
    tot.set(y, D); add(o, 'birth.infant_any', y, inf, undefined, undefined, y < 1990);
    if (y >= 2000) { // WHO causes; infant deaths outside newborn conditions are taken out of infections, where most belong
      const extra = Math.max(0, inf - at(gheW, 'birth.neonatal', y)), I = G(gheW, y, 'infectious') - at(gheW, 'infectious.covid', y);
      for (const [k, m] of Object.entries(gheW)) if (k !== 'birth.neonatal' && m.has(y)) add(o, k, y, m.get(y).v * (k.startsWith('infectious') && k !== 'infectious.covid' ? Math.max(0, 1 - extra / I) : 1));
      continue;
    }
    const ev = {}; // documented crises
    const src = y < 1500 ? wiki : marani;
    for (const [k, m] of Object.entries(src)) if (k.startsWith('infectious') && m.has(y)) ev[k] = m.get(y).v;
    if (y >= 1990) ev['infectious.hiv'] = at(unaids, 'infectious.hiv', y);
    ev['hunger.famine'] = at(y < 1870 ? wiki : famine, 'hunger.famine', y);
    if (y >= 1900) ev['accidents.disaster'] = at(emdat, 'accidents.disaster', y);
    const share = Object.fromEntries(Object.keys(hg).map(k => [k, (1 - w(y)) * hg[k] / hs + w(y) * modern[k]]));
    // Violence: small-scale societies' level until the first states (3000 BC), then an assumed straight-line fall by 1400.
    const f = Math.min(1, Math.max(0, (1400 - y) / 4400)); share.war = hg.war / hs * f; share.hom = hg.hom / hs * f + modern.hom * (1 - f);
    const base = { ...share }; delete base.war; base.endemic = Math.max(0.02, share.endemic - inf / D);
    const warDoc = y < 1400 ? at(wiki, 'violence.war', y) : at(brecke, 'violence.war', y), war = Math.max(warDoc, share.war * D);
    if (y > 1900 && y < 1950) { D += d3.sum(Object.values(ev)) + war; tot.set(y, D); }
    let evSum = d3.sum(Object.values(ev)) + war; const room = D - inf, cap = Math.min(1, room * 0.9 / evSum); evSum *= cap;
    const scale = (room - evSum) / d3.sum(Object.values(base));
    add(o, 'violence.war', y, war * cap, undefined, undefined, 1);
    for (const [k, v] of Object.entries(ev)) if (v) add(o, k, y, v * cap, undefined, undefined, 1);
    add(o, 'infectious.unspecified', y, base.endemic * scale, undefined, undefined, 1);
    for (const [k, id] of Object.entries(names)) if (base[k] > 0) add(o, id, y, base[k] * scale, undefined, undefined, 1);
  }
  emit({ id: 'longrun', name: 'Long-run reconstruction, 190,000 BC to 2023', kind: 'historian', full: true, source: 'prb', modelled: true, method: 'A model, not records. Deaths = births (PRB) minus population growth (HYDE). Causes slide from the pattern in 50+ small-scale societies to WHO 2000 as life expectancy rises; documented wars, epidemics and famines are placed on top. The fall of violence between 3000 BC and 1400 is an assumption. Before 1900 crises are carved out of a smooth total, so crisis years are understated. WHO takes over in 2000.' }, o, tot);
}

// ---- USA ----
{
  const o = {}, tot = new Map(), M = { 'Unintentional injuries': 'accidents.unspecified', "Alzheimer's disease": 'chronic.dementia', Stroke: 'chronic.stroke', CLRD: 'chronic.lung', Diabetes: 'chronic.diabetes', 'Heart disease': 'chronic.heart', 'Influenza and pneumonia': 'infectious.pneumonia', Suicide: 'suicide.suicide', Cancer: 'chronic.cancer', 'Kidney disease': 'chronic.kidney' };
  for (const r of json('cdc/leading-causes-1999-2017.json')) r.cause_name === 'All causes' ? tot.set(+r.year, +r.deaths) : add(o, M[r.cause_name], +r.year, +r.deaths);
  const W = { malignant_neoplasms_c00_c97: 'chronic.cancer', diabetes_mellitus_e10_e14: 'chronic.diabetes', alzheimer_disease_g30: 'chronic.dementia', influenza_and_pneumonia_j09_j18: 'infectious.pneumonia', chronic_lower_respiratory: 'chronic.lung', nephritis_nephrotic_syndrome: 'chronic.kidney', diseases_of_heart_i00_i09: 'chronic.heart', cerebrovascular_diseases: 'chronic.stroke', covid_19_u071_underlying_cause_of_death: 'infectious.covid' };
  for (const r of json('cdc/weekly-2020-2023.json')) { const y = +r.mmwryear; if (y > 2022) continue; tot.set(y, (tot.get(y) || 0) + +r.all_cause); for (const [k, id] of Object.entries(W)) add(o, id, y, +(r[k] || 0)); }
  for (const [y, t] of tot) add(o, 'other.unclassified', y, t - Object.entries(o).filter(([k]) => k !== 'other.unclassified').reduce((s, [, m]) => s + (m.get(y)?.v || 0), 0));
  emit({ id: 'cdc', residual: true, name: 'US CDC death certificates', geo: 'USA', kind: 'government', full: true, source: 'cdc-nchs', method: 'Leading causes 1999-2017 and weekly counts 2020-2022. Everything else is "Unclassified". 2018-2019 are not in these two files.' }, o, tot);
  const n = {}; for (const [y, v] of yearly(csv('news/nyt-covid-us.csv'), 'date', 'deaths')) if (y < 2023) add(n, 'infectious.covid', y, v); // series stops in March 2023
  emit({ id: 'nyt', name: 'New York Times COVID-19', geo: 'USA', kind: 'news', source: 'nyt', method: 'Compiled daily from state and county health departments.' }, n);
  const p = {}; for (const r of csv('news/wapo-police-shootings.csv')) { const y = +r.date.slice(0, 4); if (y < 2025) add(p, 'violence.police', y, 1); }
  emit({ id: 'wapo', name: 'Washington Post police shootings', geo: 'USA', kind: 'news', source: 'wapo', method: 'Fatal shootings by on-duty police, from news and records.' }, p);
}

// ---- London 1636-1751 ----
{
  const o = {}, tot = new Map();
  for (const f of fs.readdirSync(RAW + 'london')) { const seen = new Set(); for (const r of json(`london/${f}`) || []) { const k = `${r.name}|${r.split_year}|${r.count}`; if (seen.has(k) || !r.count) continue; seen.add(k); add(o, londonCause(r.name), r.year, r.count); tot.set(r.year, (tot.get(r.year) || 0) + r.count); } }
  emit({ id: 'london', name: 'London Bills of Mortality', geo: 'London', kind: 'historian', full: true, source: 'london-bills', method: 'Yearly parish totals written down at the time. Clerks\' wording mapped to modern groups; infant "teeth" and "convulsions" are filed as infant deaths. Some years are lost.' }, o, tot);
}

// ---- optional: IHME export dropped into data/raw/ihme/*.csv by the user ----
if (fs.existsSync(RAW + 'ihme')) {
  const M = [[/^tuberculosis$/i, 'infectious.tb'], [/^hiv\/aids$/i, 'infectious.hiv'], [/^malaria$/i, 'infectious.malaria'], [/^diarrheal diseases$/i, 'infectious.diarrhoea'], [/^lower respiratory infections$/i, 'infectious.pneumonia'], [/^covid-19$/i, 'infectious.covid'], [/^measles$/i, 'infectious.measles'], [/^meningitis$/i, 'infectious.meningitis'], [/^neonatal disorders$/i, 'birth.neonatal'], [/^maternal disorders$/i, 'birth.maternal'], [/^nutritional deficiencies$/i, 'hunger.malnutrition'], [/^neoplasms$/i, 'chronic.cancer'], [/^stroke$/i, 'chronic.stroke'], [/^diabetes mellitus$/i, 'chronic.diabetes'], [/^chronic respiratory diseases$/i, 'chronic.lung'], [/^chronic kidney disease$/i, 'chronic.kidney'], [/^cirrhosis/i, 'chronic.liver'], [/^alzheimer/i, 'chronic.dementia'], [/^road injuries$/i, 'accidents.road'], [/^falls$/i, 'accidents.falls'], [/^drowning$/i, 'accidents.drowning'], [/^self-harm$/i, 'suicide.suicide'], [/^interpersonal violence$/i, 'violence.homicide'], [/^conflict and terrorism$/i, 'violence.war']];
  const o = {}; for (const f of fs.readdirSync(RAW + 'ihme').filter(f => f.endsWith('.csv'))) for (const r of csv(`ihme/${f}`)) { const g = k => r[`${k}_name`] ?? r[k]; if (g('measure') !== 'Deaths' || g('metric') !== 'Number' || g('location') !== 'Global' || g('sex') !== 'Both' || g('age') !== 'All ages') continue; const h = M.find(([re]) => re.test(g('cause'))); if (h) add(o, h[1], +r.year, +r.val, +r.lower, +r.upper); }
  if (Object.keys(o).length) emit({ id: 'ihme', name: 'IHME Global Burden of Disease', kind: 'academic', source: 'ihme-gbd', method: 'Independent model from the University of Washington.' }, o);
}

// ---- countries ----
const places = [{ id: 'World', name: 'World', group: 'world', defaults: ['longrun', 'guttmacher', 'johnston'], range: [1800, 2023] }], popC = {}, deathsC = {};
{
  const byCode = (slug, cols, drop = () => false) => { // code -> Map(year -> number[])
    const out = {}; for (const r of csv(`owid/${slug}.csv`)) { if (!/^[A-Z]{3}$/.test(r.Code) || drop(+r.Year) || cols.every(c => r[c] === '')) continue; (out[r.Code] ??= new Map()).set(+r.Year, cols.map(c => +r[c] || 0)); } return out;
  };
  const names = new Map(csv('owid/population.csv').filter(r => /^[A-Z]{3}$/.test(r.Code)).map(r => [r.Code, r.Entity]));
  const norm = n => n.toLowerCase().normalize('NFD').replace(/&/g, 'and').replace(/[^a-z]/g, ''), iso = new Map([...names].map(([c, n]) => [norm(n), c]));
  const ALIAS = { unitedstatesofamerica: 'USA', usa: 'USA', chinaprovinceoftaiwanonly: 'TWN', roctaiwan: 'TWN', prchina: 'CHN', hongkongsar: 'HKG', macau: 'MAC', iranislamicrepublicof: 'IRN', republicofkorea: 'KOR', koreajapanesecolony: null, democraticpeoplessrepublicofkorea: 'PRK', laopeoplesdemocraticrepublic: 'LAO', libyanarabjamahiriya: 'LBY', syrianarabrepublic: 'SYR', unitedrepublicoftanzania: 'TZA', democraticrepublicofthecongo: 'COD', bruneidarussalam: 'BRN', czechrepublic: 'CZE', czechrep: 'CZE', republicofmoldova: 'MDA', russianfederation: 'RUS', occupiedpalestinianterritory: 'PSE', saintvincentandgrenadines: 'VCT', stvincentgrenadines: 'VCT', virginislandsusa: 'VIR', virginislands: 'VIR', falklandislandsmalvinas: 'FLK', falklandis: 'FLK', micronesiafederatedstatesof: 'FSM', micronesia: 'FSM', timorleste: 'TLS', bosniah: 'BIH', dominicanrep: 'DOM', faeroeis: 'FRO', francetotal: 'FRA', france: 'FRA', macedonia: 'MKD', trinidadtobago: 'TTO', turkscaicos: 'TCA', uae: 'ARE', britain: 'GBR', unitedkingdomincludingcrowncolonies: 'GBR', burma: 'MMR', czechoslovakia: 'CSK', czechoslovakiaformer: 'CSK', ussr: 'SUN', ussrformer: 'SUN', sovietunion: 'SUN', yugoslavia: 'YUG', yugoslaviaformer: 'YUG', serbiaandmontenegroformer: 'SCG', serbiamontenegro: 'SCG', germanyformerfederalrepublic: 'BRD', frgermany: 'BRD', germanyformerdemocraticrepublic: 'DDR', eastgermany: 'DDR' };
  const FORMER = { CSK: 'Czechoslovakia (former)', SUN: 'Soviet Union (former)', YUG: 'Yugoslavia (former)', SCG: 'Serbia and Montenegro (former)', BRD: 'West Germany (former)', DDR: 'East Germany (former)' };
  const codeOf = n => { const k = norm(n); return k in ALIAS ? ALIAS[k] : iso.get(k); };
  const un = byCode('births-and-deaths-projected-to-2100', ['Deaths'], y => y > 2023), pops = byCode('population', ['Population'], y => y < 1800);
  const S1 = (slug, col, id, meta, drop) => ({ data: byCode(slug, [].concat(col), drop), id, meta });
  const topics = [
    S1('deaths-from-aids-un', 'AIDS-related deaths', 'infectious.hiv', { id: 'unaids', name: 'UNAIDS', kind: 'intergovernmental', source: 'unaids', method: 'Modelled AIDS deaths.' }),
    S1('number-of-neonatal-deaths-by-region', 'Number of neonatal deaths', 'birth.neonatal', { id: 'un-igme', name: 'UN IGME newborn deaths', kind: 'intergovernmental', source: 'un-igme', method: 'All deaths in the first 28 days, whatever the cause. WHO and national records count only deaths from newborn conditions, so they are lower.' }),
    S1('tuberculosis-deaths-who', 'Estimated number of deaths from all forms of tuberculosis', 'infectious.tb', { id: 'who-tb', name: 'WHO tuberculosis report', kind: 'intergovernmental', source: 'who-tb', method: 'Includes TB deaths among people with HIV.' }),
    S1('number-of-maternal-deaths-by-region', 'Estimated maternal deaths', 'birth.maternal', { id: 'un-mmeig', name: 'UN maternal mortality', kind: 'intergovernmental', source: 'un-mmeig', method: 'Modelled maternal deaths.' }),
    S1('homicides-unodc', 'Homicides', 'violence.homicide', { id: 'unodc', name: 'UNODC homicides', kind: 'intergovernmental', source: 'unodc', method: 'Intentional homicides from police and health records.' }),
    S1('deaths-in-armed-conflicts', ['Best estimate', 'Low estimate', 'High estimate'], 'violence.war', { id: 'ucdp', name: 'Uppsala conflict data (UCDP)', kind: 'academic', source: 'ucdp', method: 'Direct conflict deaths, counted in the country where they happened.' }, y => y >= 2026),
    S1('terrorism-deaths', 'Fatalities', 'violence.terrorism', { id: 'gtd', name: 'Global Terrorism Database', kind: 'academic', source: 'gtd', method: 'Media-based event count.' }, y => y === 1993),
    S1('number-of-deaths-from-natural-disasters', ['Earthquakes', 'Volcanoes', 'Floods', 'Landslides', 'Storms', 'Wildfires', 'Extreme temperatures'], 'accidents.disaster', { id: 'emdat', name: 'EM-DAT disasters', kind: 'academic', source: 'emdat', method: 'Droughts are left out because their deaths are famine deaths.' }, y => y >= 2026),
    S1('deaths-from-famines-by-country-and-year', 'Deaths from famines', 'hunger.famine', { id: 'wpf', name: 'World Peace Foundation famines', kind: 'historian', source: 'wpf-famines', method: 'Famines with 100,000+ deaths, spread across their years.' }),
  ];
  const inGhe = id => [...gheRaw.values()].every(m => m.has(id));

  // National registers
  const mdb = national(RAW + 'whomd'), whoName = new Map(d3.csvParse(strFromU8(Object.values(unzipSync(fs.readFileSync(RAW + 'whomd/mort_country_codes.zip')))[0])).map(r => [r.country, r.name])), reg = {};
  const NOT = new Set(['Ryu Kyu Islands', 'Sudan, Former', 'Netherlands Antilles', 'Germany, West Berlin', 'Rodrigues', 'United Kingdom, England and Wales', 'United Kingdom, Northern Ireland', 'United Kingdom, Scotland', 'China']);
  for (const [k, years] of Object.entries(mdb)) { const [c, area] = k.split('|'), n = whoName.get(c); if (area || NOT.has(n)) continue; const id = codeOf(n); if (id) reg[id] = years; else console.warn('no country code for', n); }
  for (const [y, a] of Object.entries(reg.BRD)) { const b = reg.DDR[y]; if (!b || reg.DEU[y]) continue; const causes = { ...a.causes }; for (const [id, v] of Object.entries(b.causes)) causes[id] = (causes[id] || 0) + v; reg.DEU[y] = { total: a.total + b.total, causes }; } // West + East Germany before 1990

  // Historians' outbreaks and world-war tolls
  const outbreaks = {}; wb.worksheets[0].eachRow((r, i) => { const g = n => r.getCell(n).value, v = +g(4) * 1000, c = i > 1 && codeOf(String(g(1)).split(',')[0]); if (c && v > 0 && +g(2)) spread(outbreaks[c] ??= {}, disease(String(g(8))), [+g(2), Math.max(+g(2), +g(3) || +g(2))], { v, lo: v, hi: v }); });
  const wars = {}; for (const [page, span] of [['World_War_I_casualties', [1914, 1918]], ['World_War_II_casualties', [1939, 1945]]]) {
    const t = tables(page)[0], col = t[0].findIndex(h => /^total deaths/i.test(h)); const seen = new Set();
    for (const r of t.slice(1)) { const c = codeOf(r[0].replace(/\(.*/, '').trim()), toll = parseToll((r[col] || '').replace(/see table.*/i, '')); if (!c || !toll || seen.has(c)) continue; seen.add(c); spread(wars[c] ??= {}, 'violence.war', c === 'CHN' && span[0] === 1939 ? [1937, 1945] : span, toll); }
  }
  const covid = d3.group(csv('owid/cumulative-covid-deaths-region.csv').filter(r => /^[A-Z]{3}$/.test(r.Code)), r => r.Code), excess = d3.group(csv('news/economist-excess-countries.csv'), r => r.iso3c);
  const abort = {}; for (const [n, m] of Object.entries(johnston)) { if (n === 'france' && johnston.francetotal) continue; const c = codeOf(n); if (c) abort[c] = m; }

  for (const id of [...names.keys(), ...Object.keys(FORMER)]) {
    const before = datasets.length, name = names.get(id) ?? FORMER[id], one = (meta, o, tot) => { if (Object.values(o).some(m => [...m.values()].some(p => p.v > 0))) emit({ ...meta, geo: id }, o, tot); };
    let first = null, last = null; const D0 = [];
    if (inGhe(id)) { const [o, t] = ghe(id); one({ id: 'who-ghe', name: 'WHO Global Health Estimates', ...who, method: 'WHO estimate for this country. Every death gets exactly one cause; vague causes on death certificates are reassigned.' }, o, t); first = 2000; last = 2023; D0.push('who-ghe'); }
    if (reg[id]) {
      const o = {}, t = new Map(), cover = []; for (const [y, d] of Object.entries(reg[id])) { const u = un[id]?.get(+y)?.[0], c = u ? d.total / u : null; if (c !== null && c < 0.5) continue; if (c !== null) cover.push(c); for (const [k, v] of Object.entries(d.causes)) add(o, k, +y, v); t.set(+y, d.total); }
      if (t.size) {
        const c = cover.length ? d3.mean(cover) : null; one({ id: 'national', name: 'National death registers', kind: 'government', full: true, source: 'who-mdb', method: `Death certificates counted by the national statistics office and sent to WHO.${c === null ? '' : c > 0.97 ? ' Practically every death is registered.' : ` On average ${Math.round(c * 100)}% of the deaths the UN estimates are registered.`} The coding rules changed four times, so small jumps between causes can be artefacts. "Old age" and "Unclassified" are what doctors wrote down.` }, o, t);
        const [a, b] = d3.extent(t.keys()); if (!D0.length || (t.size >= 15 && b >= 2015 && (c === null || c > 0.9))) { D0.length = 0; D0.push('national'); [first, last] = [a, b]; }
      }
    }
    if (id === 'JPN') {
      const cells = f => new TextDecoder('shift_jis').decode(fs.readFileSync(RAW + f)).split(/\r?\n/).map(l => l.split(',')), o = {}, t = new Map(), rows = []; let on = false;
      for (const r of cells('japan/causes-1899-2011.csv')) { if (r[0] === 'HB') on = r[1] === 'Total'; if (on && r[0] === 'HS' && +r[1] < 1950) rows.push(r); }
      const lead = { gut: [], chest: [] }, nn = x => +x || 0; for (const r of cells('japan/leading-causes.csv')) if (/^\d{4}$/.test(r[0])) for (let i = 1; i < r.length; i += 2) { if (/^Gastroenteritis/.test(r[i])) lead.gut.push([+r[0], +r[i + 1]]); if (/^Pneu\. & Bronch/.test(r[i])) lead.chest.push([+r[0], +r[i + 1]]); }
      const gut = interp(lead.gut), chest = interp(lead.chest);
      for (const r of rows) { const y = +r[1], T = +r[2], n = i => nn(r[2 + 2 * i]), people = T / +r[3] * 1e5, put = (k, v, e) => { if (v > 0) add(o, k, y, v, undefined, undefined, e); };
        put('infectious.tb', n(1)); put('chronic.cancer', n(2)); put('chronic.diabetes', n(3)); put('chronic.heart', n(4) + n(5)); put('chronic.stroke', n(6)); put('infectious.pneumonia', Math.max(n(7), chest(y) * people / 1e5 - n(8)), !lead.chest.some(p => p[0] === y)); put('chronic.lung', n(8) + n(9)); put('chronic.other', n(10)); put('chronic.liver', n(11)); put('chronic.kidney', n(12)); put('chronic.oldage', n(13)); put('accidents.unspecified', n(14)); put('suicide.suicide', n(16)); put('infectious.diarrhoea', gut(y) * people / 1e5, !lead.gut.some(p => p[0] === y));
        put('other.unclassified', T - d3.sum(Object.values(o), m => m.get(y)?.v || 0)); t.set(y, T); }
      one({ id: 'japan-vs', residual: true, name: 'Vital Statistics of Japan, 1899-1949', kind: 'government', full: true, source: 'japan-vs', method: 'Ministry of Health counts of the leading causes; the rest is "Unclassified". Gut infections and bronchitis are published every fifth year and interpolated between. 1944-1946 were never compiled. From 1950 the same records are in the national registers with more detail. War deaths abroad are not included.' }, o, t); D0.push('japan-vs'); first = 1899;
    }
    if (id === 'CHN') { // sample areas: rates in urban and rural areas, weighted by the urban share, scaled to the UN's total
      const w = new Map(json('worldbank/china-urban-share.json')[1].map(r => [+r.date, r.value / 100])), P = {}, o = {}, t = new Map();
      for (const r of d3.csvParse(strFromU8(Object.values(unzipSync(fs.readFileSync(RAW + 'whomd/mort_pop.zip')))[0]))) if (r.Country === '3068') P[r.SubDiv + r.Year] = (P[r.SubDiv + r.Year] || 0) + +r.Pop1;
      for (const y of d3.range(1987, 2000)) { const u = mdb['3068|A51']?.[y], r = mdb['3068|A41']?.[y], pu = P['A51' + y], pr = P['A41' + y]; if (!u || !r || !pu || !pr) continue; const rate = k => w.get(y) * (u.causes[k] || 0) / pu + (1 - w.get(y)) * (r.causes[k] || 0) / pr, ks = [...new Set([...Object.keys(u.causes), ...Object.keys(r.causes)])], sum = d3.sum(ks, rate), T = un.CHN.get(y)[0]; for (const k of ks) add(o, k, y, rate(k) / sum * T, undefined, undefined, 1); t.set(y, T); }
      one({ id: 'china-sample', name: 'China death registers, scaled up', kind: 'government', full: true, modelled: true, source: 'who-mdb', method: 'China reported only selected urban and rural areas, under 10% of its deaths. Here their death rates are weighted by the urban share of the population and scaled to the UN total. The areas were not a random sample, so treat this as a rough picture.' }, o, t); D0.push('china-sample', 'wpf', 'un-wpp'); first = 1950;
    }
    if (un[id]) { const o = {}, t = new Map(); for (const [y, [v]] of un[id]) { add(o, 'other.unclassified', y, v); t.set(y, v); } one({ id: 'un-wpp', totalOnly: true, name: 'UN total deaths (no causes)', kind: 'intergovernmental', full: true, source: 'un-wpp', method: 'How many people died each year, without saying of what. Fills years when no causes were recorded.' }, o, t); deathsC[id] = new Map([...un[id]].map(([y, [v]]) => [y, v])); }
    for (const { data, id: k, meta } of topics) if (data[id]) { const o = {}; for (const [y, v] of data[id]) k === 'violence.war' ? add(o, k, y, ...v) : add(o, k, y, d3.sum(v)); one(meta, o); }
    if (covid.has(id)) { const o = {}; for (const [y, v] of yearly(covid.get(id).slice().sort((a, b) => d3.ascending(a.Day, b.Day)), 'Day', 'Total confirmed deaths due to COVID-19')) if (y < NOW) add(o, 'infectious.covid', y, v); one({ id: 'who-covid', name: 'COVID-19 deaths reported by the government', kind: 'government', source: 'who-covid', method: 'Confirmed deaths as reported to WHO.' }, o); }
    if (excess.has(id)) { const k = 'cumulative_estimated_daily_excess_deaths', r = excess.get(id), o = {}, lo = new Map(yearly(r, 'date', `${k}_ci_95_bot`)), hi = new Map(yearly(r, 'date', `${k}_ci_95_top`)); for (const [y, v] of yearly(r, 'date', k)) if (y < 2024) add(o, 'infectious.covid', y, v, Math.min(v, lo.get(y)), Math.max(v, hi.get(y))); one({ id: 'economist', name: 'The Economist excess deaths', kind: 'news', source: 'economist', method: 'All deaths above normal during the pandemic, not only confirmed COVID-19. Modelled where a country published no totals. Years below normal count as zero.' }, o); }
    if (outbreaks[id]) one({ id: 'marani', outbreaks: true, name: 'Global Epidemics Dataset', kind: 'historian', source: 'marani', method: 'Epidemic outbreaks listed for this country only; most outbreaks have no known toll.' }, outbreaks[id]);
    if (wars[id]) one({ id: 'wikipedia', outbreaks: true, name: 'World war deaths (Wikipedia)', kind: 'crowd', source: 'wikipedia', method: 'Total deaths of this country in WWI and WWII, middle of the low-high range, spread evenly over the war years. Borders of the time; may include war famine and disease.' }, wars[id]);
    if (abort[id]) { const o = {}; for (const [y, v] of abort[id]) if (v > 0 && y <= 2025) add(o, 'abortion.induced', y, v); one({ id: 'johnston', name: "Johnston's Archive, reported abortions", kind: 'ngo', source: 'johnston', method: 'Compiled from official reports. Unreported abortions are missing, and the newest years can be incomplete.' }, o); }
    const mine = datasets.slice(before); if (!mine.some(d => d.id !== 'un-wpp')) { datasets.length = before; continue; }
    if (mine.some(d => d.id === 'johnston')) D0.push('johnston');
    if (first === null) { D0.push(...mine.filter(d => !d.full && d.id !== 'johnston').map(d => d.id)); const y = mine.flatMap(d => Object.values(d.causes).flatMap(c => c.y)); first = Math.max(1900, d3.min(y)); last = d3.max(y); }
    if (pops[id]) popC[id] = new Map([...pops[id]].map(([y, [v]]) => [y, v]));
    places.push({ id, name, group: FORMER[id] ? 'history' : 'country', defaults: D0, range: [first, Math.max(first + 1, last ?? 2023)] });
  }
}
places.push({ id: 'London', name: 'London, 1636-1751', group: 'history', defaults: ['london'], range: [1636, 1751] });

const popYears = [...d3.range(-190000, -10000, 5000), ...d3.range(-10000, 0, 100), ...d3.range(1, 2024)];
popC.World = new Map(popYears.map(y => [y, pop(y)])); deathsC.World = new Map(popYears.map(y => [y, deathsModel(y)]));
fs.rmSync('web/data/geo', { recursive: true, force: true }); fs.mkdirSync('web/data/geo', { recursive: true });
for (const p of places) {
  const mine = datasets.filter(d => d.geo === p.id); if (new Set(mine.map(d => d.id)).size !== mine.length) throw new Error(`${p.id}: duplicate dataset id`);
  const file = JSON.stringify({ datasets: mine, population: popC[p.id] ? packN(popC[p.id]) : null, deaths: deathsC[p.id] ? packN(deathsC[p.id]) : null }); fs.writeFileSync(`web/data/geo/${p.id}.json`, file);
  p.sources = mine.length; p.causes = mine.some(d => d.full && d.id !== 'un-wpp');
}
const out = { built: new Date().toISOString(), groups: GROUPS, causes: CAUSES, places, events: events.filter(e => e.v >= 1e6).sort((a, b) => a.from - b.from) };
fs.writeFileSync('web/data/index.json', JSON.stringify(out)); fs.rmSync('web/data/datasets.json', { force: true });
fs.writeFileSync('web/data/sources.json', JSON.stringify(loadSources()));
fs.mkdirSync('web/vendor', { recursive: true }); fs.copyFileSync('node_modules/d3/dist/d3.min.js', 'web/vendor/d3.min.js');
for (const p of places.filter(p => ['World', 'London', 'USA', 'HUN', 'CHN', 'JPN'].includes(p.id))) for (const d of datasets.filter(d => d.geo === p.id)) { const ys = Object.values(d.causes).flatMap(c => c.y); console.log(`${p.id.padEnd(7)} ${d.id.padEnd(12)} ${d3.min(ys)}..${d3.max(ys)}  ${Object.keys(d.causes).length} causes`); }
console.log(`${places.length} places, ${datasets.length} datasets, ${(fs.readdirSync('web/data/geo').reduce((a, f) => a + fs.statSync(`web/data/geo/${f}`).size, 0) / 1e6).toFixed(1)} MB`);
