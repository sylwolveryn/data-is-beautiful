import test from 'node:test'; import assert from 'node:assert/strict';
import { encode, decode, parse, years, sortText, sortFrom } from '../web/link.js';
test('settings survive a round trip', () => { const s = { places: 'World,HUN', datasets: 'World:ihme,who~HUN:none', game: "Baldur's Gate 3 (50% & more?) #1 +ő", from: '-190000' }; assert.deepEqual(decode(encode(s)), s); });
test('links hold no character that chat apps cut at', () => assert.doesNotMatch(encode({ game: "It's (a) *test*! \"x\" <y>" }), /[\s'()*!"<>]/));
test('empty settings are left out', () => assert.equal(encode({ a: '', b: null, c: undefined, d: 0 }), 'd=0'));
test('addresses with and without settings', () => { assert.deepEqual(parse('#death/race'), ['death', 'race', null]); assert.deepEqual(parse('#game/roi?q=a%3Fb&from=2000'), ['game', 'roi', { q: 'a?b', from: '2000' }]); assert.deepEqual(parse(''), ['', undefined, null]); });
test('broken escapes do not throw', () => assert.deepEqual(decode('q=%E0%A4%A&x'), { q: '%E0%A4%A' }));
test('bad years fall back', () => { const f = [1, 2]; assert.deepEqual(years({ from: '1900', to: '2000' }, 1800, 2025, f), [1900, 2000]); for (const p of [{}, { from: '1900' }, { from: '2000', to: '1900' }, { from: 'x', to: '2000' }, { from: '1000', to: '2000' }]) assert.equal(years(p, 1800, 2025, f), f); });
test('sorting', () => { assert.equal(sortText(['x', -1]), 'x.desc'); assert.deepEqual(sortFrom('y.asc', ['x', 'y'], ['x', -1]), ['y', 1]); assert.deepEqual(sortFrom('evil.asc', ['x'], ['x', -1]), ['x', -1]); });
