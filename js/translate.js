/*
 * Runtime page translation for Puduvai Raksha.
 * The home page uses the reviewed local dictionary in i18n.js. This module
 * translates the remaining page content and newly-rendered UI strings.
 * Translation is online-only; successful results are cached in localStorage.
 */
const translatedNodes = new WeakSet();
const translatedAttributes = new WeakMap();
const cachePrefix = 'raksha_translation_v1:';
let activeLanguage = 'en';
let observer = null;
let pending = false;

const SKIP_SELECTOR = 'script,style,noscript,svg,canvas,code,pre,.leaflet-container,[data-no-translate]';

function cacheKey(text, lang) { return `${cachePrefix}${lang}:${text}`; }
function readCache(text, lang) {
  try { return localStorage.getItem(cacheKey(text, lang)); } catch { return null; }
}
function writeCache(text, lang, value) {
  try { localStorage.setItem(cacheKey(text, lang), value); } catch { /* storage may be full or disabled */ }
}

async function translateText(text, lang) {
  const cached = readCache(text, lang);
  if (cached !== null) return cached;
  const url = new URL('https://translate.googleapis.com/translate_a/single');
  url.searchParams.set('client', 'gtx');
  url.searchParams.set('sl', 'en');
  url.searchParams.set('tl', lang);
  url.searchParams.set('dt', 't');
  url.searchParams.set('q', text);
  const response = await fetch(url.toString(), { mode: 'cors' });
  if (!response.ok) throw new Error(`Translation service returned ${response.status}`);
  const result = await response.json();
  const translated = Array.isArray(result?.[0]) ? result[0].map((part) => part?.[0] || '').join('') : '';
  if (!translated) throw new Error('Translation service returned an empty result');
  writeCache(text, lang, translated);
  return translated;
}

function collectTargets(root) {
  const targets = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const value = node.nodeValue || '';
      if (!value.trim() || translatedNodes.has(node) || !/[A-Za-z]/.test(value)) return NodeFilter.FILTER_REJECT;
      if (node.parentElement?.closest(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  while (walker.nextNode()) targets.push({ type: 'text', node: walker.currentNode, original: walker.currentNode.nodeValue });

  root.querySelectorAll('[placeholder],[aria-label],[title]').forEach((el) => {
    if (el.closest(SKIP_SELECTOR)) return;
    for (const attr of ['placeholder', 'aria-label', 'title']) {
      const original = el.getAttribute(attr);
      if (!original || !/[A-Za-z]/.test(original)) continue;
      let done = translatedAttributes.get(el);
      if (!done) { done = new Set(); translatedAttributes.set(el, done); }
      const stamp = `${activeLanguage}:${attr}:${original}`;
      if (done.has(stamp)) continue;
      targets.push({ type: 'attribute', node: el, attr, original, done, stamp });
    }
  });
  return targets;
}

async function processTargets(root, lang) {
  if (!root || lang === 'en') return;
  const targets = collectTargets(root);
  // Keep concurrency modest to avoid triggering public translation-service throttling.
  for (let i = 0; i < targets.length; i += 4) {
    const batch = targets.slice(i, i + 4);
    await Promise.all(batch.map(async (item) => {
      try {
        const translated = await translateText(item.original.trim(), lang);
        if (item.type === 'text') {
          const leading = item.original.match(/^\s*/)?.[0] || '';
          const trailing = item.original.match(/\s*$/)?.[0] || '';
          item.node.nodeValue = `${leading}${translated}${trailing}`;
          translatedNodes.add(item.node);
        } else {
          item.node.setAttribute(item.attr, translated);
          item.done.add(item.stamp);
        }
      } catch (error) {
        // Leave the original English string visible if the network/service fails.
        console.warn('Puduvai Raksha: a page string could not be translated.', error);
      }
    }));
  }
}

function schedule(root) {
  if (pending || activeLanguage === 'en') return;
  pending = true;
  // Wait until the view's synchronous render and event binding have completed.
  queueMicrotask(async () => {
    pending = false;
    await processTargets(root, activeLanguage);
  });
}

export async function translatePage(root, lang) {
  activeLanguage = lang || 'en';
  if (activeLanguage === 'en') return;
  await processTargets(root, activeLanguage);
  if (!observer && root) {
    observer = new MutationObserver(() => schedule(root));
    observer.observe(root, { childList: true, subtree: true });
  }
}
