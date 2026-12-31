// Links that reopen a view with the same settings: #death/race?places=World,HUN&from=1900&to=2023
// Commas, colons and ~ separate list items, so they stay readable; characters that chat apps cut a link at are escaped.
const enc = v => encodeURIComponent(v).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`).replace(/%2C/g, ',').replace(/%3A/g, ':');
const dec = v => { try { return decodeURIComponent(v); } catch { return v; } };

/** Settings that are null, undefined or empty are left out. */
export const encode = settings => Object.entries(settings).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${enc(v)}`).join('&');
export const decode = query => Object.fromEntries(query.split('&').filter(q => q.includes('=')).map(q => { const i = q.indexOf('='); return [dec(q.slice(0, i)), dec(q.slice(i + 1))]; }));
/** "death/race?from=1900" → ["death", "race", { from: "1900" }]; the settings are null when the address has none. */
export function parse(hash) { const h = hash.replace(/^#/, ''), i = h.indexOf('?'), [topic, view] = (i < 0 ? h : h.slice(0, i)).split('/'); return [topic, view, i < 0 ? null : decode(h.slice(i + 1))]; }

/** Sets a dropdown to a value from a link, or to its default when the value is missing or unknown. Returns what was set. */
export function choose(select, value) { const o = [...select.options]; select.value = (o.find(q => q.value === value) || o.find(q => q.defaultSelected) || o[0]).value; return select.value; }
/** Reads a pair of years from a link; falls back when either is missing, out of bounds or the wrong way round. */
export function years(p, min, max, fallback) { const a = Number(p.from || NaN), b = Number(p.to || NaN); return Number.isInteger(a) && Number.isInteger(b) && a >= min && b <= max && a < b ? [a, b] : fallback; }
/** Sorting as "column.desc". */
export const sortText = ([k, d]) => `${k}.${d < 0 ? 'desc' : 'asc'}`;
export function sortFrom(text, columns, fallback) { const [k, d] = String(text || '').split('.'); return columns.includes(k) && (d === 'asc' || d === 'desc') ? [k, d === 'desc' ? -1 : 1] : [...fallback]; }
