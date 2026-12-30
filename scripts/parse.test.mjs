import test from 'node:test';
import assert from 'node:assert/strict';
import { parseToll, parseYears, disease, londonCause } from './lib/parse.mjs';
const toll = (s, lo, hi) => { const r = parseToll(s); assert.ok(r, s); assert.equal(Math.round(r.lo), lo, s); assert.equal(Math.round(r.hi), hi, s); };
test('death tolls', () => {
  toll('20–60 million', 20e6, 60e6); toll('0.65–1.5 million (Bai Qi alone, 2 million)', 650e3, 1.5e6);
  toll('700,000 − 3,000,000', 700e3, 3e6); toll('42,300 in Kyoto', 42300, 42300); toll('60,000+', 60e3, 60e3);
  toll('180,000 thousand Armenians, or roughly one-fifth', 180e3, 180e3);
  toll('1,000,000 estimated deaths 1,500,000 to 2,000,000 that emigrated', 1e6, 1e6);
  toll('1.4-9.4 million; 21,000–143,000 each year', 1.4e6, 9.4e6); toll('0.3-3 million', 3e5, 3e6);
  toll('Unknown, up to 34 million', 0, 34e6);
  for (const s of ['?', '', 'Unknown, around 1% of those infected']) assert.equal(parseToll(s), null, s);
});
test('years', () => {
  const y = (s, a, b) => assert.deepEqual(parseYears(s), [a, b], s);
  y('1939–1945', 1939, 1945); y('475 BCE–221 BCE', -475, -221); y('336–323 BCE', -336, -323); y('113 BCE – 774', -113, 774);
  y('1981/1988/1991–present', 1981, 2026); y('c. 2,700 BC', -2700, -2700); y('1690s', 1690, 1699); y('165–180 (possibly up to 190)', 165, 180);
  y('1315–1317 or 1322', 1315, 1317); y('1971', 1971, 1971); y('412 BC', -412, -412); y('66–135', 66, 135);
});
test('causes', () => {
  assert.equal(disease('Bubonic plague'), 'infectious.plague'); assert.equal(disease('Unknown, possibly smallpox'), 'infectious.other');
  assert.equal(disease('Influenza A/H1N1'), 'infectious.influenza'); assert.equal(disease('Dengue fever'), 'infectious.other');
  assert.equal(londonCause('flox and small-pox'), 'infectious.smallpox'); assert.equal(londonCause('aged & bed-ridden'), 'chronic.oldage');
  assert.equal(londonCause('abortive & still-born'), 'birth.stillborn'); assert.equal(londonCause('spotted-fever'), 'infectious.typhus');
});
