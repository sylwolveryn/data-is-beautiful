// Checks the built data against figures published elsewhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const I = JSON.parse(fs.readFileSync('web/data/index.json', 'utf8')), D = { datasets: I.places.flatMap(p => JSON.parse(fs.readFileSync(`web/data/geo/${p.id}.json`, 'utf8')).datasets) };
/** 'who-ghe' = World; 'HUN/national' = one country */
const ds = id => { const [g, d] = id.includes('/') ? id.split('/') : ['World', id]; return D.datasets.find(q => q.geo === g && q.id === d); };
const at = (s, y) => { const i = s.y.indexOf(y); return i < 0 ? undefined : s.v[i]; };
const val = (id, c, y) => at(ds(id).causes[c], y), near = (a, b, tol, m) => assert.ok(b === 0 ? a === 0 : Math.abs(a / b - 1) <= tol, `${m}: got ${a}, expected ~${b}`);
const sum = (id, c) => ds(id).causes[c].v.reduce((a, b) => a + b, 0);
test('full datasets: causes add up to the total', () => {
  for (const d of D.datasets.filter(d => d.full)) for (const [i, y] of d.total.y.entries()) near(Object.values(d.causes).reduce((s, c) => s + (at(c, y) || 0), 0), d.total.v[i], 0.005, `${d.geo} ${d.id} ${y}`);
});
test('WHO world deaths 2019 ~ 55-58M', () => near(at(ds('who-ghe').total, 2019), 56.5e6, 0.04, 'GHE 2019'));
test('London plague 1665 = 68,596; all burials 97,306', () => { assert.equal(val('London/london', 'infectious.plague', 1665), 68596); near(at(ds('London/london').total, 1665), 97306, 0.001, 'burials'); });
test('US deaths 2017 = 2,813,503', () => near(at(ds('USA/cdc').total, 2017), 2813503, 0.0001, 'CDC'));
test('CDC and WHO agree on US totals', () => near(at(ds('USA/who-ghe').total, 2017), 2813503, 0.03, 'WHO US'));
test('long-run model is within 12% of PRB: ~109bn deaths ever (117bn born - 8bn alive)', () => {
  const t = ds('longrun').total; let s = 0; for (let i = 1; i < t.y.length; i++) s += (t.v[i] + t.v[i - 1]) / 2 * (t.y[i] - t.y[i - 1]);
  near(s, 109e9, 0.12, 'deaths ever');
});
test("Johnston sum follows his own world chart (1980: 22.7M, 2000: 15.4M)", () => { near(val('johnston', 'abortion.induced', 1980), 22.7e6, 0.1, '1980'); near(val('johnston', 'abortion.induced', 2000), 15.4e6, 0.15, '2000'); });
test('COVID: reported ~7.1M, Economist excess well above', () => { near(sum('who-covid', 'infectious.covid'), 7.1e6, 0.02, 'reported'); assert.ok(sum('economist', 'infectious.covid') > 2.5 * sum('who-covid', 'infectious.covid')); });
test('Spanish flu totals 32M in Marani', () => near([1918, 1919, 1920].reduce((s, y) => s + val('marani', 'infectious.influenza', y), 0), 32e6, 0.02, 'flu'));
test('no dataset has future years', () => { for (const d of D.datasets) for (const c of Object.values(d.causes)) assert.ok(Math.max(...c.y) <= 2025, d.id); });
test('long-run total has no artificial cliff at 1900, 1950 or 2000', () => { const t = ds('longrun').total; for (const y of [1900, 1950, 2000]) assert.ok(Math.abs(at(t, y) / at(t, y - 1) - 1) < 0.08, `${y}: ${at(t, y - 1)} -> ${at(t, y)}`); });
// Countries, against figures published by the national statistics offices
const total = (id, y) => at(ds(id).total, y);
test('Hungary: 145,660 deaths in 1990 and 155,621 in 2021 (KSH)', () => { near(total('HUN/national', 1990), 145660, 0.002, '1990'); near(total('HUN/national', 2021), 155621, 0.002, '2021'); });
test('Hungary: suicides peaked near 4,900 a year in the early 1980s', () => near(val('HUN/national', 'suicide.suicide', 1983), 4900, 0.04, '1983'));
test('Japan: 1,493,162 deaths in 1918 and 1,381,093 in 2019 (MHLW)', () => { near(total('JPN/japan-vs', 1918), 1493162, 1e-4, '1918'); near(total('JPN/national', 2019), 1381093, 1e-4, '2019'); });
test('Japan: old and new series join without a jump, 1949 to 1950', () => { for (const c of ['infectious.tb', 'chronic.stroke', 'chronic.cancer', 'suicide.suicide']) near(val('JPN/national', c, 1950), val('JPN/japan-vs', c, 1949), 0.2, c); });
test('Germany before 1990 is East plus West: 952,371 deaths in 1980', () => near(total('DEU/national', 1980), 952371, 0.002, '1980'));
test('China: the Great Leap famine dwarfs every other year', () => { const f = ds('CHN/wpf').causes['hunger.famine']; assert.ok([1959, 1960, 1961].reduce((a, y) => a + (at(f, y) || 0), 0) > 15e6); });
test('national registers and WHO estimates agree on totals where registration is complete', () => { for (const c of ['HUN', 'JPN', 'USA', 'DEU', 'GBR', 'FRA', 'POL']) near(total(`${c}/national`, 2015), total(`${c}/who-ghe`, 2015), 0.05, c); });
test('no coding-revision cliffs: totals of big registers never move more than 25% in a year', () => { for (const c of ['HUN', 'JPN', 'USA', 'GBR', 'FRA', 'ITA', 'DEU', 'POL', 'CAN', 'AUS']) { const t = ds(`${c}/national`).total; for (let i = 1; i < t.y.length; i++) if (t.y[i] - t.y[i - 1] === 1) assert.ok(Math.abs(t.v[i] / t.v[i - 1] - 1) < 0.25, `${c} ${t.y[i]}`); } });
test('every place opens with a dataset it has', () => { for (const p of I.places) { const ids = D.datasets.filter(d => d.geo === p.id).map(d => d.id); assert.ok(p.defaults.length && p.defaults.every(d => ids.includes(d)), p.id); assert.ok(p.range[0] < p.range[1], p.id); } });
