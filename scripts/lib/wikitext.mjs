// Turns Wikipedia wikitext into an infobox record plus the sentences that carry money, team-size or sales figures.
const unwrap = s => {
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/gi, '').replace(/<ref[\s\S]*?<\/ref>/gi, '').replace(/&nbsp;|&thinsp;|\u00a0/g, ' ').replace(/&ndash;/g, '–').replace(/&amp;/g, '&');
  for (let i = 0, p; i < 8 && p !== s; i++) { p = s; s = s.replace(/\{\{([^{}]*)\}\}/g, (_, t) => {
    const a = t.split('|').map(x => x.trim()), n = a[0].toLowerCase().replace(/_/g, ' '), pos = a.slice(1).filter(x => !/^\w[\w -]*=/.test(x));
    if (['nbsp', 'spaces', 'snd', 'spnd', '-', 'mdash', 'ndash'].includes(n)) return n === 'nbsp' || n === 'spaces' ? ' ' : ' – ';
    const cur = { us$: '$', usd: '$', usdollar: '$', $: '$', gbp: '£', '£': '£', eur: '€', euro: '€', '€': '€', jpy: '¥', '¥': '¥', yen: '¥', cny: 'CN¥', a$: 'A$', aud: 'A$', cad: 'C$', krw: '₩', '₩': '₩' }[n]; if (cur) return cur + (pos[0] || '');
    if (n === 'inflation' || n === 'inflation/year') return ''; if (['nowrap', 'nobr', 'lang', 'nihongo', 'nihongo foot', 'val', 'abbr', 'small', 'nihongo2', 'start date', 'convert', 'format price', 'formatprice', 'formatnum'].includes(n)) return n === 'start date' ? pos.join('-') : n === 'lang' ? pos[1] || '' : pos[0] || '';
    if (/^(unbulleted list|ubl|plainlist|flatlist|hlist|collapsible list|collapsible|video game release|vgrelease|vgr|vg release|date range and age in years, months, weeks and days|date range|start and end dates|vgrelease new|film date|release date|start date and age|uncollapsed infobox section begin|dts)$/.test(n)) return pos.join('; '); return '';
  }); }
  return s.replace(/\[\[(?:File|Image):[^\]]*\]\]/gi, '').replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').replace(/\[https?:\S+ ([^\]]*)\]/g, '$1').replace(/'{2,}/g, '').replace(/<br\s*\/?>|<\/li>/gi, '; ').replace(/<[^>]+>/g, '');
};
/** Text of the first {{Infobox video game}}, matched by braces. */
function infobox(t) { const i = t.search(/\{\{\s*Infobox (?:video )?game/i); if (i < 0) return ''; let d = 0; for (let j = i; j < t.length - 1; j++) { if (t[j] === '{' && t[j + 1] === '{') { d++; j++; } else if (t[j] === '}' && t[j + 1] === '}') { d--; j++; if (!d) return t.slice(i, j + 1); } } return ''; }
const FIELDS = ['title', 'developer', 'publisher', 'platforms', 'released', 'release', 'genre', 'series'];
const NUM = /\d|\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)\b/i;
const TOPIC = /[$£€¥₩]\s?\d|\b(?:million|billion)\b|\bteam\b|\bpeople\b|\bstaff\b|\bemployees\b|\bdevelopers\b|\b\w+-(?:person|man|people)\b|\bbudget/i;
/** Sentences that say one person made the game. */
export const SOLO = /\bsolo[- ](?:developer|developed|indie|project|dev)\b|\bone-(?:man|woman|person) (?:team|studio|project|developer|operation)|\bsingle-handedly (?:develop|creat|made|design|programm)\w*|\bsole (?:developer|creator)\b|\b(?:developed|created|made|designed)\b[^.]{0,60}\b(?:by a single (?:person|developer)|by himself|by herself|by themself)\b/i;
export function distil(title, raw) {
  const box = infobox(raw), f = {}; if (box) { const inner = box.slice(2, -2); let depth = 0, cur = '', parts = []; for (let i = 0; i < inner.length; i++) { const two = inner.slice(i, i + 2); if (two === '{{' || two === '[[') { depth++; cur += two; i++; } else if (two === '}}' || two === ']]') { depth--; cur += two; i++; } else if (inner[i] === '|' && !depth) { parts.push(cur); cur = ''; } else cur += inner[i]; } parts.push(cur); for (const p of parts.slice(1)) { const m = p.match(/^\s*(\w+)\s*=([\s\S]*)$/); if (m && FIELDS.includes(m[1].toLowerCase())) { const v = unwrap(m[2]).replace(/^\s*\*\s*/gm, '; ').replace(/\s+/g, ' ').replace(/^[; ]+|[; ]+$/g, '').slice(0, 400); if (v) f[m[1].toLowerCase()] = v; } } }
  const body = unwrap((box ? raw.replace(box, '') : raw).split(/\n==\s*(?:References|Notes|External links|Further reading)/i)[0].replace(/\{\|[\s\S]*?\n\|\}/g, '')).replace(/^=+.*=+$/gm, '').replace(/\s+/g, ' ');
  const s = body.split(/(?<=[.!?]["”']?)\s+(?=["“'(]?[A-Z0-9])/).filter(x => x.length < 700 && ((TOPIC.test(x) && NUM.test(x)) || SOLO.test(x)));
  return { t: title, ...f, s };
}
