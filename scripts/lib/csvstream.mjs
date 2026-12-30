import fs from 'node:fs';
/** Streams a large CSV, yielding only the wanted columns of each record as an array. */
export async function* csvRows(file, want) {
  let head = null, pick = null, row = [], cell = '', q = false, prevQuote = false, i;
  for await (const chunk of fs.createReadStream(file, { encoding: 'utf8', highWaterMark: 1 << 22 })) {
    let a = 0; const n = chunk.length, keep = () => !pick || pick.has(row.length);
    for (i = 0; i < n; i++) {
      const c = chunk.charCodeAt(i);
      if (q) { if (c === 34) { if (keep()) cell += chunk.slice(a, i); a = i + 1; q = false; prevQuote = true; } continue; }
      if (c === 34) { if (prevQuote) { if (keep()) cell += '"'; } else if (keep()) cell += chunk.slice(a, i); a = i + 1; q = true; prevQuote = false; continue; }
      prevQuote = false;
      if (c === 44 || c === 10) { if (keep()) cell += chunk.slice(a, i); row.push(keep() ? cell : ''); cell = ''; a = i + 1;
        if (c === 10) { if (!head) { head = row.map(h => h.trim()); const idx = want.map(w => { const k = head.indexOf(w); if (k < 0) throw new Error(`${file}: no column ${w}`); return k; }); pick = new Map(idx.map((k, j) => [k, j])); } else if (row.length >= head.length) { const out = new Array(want.length); for (const [k, j] of pick) out[j] = row[k]; yield out; } row = []; } }
    }
    if (keep()) cell += chunk.slice(a, n);
  }
}
