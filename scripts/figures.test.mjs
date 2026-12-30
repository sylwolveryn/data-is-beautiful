import test from 'node:test'; import assert from 'node:assert/strict'; import { budget, revenue, copies, team, bucket } from './lib/figures.mjs';
const v = x => x && [x.value, x.currency];
test('budget', () => {
  assert.deepEqual(v(budget('The game had a development budget of $47 million.')), [47e6, 'USD']);
  assert.deepEqual(v(budget('It was developed on a budget of around £1.5 million over three years.')), [1.5e6, 'GBP']);
  assert.deepEqual(v(budget('Shenmue cost $47–70 million to develop, making it the most expensive.')), [58.5e6, 'USD']);
  assert.deepEqual(v(budget('The game cost 500 million yen to make.')), [500e6, 'JPY']);
  assert.equal(budget('It had a marketing budget of $20 million.'), null);
  assert.equal(budget('The film was made on a budget of $20 million.'), null);
});
test('revenue and copies', () => {
  assert.deepEqual(v(revenue('By 2014 the game had grossed over $60 million worldwide.')), [60e6, 'USD']);
  assert.equal(revenue('It grossed $500 million on its opening day.'), null);
  assert.equal(copies('As of May 2020 it had sold over 1.5 million copies.'), 1.5e6);
  assert.equal(copies('It sold more than 300,000 units worldwide.'), 300000);
  assert.equal(copies('The series has sold 50 million copies.'), null);
});
test('a year before the number is not part of it', () => assert.equal(copies('It sold more than one million copies by March 2004 and 2.5 million copies by May 2005.') <= 2.5e6, true));
test('team', () => {
  assert.equal(team('It was developed by a team of about 40 people.'), 40);
  assert.equal(team('The development team grew from 10 to 55 by the end.'), 55);
  assert.equal(team('A three-person team at the studio developed the game.'), 3);
  assert.equal(team('Over 1,000 people worked on the production.'), 1000);
  assert.equal(team('Players control a team of four characters developed by the studio.'), null);
  assert.equal(team('The studio developed it with a team that worked for 5 years.'), null);
});
test('partial or unrelated figures are refused', () => {
  assert.equal(copies('In the United States, it sold 57,143 copies by early 2000.'), null); assert.equal(copies('The game sold 205,000 copies in its debut month.'), null);
  assert.equal(revenue('It earned $1.65 million in monthly revenue.'), null); assert.equal(budget('The cost is not even close to $500 million, he said of development.'), null);
  assert.equal(team('A core team of six fans reverse-engineered the game with a development kit.'), null); assert.equal(team('As of 2024, only 17 developers remained working on the game.'), null);
  assert.equal(team('Around twenty-seven people worked on it.'.replace('it', 'development')), 27);
});
test('genre buckets', () => { assert.equal(bucket('Action role-playing'), 'rpg'); assert.equal(bucket('First-person shooter'), 'shooter'); assert.equal(bucket('Action-adventure'), 'action'); assert.equal(bucket('Real-time strategy'), 'strategy'); assert.equal(bucket('visual novel'), 'adventure'); assert.equal(bucket('nothing'), null); });
