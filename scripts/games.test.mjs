import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
const D = JSON.parse(fs.readFileSync('web/data/games.json')), find = (t, y) => D.games.find(g => g.t === t && (!y || g.y === y));
test('every figure has a source link', () => { for (const g of D.games) for (const [v, s] of [[g.b, g.bs], [g.n, g.ns], [g.r, g.rs]]) if (v != null) assert.ok(/^https?:\/\//.test(s?.url) && s.q, `${g.t} has a figure without a source`); });
test('figures are in a possible range', () => { for (const g of D.games) { assert.ok(g.y >= 1990 && g.y <= 2026, g.t); if (g.b) assert.ok(g.b >= 10 && g.b <= 2e9, `${g.t} budget ${g.b}`); if (g.n) assert.ok(g.n >= 1 && g.n <= 10000, `${g.t} team ${g.n}`); if (g.r != null) assert.ok(g.r >= 0 && g.r < 4e10, `${g.t} sales ${g.r}`); } });
test('no game appears twice', () => { const s = new Set(); for (const g of D.games) { const k = `${g.t}|${g.y}`; assert.ok(!s.has(k), k); s.add(k); } });
test('known games', () => {
  const near = (a, b, t = 0.05) => assert.ok(Math.abs(a / b - 1) <= t, `${a} is not near ${b}`);
  near(find('Grand Theft Auto V').b, 265.9e6); near(find('Grand Theft Auto V').r / find('Grand Theft Auto V').b, 51.9); near(find('The Witcher 3: Wild Hunt').b, 81.1e6); assert.equal(find('Concord').r, 0);
  near(find('Crash Bandicoot', 1996).b, 1.7e6); assert.equal(find('Grand Theft Auto V').n, 1000);
});
test('remakes stay apart from originals', () => { const a = find('Resident Evil 2', 1998), b = find('Resident Evil 2', 2019); assert.ok(a && b && a.b !== b.b); });
test('industry revenue adds up', () => { for (const r of D.industry) { const sum = r.arcade + r.console + r.handheld + r.pc + r.mobile + r.vr; assert.ok(Math.abs(sum - r.total) <= 3.5, `${r.year}: parts ${sum}, total ${r.total}`); } });
test('Steam estimates', () => { assert.ok(D.steam.games > 140000); for (const g of D.genres) { const s = D.steam.genres[g.id]; assert.ok(s.med > 100 && s.med < s.p90 && s.over1m < s.over100k && s.top1 > 0 && s.top1 < 1, g.id); } });
test('releases exist for every year since 1990', () => { for (let y = 1990; y <= 2025; y++) assert.ok(Object.values(D.releases.wikidata[y]).reduce((a, b) => a + b, 0) > 500, String(y)); });
test('estimates that show a loss are never based on Steam alone for console games', () => { for (const g of D.games) if (g.rs?.k === 'steam' && g.b && g.r < g.b) assert.ok(!/real figure is higher/.test(g.rs.q), g.t); });
test('small teams', () => { const S = D.games.filter(g => g.small); assert.ok(S.length > 1000); for (const g of S) assert.ok(g.n ? g.n <= 10 : g.b, g.t); for (const t of ['Megabonk', 'Balatro', 'Stardew Valley', 'Vampire Survivors', 'Undertale']) assert.equal(find(t)?.n, 1, t); assert.ok(!find('Fallout 3')?.small); });
test('Baldur\'s Gate 3 has a budget and sales', () => { const g = find("Baldur's Gate 3"); assert.ok(g?.b && g.r && g.y === 2023); });
test('a search finds well-known games without published figures', () => { assert.ok(D.catalog.length > 3000); for (const c of D.catalog) assert.ok(c[0] && c[1] >= 1990 && c[6], c[0]); });
