// Switches between topics. Each topic's code and data load only when it is first opened.
import { encode, parse } from './link.js';
const $ = id => document.getElementById(id), TOPICS = { death: { file: './app.js', first: 'time' }, game: { file: './games.js', first: 'roi' } }, OLD = ['time', 'race', 'compare', 'sources'], loaded = {};
async function route() {
  let [topic, view, settings] = parse(location.hash); if (OLD.includes(topic)) [topic, view] = ['death', topic]; if (topic === 'content' && Object.keys(loaded).length) return; if (!TOPICS[topic]) topic = 'death';
  for (const t of Object.keys(TOPICS)) $(t).hidden = t !== topic;
  document.querySelectorAll('#topics a').forEach(a => { if (a.dataset.topic === topic) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  document.title = `${$(topic).querySelector('h1').textContent} | DiB (Data is Beautiful)`; $('tip').hidden = true;
  const root = $(topic); if (!loaded[topic]) root.setAttribute('aria-busy', 'true');
  try { const m = await (loaded[topic] ||= import(TOPICS[topic].file)); if (!root.hidden) { if (settings) await m.openLink(view, settings); else m.show(view); const on = root.querySelector('[role=tab][aria-selected=true]'), bar = on?.parentElement; if (bar) bar.scrollLeft = on.offsetLeft - bar.offsetLeft - 24; } }
  catch (e) { loaded[topic] = null; root.querySelector('.notice').textContent = `Could not load the data (${e.message}). Reload the page to try again.`; }
  root.removeAttribute('aria-busy');
}
const dark = matchMedia('(prefers-color-scheme: dark)'), isDark = () => (document.documentElement.dataset.theme || (dark.matches ? 'dark' : 'light')) === 'dark';
const label = () => { $('theme').textContent = isDark() ? 'Light mode' : 'Dark mode'; };
$('theme').onclick = () => { const t = isDark() ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch { /* private window */ } label(); dispatchEvent(new Event('themechange')); };
dark.addEventListener('change', () => { label(); dispatchEvent(new Event('themechange')); });
// Arrow keys move between tabs, as screen reader users expect.
document.querySelectorAll('[role=tablist]').forEach(l => { l.onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; const b = [...l.children], n = b[(b.indexOf(document.activeElement) + d + b.length) % b.length]; n.focus(); n.click(); }; });
// The copied link holds every setting of the open tab.
let gone; const say = t => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(gone); gone = setTimeout(() => { $('toast').hidden = true; }, 3500); };
$('copyLink').onclick = async () => {
  const topic = Object.keys(TOPICS).find(t => !$(t).hidden), m = await loaded[topic]; if (!m) return say('The page is still loading. Try again in a moment.');
  const [tab, settings] = m.state(), q = encode(settings), url = `${location.href.split('#')[0]}#${topic}/${tab}${q ? `?${q}` : ''}`;
  try { await navigator.clipboard.writeText(url); say('Link copied. It opens this tab with the same settings.'); } catch { prompt('Copy this link:', url); }
};
addEventListener('hashchange', route); label(); route();
