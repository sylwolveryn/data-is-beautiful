// A clone without Git LFS holds small text pointers where the raw data should be.
import fs from 'node:fs'; import path from 'node:path';
const files = d => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
export const isPointer = f => { if (fs.statSync(f).size > 1024) return false; return fs.readFileSync(f, 'utf8').startsWith('version https://git-lfs.github.com/spec/'); };
export function needRawData(dir = 'data/raw') { const n = files(dir).filter(isPointer).length; if (n) { console.error(`${n} files in ${dir} are Git LFS pointers, not data. Run "git lfs pull", or delete ${dir} and run "npm run download".`); process.exit(1); } }
