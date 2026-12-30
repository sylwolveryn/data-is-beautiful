// Reads the WHO Mortality Database (raw national death records, coded in ICD-7 to ICD-10) and maps it to this site's causes.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';

const R = (a, b, p, w = 3) => Array.from({ length: b - a + 1 }, (_, i) => p + String(a + i).padStart(w, '0'));
/** Condensed lists: which codes go to which cause. "ext" = all external causes, "acc" = all accidents; "chronic.other" is whatever remains of the total. */
const LISTS = {
  '07A': { total: 'A000', 'infectious.tb': R(1, 5, 'A'), 'infectious.typhus': ['A012', 'A013', 'A036'], 'infectious.cholera': ['A014'], 'infectious.diarrhoea': ['A016', 'A104'], 'infectious.meningitis': ['A023', 'A071'], 'infectious.plague': ['A024'], 'infectious.smallpox': ['A031'], 'infectious.measles': ['A032'], 'infectious.yellowfever': ['A033'], 'infectious.hepatitis': ['A034'], 'infectious.malaria': ['A037'], 'infectious.pneumonia': R(88, 92, 'A'), 'infectious.other': [...R(6, 11, 'A'), 'A015', ...R(17, 22, 'A'), ...R(25, 30, 'A'), 'A035', ...R(38, 43, 'A'), 'A087'], 'chronic.cancer': R(44, 59, 'A'), 'chronic.diabetes': ['A063'], 'hunger.malnutrition': ['A064'], 'chronic.stroke': ['A070'], 'chronic.heart': R(79, 86, 'A'), 'chronic.lung': R(93, 97, 'A'), 'chronic.liver': ['A105'], 'chronic.kidney': ['A108', 'A109'], 'birth.maternal': R(115, 120, 'A'), 'birth.neonatal': R(130, 135, 'A'), 'chronic.oldage': ['A136'], 'other.unclassified': ['A137'], 'accidents.road': ['A138'], 'accidents.poison': ['A140'], 'accidents.falls': ['A141'], 'accidents.fire': ['A143', 'A144'], 'accidents.drowning': ['A146'], 'accidents.other': ['A139', 'A142', 'A145', 'A147'], 'suicide.suicide': ['A148'], 'violence.homicide': ['A149'], 'violence.war': ['A150'] },
  '07B': { total: 'B000', 'infectious.tb': ['B001', 'B002'], 'infectious.typhus': ['B004', 'B015'], 'infectious.cholera': ['B005'], 'infectious.diarrhoea': ['B006', 'B036'], 'infectious.meningitis': ['B010', 'B023'], 'infectious.plague': ['B011'], 'infectious.smallpox': ['B013'], 'infectious.measles': ['B014'], 'infectious.malaria': ['B016'], 'infectious.pneumonia': ['B030', 'B031'], 'infectious.other': ['B003', 'B007', 'B008', 'B009', 'B012', 'B017'], 'chronic.cancer': ['B018'], 'chronic.diabetes': ['B020'], 'chronic.stroke': ['B022'], 'chronic.heart': R(24, 29, 'B'), 'chronic.lung': ['B032'], 'chronic.liver': ['B037'], 'chronic.kidney': ['B038'], 'birth.maternal': ['B040'], 'birth.neonatal': R(42, 44, 'B'), 'other.unclassified': ['B045'], 'accidents.road': ['B047'], 'accidents.other': ['B048'], 'suicide.suicide': ['B049'], 'violence.homicide': ['B050'] },
  '08A': { total: 'A000', 'infectious.cholera': ['A001'], 'infectious.typhus': ['A002', 'A030'], 'infectious.diarrhoea': ['A003', 'A004', 'A005'], 'infectious.tb': R(6, 10, 'A'), 'infectious.plague': ['A011'], 'infectious.meningitis': ['A019', 'A072'], 'infectious.smallpox': ['A024'], 'infectious.measles': ['A025'], 'infectious.yellowfever': ['A026'], 'infectious.hepatitis': ['A028'], 'infectious.malaria': ['A031'], 'infectious.pneumonia': R(90, 92, 'A'), 'infectious.other': [...R(12, 18, 'A'), ...R(20, 23, 'A'), 'A027', 'A029', ...R(32, 44, 'A'), 'A089'], 'chronic.cancer': R(45, 60, 'A'), 'chronic.diabetes': ['A064'], 'hunger.malnutrition': ['A065'], 'chronic.heart': [...R(80, 84, 'A'), ...R(86, 88, 'A')], 'chronic.stroke': ['A085'], 'chronic.lung': R(93, 96, 'A'), 'chronic.liver': ['A102'], 'chronic.kidney': ['A105', 'A106'], 'birth.maternal': R(112, 118, 'A'), 'birth.neonatal': R(131, 135, 'A'), 'chronic.oldage': ['A136'], 'other.unclassified': ['A137', 'A149'], 'accidents.road': ['A138'], 'accidents.poison': ['A140'], 'accidents.falls': ['A141'], 'accidents.fire': ['A142'], 'accidents.drowning': ['A143'], 'accidents.other': ['A139', 'A144', 'A145', 'A146'], 'suicide.suicide': ['A147'], 'violence.homicide': ['A148'], 'violence.war': ['A150'] },
  '08B': { total: 'B000', 'infectious.cholera': ['B001'], 'infectious.typhus': ['B002', 'B015'], 'infectious.diarrhoea': ['B003', 'B004'], 'infectious.tb': ['B005', 'B006'], 'infectious.plague': ['B007'], 'infectious.meningitis': ['B011', 'B024'], 'infectious.smallpox': ['B013'], 'infectious.measles': ['B014'], 'infectious.malaria': ['B016'], 'infectious.pneumonia': ['B031', 'B032'], 'infectious.other': ['B008', 'B009', 'B010', 'B012', 'B017', 'B018'], 'chronic.cancer': ['B019'], 'chronic.diabetes': ['B021'], 'hunger.malnutrition': ['B022'], 'chronic.heart': R(25, 29, 'B'), 'chronic.stroke': ['B030'], 'chronic.lung': ['B033'], 'chronic.liver': ['B037'], 'chronic.kidney': ['B038'], 'birth.maternal': ['B040', 'B041'], 'birth.neonatal': ['B043', 'B044'], 'other.unclassified': ['B045', 'B050'], 'accidents.road': ['B047'], 'accidents.other': ['B048'], 'suicide.suicide': ['B049'] },
  '09C': { total: 'C001', 'infectious.typhus': ['C004'], 'infectious.diarrhoea': ['C005', 'C006'], 'infectious.tb': ['C007', 'C008'], 'infectious.meningitis': ['C010', 'C040'], 'infectious.measles': ['C013'], 'infectious.hepatitis': ['C016'], 'infectious.malaria': ['C019'], 'infectious.pneumonia': ['C053'], 'chronic.cancer': ['C022'], 'chronic.diabetes': ['C035'], 'chronic.stroke': ['C051'], 'chronic.liver': ['C060'], 'chronic.kidney': ['C062'], 'birth.maternal': ['C064'], 'birth.neonatal': ['C074'], 'other.unclassified': ['C081'], 'accidents.road': ['C090'], 'accidents.poison': ['C092'], 'accidents.falls': ['C093'], 'accidents.fire': ['C094'], 'accidents.drowning': ['C096'], 'suicide.suicide': ['C102'], 'violence.homicide': ['C103'] },
  '101': { total: '1000', 'infectious.cholera': ['1002'], 'infectious.diarrhoea': ['1003', '1004'], 'infectious.tb': ['1005', '1006'], 'infectious.plague': ['1007'], 'infectious.meningitis': ['1011', '1059'], 'infectious.yellowfever': ['1016'], 'infectious.measles': ['1018'], 'infectious.hepatitis': ['1019'], 'infectious.hiv': ['1020'], 'infectious.malaria': ['1021'], 'infectious.pneumonia': ['1073', '1074', '1075'], 'infectious.other': [...R(8, 10, '1'), ...R(12, 15, '1'), '1017', ...R(22, 25, '1')], 'chronic.cancer': R(27, 46, '1'), 'chronic.diabetes': ['1052'], 'hunger.malnutrition': ['1053'], 'chronic.dementia': ['1060'], 'chronic.heart': [...R(65, 68, '1'), '1070', '1071'], 'chronic.stroke': ['1069'], 'chronic.lung': ['1076', '1077'], 'chronic.liver': ['1080'], 'chronic.kidney': ['1085'], 'birth.maternal': R(88, 91, '1'), 'birth.neonatal': ['1092'], 'other.unclassified': ['1094'], 'accidents.road': ['1096'], 'accidents.falls': ['1097'], 'accidents.drowning': ['1098'], 'accidents.fire': ['1099'], 'accidents.poison': ['1100'], 'accidents.other': ['1103'], 'suicide.suicide': ['1101'], 'violence.homicide': ['1102'] },
};
const two = (a, b) => R(a, b, 'B', 2);
/** ICD-9 Basic Tabulation List (09A, 09B) and the ex-Soviet variant (09N). */
function icd9(g) {
  const s = a => a.reduce((t, k) => t + (g(k) || 0), 0), ch = (k, a) => g(k) ?? s(a), o = {}, soviet = g('S019') !== undefined || g('S08') !== undefined;
  const inf = ch('CH01', two(1, 7)), ext = ch('CH17', two(47, 56));
  Object.assign(o, { 'infectious.tb': s(['B02']), 'infectious.cholera': s(['B010']), 'infectious.typhus': s(['B011', 'B050', 'B051']), 'infectious.plague': s(['B030']), 'infectious.smallpox': s(['B041']), 'infectious.measles': s(['B042']), 'infectious.yellowfever': s(['B044']), 'infectious.hepatitis': s(['B046']), 'infectious.malaria': s(['B052']) });
  o['infectious.diarrhoea'] = soviet ? s(['S019']) : Math.max(0, s(['B01']) - s(['B010', 'B011']));
  const men = s(['B036']); o['infectious.meningitis'] = men;
  o['infectious.other'] = Math.max(0, inf - Object.values(o).reduce((a, b) => a + b, 0)) + s(['B31']);
  o['infectious.meningitis'] += s(['B220']); o['infectious.hiv'] = s(['B184', 'B185']); o['infectious.pneumonia'] = s(['B320', 'B321', 'B322', 'S310']);
  o['chronic.cancer'] = soviet ? s(['S08']) : s(two(8, 14)); o['chronic.diabetes'] = s(['B181']); o['hunger.malnutrition'] = s(['B19']); o['chronic.dementia'] = s(['B210']);
  o['chronic.stroke'] = s(['B29']); o['chronic.heart'] = Math.max(0, ch('CH07', two(25, 30)) - s(['B29'])); o['chronic.lung'] = Math.max(0, ch('CH08', ['B31', 'B32']) - s(['B31']) - o['infectious.pneumonia']);
  o['chronic.liver'] = s([soviet ? 'S347' : 'B347']); o['chronic.kidney'] = s(['B350']); o['birth.maternal'] = ch('CH11', two(38, 41)); o['birth.neonatal'] = ch('CH15', ['B45']); o['chronic.oldage'] = s(['B465']);
  o['suicide.suicide'] = s(['B54']); o['violence.homicide'] = s(['B55']); o['violence.war'] = s(['B561']);
  o['other.unclassified'] = Math.max(0, ch('CH16', ['B46']) - s(['B465'])) + Math.max(0, s(['B56']) - s(['B561']));
  Object.assign(o, { 'accidents.road': s(['B471', 'B472']), 'accidents.poison': s(['B48']), 'accidents.falls': s(['B50']), 'accidents.fire': s(['B51']), 'accidents.drowning': s(['B521']) });
  o['accidents.other'] = Math.max(0, ext - s(['B54', 'B55', 'B56']) - s(['B471', 'B472', 'B48', 'B50', 'B51', 'B521']));
  return [o, g('B00')];
}
/** ICD-10, first three characters. */
export function icd10(c) {
  const L = c[0], n = +c.slice(1, 3), is = (a, b = a) => n >= a && n <= b;
  switch (L) {
    case 'A': return is(0) ? 'infectious.cholera' : is(1) || is(75, 79) ? 'infectious.typhus' : is(2, 9) ? 'infectious.diarrhoea' : is(15, 19) ? 'infectious.tb' : is(20) ? 'infectious.plague' : is(39) ? 'infectious.meningitis' : is(95) ? 'infectious.yellowfever' : 'infectious.other';
    case 'B': return is(3) ? 'infectious.smallpox' : is(5) ? 'infectious.measles' : is(15, 19) ? 'infectious.hepatitis' : is(20, 24) ? 'infectious.hiv' : is(50, 54) ? 'infectious.malaria' : is(90) ? 'infectious.tb' : 'infectious.other';
    case 'C': return 'chronic.cancer';
    case 'E': return is(10, 14) ? 'chronic.diabetes' : is(40, 64) ? 'hunger.malnutrition' : 'chronic.other';
    case 'F': return is(1, 3) ? 'chronic.dementia' : 'chronic.other';
    case 'G': return is(0) || is(3) ? 'infectious.meningitis' : is(30, 31) ? 'chronic.dementia' : 'chronic.other';
    case 'I': return is(60, 69) ? 'chronic.stroke' : 'chronic.heart';
    case 'J': return is(0, 6) ? 'infectious.other' : is(9, 22) ? 'infectious.pneumonia' : 'chronic.lung';
    case 'K': return is(70) || is(73, 74) ? 'chronic.liver' : 'chronic.other';
    case 'N': return is(0, 19) ? 'chronic.kidney' : 'chronic.other';
    case 'O': return 'birth.maternal'; case 'P': return 'birth.neonatal';
    case 'R': return is(54) ? 'chronic.oldage' : 'other.unclassified';
    case 'U': return is(4) ? 'infectious.other' : is(7) || is(9, 10) ? 'infectious.covid' : is(1, 3) ? 'violence.terrorism' : 'other.unclassified';
    case 'V': return is(5) || is(15) || is(81) || is(90, 98) ? 'accidents.other' : 'accidents.road';
    case 'W': return is(0, 19) ? 'accidents.falls' : is(65, 74) ? 'accidents.drowning' : 'accidents.other';
    case 'X': return is(0, 19) ? 'accidents.fire' : is(33, 39) ? 'accidents.disaster' : is(40, 49) ? 'accidents.poison' : is(60, 84) ? 'suicide.suicide' : is(85, 99) ? 'violence.homicide' : 'accidents.other';
    case 'Y': return is(0, 9) ? 'violence.homicide' : is(10, 34) ? 'other.unclassified' : is(35) ? 'violence.police' : is(36) ? 'violence.war' : 'accidents.other';
    default: return 'chronic.other'; // D, H, L, M, Q
  }
}
function late(c) { return { Y870: 'suicide.suicide', Y871: 'violence.homicide', Y872: 'other.unclassified', Y890: 'violence.police', Y891: 'violence.war', Y899: 'other.unclassified' }[c]; }

