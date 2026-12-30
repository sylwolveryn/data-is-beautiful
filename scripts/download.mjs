// Downloads raw data listed in sources/*.json into data/raw/.
//   node scripts/download.mjs [--only=id,id] [--force]
import fs from 'node:fs';
import path from 'node:path';
import { loadSources } from './lib/sources.mjs';
import { distil } from './lib/wikitext.mjs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { needRawData } from './lib/lfs.mjs'; needRawData();
const arg = n => process.argv.find(a => a.startsWith(`--${n}`));
const only = arg('only')?.split('=')[1].split(','), force = !!arg('force');
const RAW = 'data/raw', UA = { 'User-Agent': 'data-is-beautiful/1.0 (personal research)' };
const log = [], sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(90000) });
      if (r.ok) return Buffer.from(await r.arrayBuffer());
      if (i >= tries || ![429, 500, 502, 503, 504].includes(r.status)) throw Object.assign(new Error(`HTTP ${r.status}`), { fatal: true });
    } catch (e) { if (e.fatal || i >= tries) throw e; }
    await sleep(3000 * i);
  }
}
async function save(url, out, sid, make) {
  const f = path.join(RAW, out);
  if (!force && fs.existsSync(f)) { log.push({ source: sid, out, status: 'cached', bytes: fs.statSync(f).size }); return; }
  try {
    const b = make ? await make() : await get(url);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, b);
    log.push({ source: sid, url, out, status: 'ok', bytes: b.length, fetched: new Date().toISOString() });
  } catch (e) { log.push({ source: sid, url, out, status: 'failed', error: e.message }); console.error(`FAILED ${sid} ${url}: ${e.message}`); }
}
async function pool(jobs, n) { const q = [...jobs]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await q.shift()(); })); }

