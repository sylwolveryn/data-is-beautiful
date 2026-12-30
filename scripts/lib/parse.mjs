// Pure helpers: turning messy source text into numbers, years and cause ids.
const num = s => parseFloat(s.replace(/,/g, ''));

/** "20–60 million", "7,000,000", "c. 24,000", "Unknown, up to 34 million" -> {lo, hi, v} (v = geometric mean) or null */
export function parseToll(raw) {
  const t = raw.replace(/\([^)]*\)/g, ' ').replace(/[–—−]/g, '-').replace(/(\d)\s+(?=,)/g, '$1');
  const m = t.match(/(\d[\d,]*(?:\.\d+)?)\s*(million|thousand)?\s*\+?\s*(?:(?:-|to)\s*(\d[\d,]*(?:\.\d+)?)\s*(million|thousand)?)?/i);
  if (!m) return null;
  const unit = (n, u) => (/million/i.test(u || '') ? n * 1e6 : /thousand/i.test(u || '') && n < 1000 ? n * 1e3 : n);
  const a = num(m[1]), b = m[3] ? num(m[3]) : null;
  if (/%/.test(t.slice(m.index + m[0].length, m.index + m[0].length + 2))) return null;
  let lo = unit(a, m[2] || (b !== null ? m[4] : '')), hi = b !== null ? unit(b, m[4]) : lo;
  if (hi < lo) hi = lo;
  if (!(lo > 0)) return null;
  // "up to X" gives only a ceiling: use the midpoint between 0 and X.
  if (/up to\s*$/i.test(t.slice(0, m.index))) return { lo: 0, hi, v: hi / 2 };
  return { lo, hi, v: Math.sqrt(lo * hi) };
}

/** "336–323 BCE", "113 BCE – 774", "1981/1988/1991–present", "1690s" -> [start, end] (BC negative) or null */
export function parseYears(raw, now = 2026) {
  const t = raw.replace(/\([^)]*\)/g, ' ').replace(/[–—−]/g, '-').replace(/(\d),(\d{3})/g, '$1$2').replace(/present|ongoing/gi, String(now)).split(/ or /)[0];
  const m = t.match(/(\d{1,4})(s)?\s*(BCE?)?(?:[/,]\s*\d{1,4})*\s*(?:-\s*(\d{1,4})\s*(BCE?)?)?/i);
  if (!m) return null;
  let a = +m[1], b = m[4] ? +m[4] : m[2] ? a + 9 : a;
  if (m[4] && b < 100 && a >= 1000 && !m[5]) b = Math.floor(a / 100) * 100 + b;
  const bcB = !!m[5] || (!!m[3] && !m[4]), bcA = !!m[3] || bcB;
  if (bcA) a = -a; if (bcB) b = -b;
  return b < a ? [a, a] : [a, b];
}

const DISEASES = [
  [/covid|sars-cov-2/i, 'covid'], [/plague/i, 'plague'], [/small\s?pox|variola/i, 'smallpox'], [/cholera/i, 'cholera'], [/influenza|flu\b/i, 'influenza'],
  [/typhus|typhoid/i, 'typhus'], [/yellow fever/i, 'yellowfever'], [/measles/i, 'measles'], [/malaria/i, 'malaria'], [/hiv|aids/i, 'hiv'], [/tubercul/i, 'tb'],
  [/dysentery|diarrh/i, 'diarrhoea'], [/mening/i, 'meningitis'], [/hepatitis/i, 'hepatitis'],
];
/** Diseases marked "unknown/possibly" stay unnamed instead of being credited to a guess. */
export function disease(text) {
  if (/unknown|possibly/i.test(text)) return 'infectious.other';
  const hit = DISEASES.find(([re]) => re.test(text));
  return `infectious.${hit ? hit[1] : 'other'}`;
}

/** 1600s-1700s London clerk's wording -> cause id. */
export function londonCause(n) {
  const T = [
    [/^plague/i, 'infectious.plague'], [/small-?\s?pox|flox/i, 'infectious.smallpox'], [/measles/i, 'infectious.measles'],
    [/consumption|tissick|king'?s evil|scrofula/i, 'infectious.tb'], [/spotted|purples/i, 'infectious.typhus'],
    [/griping|bloody flux|flux|loosen|surfeit|vomiting|colic/i, 'infectious.diarrhoea'],
    [/pleuris|plurisie|lungs|cough|quins|croup|cold/i, 'infectious.pneumonia'], [/fever|ague|pox|worms|rising|calenture|scarlet/i, 'infectious.other'],
    [/abortive|still-?\s?born|miscarr/i, 'birth.stillborn'], [/child-?\s?bed|childbirth/i, 'birth.maternal'],
    [/chrisom|infant|overlaid|teeth|convulsion|rickets|headmo|water in the head/i, 'birth.infant_any'],
    [/scurvy/i, 'hunger.malnutrition'], [/impostume|sore|ulcer|mortification|thrush|anthony|gangre/i, 'infectious.other'], [/starv|famine|want/i, 'hunger.famine'], [/murder|shot|stab|executed/i, 'violence.homicide'], [/suicide|hang|cut (his|her)|self|felo/i, 'suicide.suicide'],
    [/drown/i, 'accidents.drowning'], [/burn|scald/i, 'accidents.fire'], [/kill|fall|bruis|fractur|accident|casualt|suffocat|smother|poison|found dead|excessive/i, 'accidents.unspecified'],
    [/cancer|canker|tumou?r|wen\b/i, 'chronic.cancer'], [/apoplex|palsy|palsie|sudden/i, 'chronic.stroke'], [/aged/i, 'chronic.oldage'], [/dropsie|dropsy|tympany|jaund|lunatick|rheumat|rupture|fistula|strangury|spleen|twisting|gout|stone|liver|stopping|asthma|lethargy|diabet/i, 'chronic.other'],
  ];
  return (T.find(([re]) => re.test(n)) || [0, 'other.unclassified'])[1];
}
