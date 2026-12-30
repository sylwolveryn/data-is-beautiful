import fs from 'node:fs';
export const loadSources = () => fs.readdirSync('sources').filter(f => f.endsWith('.json') && !['game-corrections.json', 'small-games.json'].includes(f) && !f.startsWith('_')).flatMap(f => {
  const j = JSON.parse(fs.readFileSync(`sources/${f}`, 'utf8'));
  return j.sources.map(s => ({ ...s, category: j.category }));
});