function* lines(buf) { let a = 0; const n = buf.length; while (a < n) { let b = buf.indexOf(10, a); if (b < 0) b = n; yield buf.latin1Slice(a, b); a = b + 1; } }
const PREF = ['104', '103', '10M', '101', '09B', '09A', '09N', '09C', '08A', '08B', '07A', '07B'];

/** -> { "<country>|<area>": { year: { list, total, causes } } }. Area is '' for whole countries; China only has sample areas A41 (rural) and A51 (urban). */
export function national(dir) {
  const files = ['morticd07', 'morticd08', 'morticd09', ...[1, 2, 3, 4, 5, 6].map(i => `morticd10_part${i}`)].map(f => `${dir}/${f}.zip`);
  const key = createHash('sha1').update(fs.readFileSync(fileURLToPath(import.meta.url))).update(files.map(f => fs.statSync(f).size).join()).digest('hex'), cache = 'data/cache/national.json';
  if (fs.existsSync(cache)) { const c = JSON.parse(fs.readFileSync(cache, 'utf8')); if (c.key === key) return c.out; }
  const acc = new Map(); // country|area|year|list -> Map(code -> deaths)
  for (const f of files) {
    const buf = Buffer.from(Object.values(unzipSync(fs.readFileSync(f)))[0]); let head = true, di;
    for (const l of lines(buf)) {
      const r = l.replace(/["\r]/g, '').split(','); if (head) { head = false; di = r.indexOf('Deaths1'); if (di < 0) throw new Error(`${f}: no Deaths1`); continue; }
      if (r.length < di) continue; const [c, a1, sub, y, list, code] = r; if (a1 || (sub && !(c === '3068' && (sub === 'A41' || sub === 'A51')))) continue;
      const v = +r[di] || 0; if (!v) continue; const k = `${c}|${sub}|${y}|${list}`, ten = list === '104' || list === '103' || list === '10M'; let m = acc.get(k); if (!m) acc.set(k, m = new Map());
      const q = ten ? (code === 'AAA' ? 'AAA' : late(code) || icd10(code)) : code; m.set(q, (m.get(q) || 0) + v);
    }
  }
  const out = {};
  for (const [k, m] of acc) {
    const [c, sub, y, list] = k.split('|'), pref = PREF.indexOf(list); if (pref < 0) continue;
    const slot = (out[`${c}|${sub}`] ??= {}); if (slot[y] && PREF.indexOf(slot[y].list) <= pref) continue;
    let causes = {}, total;
    if (list.startsWith('09') && list !== '09C') [causes, total] = icd9(x => m.get(x));
    else if (LISTS[list]) {
      const { total: t, ...map } = LISTS[list]; total = m.get(t); for (const [id, codes] of Object.entries(map)) causes[id] = codes.reduce((s, x) => s + (m.get(x) || 0), 0);
      if (list === '09C') { const g = x => m.get(x) || 0; causes['chronic.heart'] = g('C041') - g('C051'); causes['chronic.lung'] = g('C052') - g('C053'); causes['infectious.other'] = Math.max(0, g('C002') - ['C004', 'C005', 'C006', 'C007', 'C008', 'C010', 'C013', 'C016', 'C019'].reduce((s, x) => s + g(x), 0)); causes['accidents.other'] = Math.max(0, g('C089') - ['C090', 'C092', 'C093', 'C094', 'C096', 'C102', 'C103'].reduce((s, x) => s + g(x), 0)); }
    } else { total = m.get('AAA'); for (const [id, v] of m) if (id !== 'AAA') causes[id] = v; }
    const sum = Object.values(causes).reduce((a, b) => a + b, 0); if (!total) { if (!LISTS[list] && list.startsWith('10')) total = sum; else continue; }
    const gap = total - sum; causes['chronic.other'] = (causes['chronic.other'] || 0) + Math.max(0, gap);
    slot[y] = { list, total, causes, gap: gap / total };
  }
  fs.mkdirSync('data/cache', { recursive: true }); fs.writeFileSync(cache, JSON.stringify({ key, out })); return out;
}