let wikiNext = 0; // one shared pace for all Wikipedia API calls below
async function readArticles(s, find) {
  const e = s.endpoints[0], f = path.join(RAW, e.out), part = f + '.part'; if (!force && fs.existsSync(f)) return log.push({ source: s.id, out: e.out, status: 'cached', bytes: fs.statSync(f).size });
  const ask = async q => { for (let i = 1; ; i++) { const at = Math.max(Date.now(), wikiNext); wikiNext = at + 6300; await sleep(at - Date.now()); const r = await fetch(`https://en.wikipedia.org/w/api.php?format=json&formatversion=2&maxlag=5&${q}`, { headers: UA, signal: AbortSignal.timeout(90000) }); if (r.ok) { const j = await r.json(); if (!j.error) return j; if (!/maxlag|too-busy|ratelimited/.test(j.error.code) || i >= 8) throw new Error(j.error.info); await sleep(15000 * Math.min(i, 4)); continue; } else if (![429, 503].includes(r.status) || i >= 8) throw new Error(`HTTP ${r.status}`); await sleep(Math.max(5, +r.headers.get('retry-after') || 0) * 1000 * Math.min(i, 4)); } };
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true }); const pick = `${part}.ids`; if (!fs.existsSync(pick)) fs.writeFileSync(pick, JSON.stringify([...new Set(await find(ask, part))]));
    const ids = JSON.parse(fs.readFileSync(pick, 'utf8')), have = new Set(fs.existsSync(part) ? fs.readFileSync(part, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l).id) : []); let left = ids.filter(i => !have.has(i)), misses = 0; const total = left.length; console.log(`${s.id}: ${total} articles to read`);
    while (left.length && misses < 5) {
      const j = await ask(`action=query&prop=revisions&rvprop=content&rvslots=main&pageids=${left.slice(0, 50).join('|')}`), got = (j.query?.pages || []).filter(p => p.revisions), done = new Set(got.map(p => p.pageid));
      fs.appendFileSync(part, got.map(p => JSON.stringify({ id: p.pageid, ...distil(p.title, p.revisions[0].slots.main.content) }) + '\n').join('')); misses = done.size ? 0 : misses + 1; left = done.size ? left.filter(i => !done.has(i)) : left.slice(50);
      if (Math.floor(left.length / 1000) !== Math.floor((left.length + done.size) / 1000)) console.log(`${s.id}: ${total - left.length}/${total}`);
    }
    const n = fs.readFileSync(part, 'utf8').split('\n').filter(Boolean).length; if (n < ids.length * 0.98) throw new Error(`only ${n} of ${ids.length} articles`); fs.renameSync(part, f); fs.rmSync(pick, { force: true }); fs.rmSync(`${part}.queries`, { force: true });
    log.push({ source: s.id, url: e.url, out: e.out, status: 'ok', bytes: fs.statSync(f).size, fetched: new Date().toISOString() });
  } catch (x) { log.push({ source: s.id, url: e.url, out: e.out, status: 'failed', error: x.message }); console.error(`FAILED ${s.id}`, x.message); }
}
const adapters = {
  // Country rows for one year (both sexes, all ages); world totals are summed in build.mjs.
  async 'who-ghe'(s) {
    const base = s.endpoints[0].url, years = Array.from({ length: 24 }, (_, i) => 2000 + i);
    await pool(years.map(y => () => {
      const q = `$filter=${encodeURIComponent(`DIM_YEAR_CODE eq ${y} and DIM_SEX_CODE eq 'TOTAL' and DIM_AGEGROUP_CODE eq 'TOTAL' and VAL_DTHS_COUNT_NUMERIC gt 0`)}&$select=DIM_COUNTRY_CODE,DIM_GHECAUSE_CODE,DIM_GHECAUSE_TITLE,VAL_DTHS_COUNT_NUMERIC`;
      return save(`${base}?${q}`, `who/ghe-${y}.json`, s.id, async () => {
        let url = `${base}?${q}`, rows = [];
        while (url) { const j = JSON.parse(await get(url)); rows.push(...j.value); url = j['@odata.nextLink']; }
        if (!rows.length) throw new Error('no rows');
        return Buffer.from(JSON.stringify(rows.map(r => [r.DIM_COUNTRY_CODE, r.DIM_GHECAUSE_CODE, r.DIM_GHECAUSE_TITLE, r.VAL_DTHS_COUNT_NUMERIC])));
      });
    }), 4);
  },
  async 'london-bills'(s) {
    await pool(Array.from({ length: 119 }, (_, i) => 1636 + i).map(y => () =>
      save(`${s.endpoints[0].url}?start-year=${y}&end-year=${y}&bill-type=general&limit=9000`, `london/causes-${y}.json`, s.id)), 4);
  },
  async johnston(s) {
    const e = s.endpoints[0];
    await save(e.url, e.out, s.id);
    const pages = [...new Set([...fs.readFileSync(`${RAW}/${e.out}`, 'latin1').matchAll(/href="(ab-[a-z]+\.html)"/g)].map(m => m[1]))];
    await pool(pages.map(p => () => save(new URL(p, e.url).href, `johnston/${p}`, s.id)), 4);
  },
  // 550 MB, so it goes straight to disk.
  async steam(s) {
    const e = s.endpoints[0], f = path.join(RAW, e.out); if (!force && fs.existsSync(f)) return log.push({ source: s.id, out: e.out, status: 'cached', bytes: fs.statSync(f).size });
    try { const r = await fetch(e.url, { headers: UA }); if (!r.ok) throw new Error(`HTTP ${r.status}`); fs.mkdirSync(path.dirname(f), { recursive: true }); await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(f + '.part')); fs.renameSync(f + '.part', f); log.push({ source: s.id, url: e.url, out: e.out, status: 'ok', bytes: fs.statSync(f).size, fetched: new Date().toISOString() }); }
    catch (x) { log.push({ source: s.id, url: e.url, out: e.out, status: 'failed', error: x.message }); console.error('FAILED steam', x.message); }
  },
  async epic(s) {
    const e = s.endpoints[0], query = 'query($c:Int,$s:Int){Catalog{searchStore(count:$c,start:$s,category:"games/edition/base",country:"US",locale:"en-US",sortBy:"title",sortDir:"ASC"){elements{id title releaseDate seller{name} developerDisplayName publisherDisplayName tags{name groupName} price(country:"US"){totalPrice{originalPrice}}} paging{total}}}}';
    const page = async start => { for (let i = 1; ; i++) { try { const r = await fetch(e.url, { method: 'POST', headers: { ...UA, 'content-type': 'application/json' }, body: JSON.stringify({ query, variables: { c: 40, s: start } }), signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); const j = (await r.json()).data?.Catalog?.searchStore; if (!j?.elements) throw new Error('no elements'); return j; } catch (x) { if (i >= 3) throw x; await sleep(3000 * i); } } };
    await save(e.url, e.out, s.id, async () => { const a = await page(0), out = [...a.elements], starts = []; for (let i = 40; i < a.paging.total; i += 40) starts.push(i); await pool(starts.map(i => async () => { out.push(...(await page(i)).elements); }), 3); return Buffer.from(JSON.stringify([...new Map(out.map(g => [g.id, g])).values()])); });
  },
  async gog(s) {
    const e = s.endpoints[0], page = async p => JSON.parse(await get(`${e.url}?limit=48&page=${p}&order=asc:title&productType=in:game&countryCode=US&currencyCode=USD&locale=en-US`));
    await save(e.url, e.out, s.id, async () => { const a = await page(1), out = [...a.products]; await pool(Array.from({ length: a.pages - 1 }, (_, i) => async () => { out.push(...(await page(i + 2)).products); }), 3); return Buffer.from(JSON.stringify([...new Map(out.map(g => [g.id, { title: g.title, released: g.releaseDate, onGog: g.storeReleaseDate, dev: g.developers, pub: g.publishers, genres: g.genres.map(x => x.name), tags: g.tags.map(x => x.name), price: +(g.price?.baseMoney?.amount ?? NaN), rating: g.reviewsRating }])).values()])); });
  },
  // Articles with a game infobox; only the infobox and the sentences with figures are kept.
  // Wikipedia allows anonymous clients 10 requests a minute, so only articles that mention money, teams or sales are read. Progress is kept in a .part file.
  'wikipedia-games': s => readArticles(s, async (ask, part) => {
    const FIND = ['"development budget"', '"budget of"', '"production budget"', '"marketing budget"', '"million" "to develop"', '"cost" "million" "to make"', '"team size"', '"person team"', '"people worked on"', '"team of" "people"', '"team of" "developers"', '"development team" "people"', '"team grew"', '"full-time" "developers"', '"grossed"', '"in revenue"', '"recouped"', '"million copies"', '"million units"', '"copies sold"'];
    const qf = `${part}.queries`, doneQ = fs.existsSync(qf) ? JSON.parse(fs.readFileSync(qf, 'utf8')) : {}, seen = new Set();
    for (const q of FIND) { const mine = doneQ[q] || []; if (!doneQ[q]) for (let o = 0; o < 2000; o += 500) { const j = await ask(`action=query&list=search&srnamespace=0&srlimit=500&srprop=&srinfo=totalhits&sroffset=${o}&srsearch=${encodeURIComponent(`hastemplate:"Infobox video game" ${q}`)}`); mine.push(...j.query.search.map(p => p.pageid)); if (!j.continue) break; } doneQ[q] = mine; fs.writeFileSync(qf, JSON.stringify(doneQ)); mine.forEach(i => seen.add(i)); }
    return seen;
  }),
  // Every article in the category "Indie games", where most solo and small-team games are.
  'wikipedia-indie': s => readArticles(s, async ask => { const ids = []; let c = ''; do { const j = await ask(`action=query&list=categorymembers&cmtitle=Category:Indie_games&cmnamespace=0&cmprop=ids&cmlimit=500${c}`); ids.push(...j.query.categorymembers.map(p => p.pageid)); c = j.continue ? `&cmcontinue=${encodeURIComponent(j.continue.cmcontinue)}` : ''; } while (c); return ids; }),
};
const t0 = Date.now();
const list = loadSources().filter(s => !only || only.includes(s.id));
await pool(list.map(s => async () => {
  if (s.adapter) await adapters[s.adapter](s);
  else for (const e of s.endpoints) await save(e.url, e.out, s.id);
}), 6);
fs.mkdirSync(RAW, { recursive: true });
if (!only) fs.writeFileSync(`${RAW}/_manifest.json`, JSON.stringify(log, null, 1));
const n = k => log.filter(l => l.status === k).length;
console.log(`${n('ok')} downloaded, ${n('cached')} cached, ${n('failed')} failed, ${(log.reduce((a, l) => a + (l.bytes || 0), 0) / 1e6).toFixed(1)} MB, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
process.exitCode = n('failed') ? 1 : 0;
