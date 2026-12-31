/* Puduvai Raksha — Static GitHub Pages App Shell */
import { escapeHtml } from './api.js';
import { getLang, hasChosenLang, LANGUAGES, setLang, t } from './i18n.js';
import { translatePage } from './translate.js';
import { refreshTimesAgo, updateTimeHtml } from './update-time.js';
import { renderHome } from './views/home.js';
import { renderMaps } from './views/maps.js';
import { renderShuttles } from './views/shuttles.js';
import { renderDosDonts } from './views/dosdonts.js';
import { renderFacilities } from './views/facilities.js';
import { renderSafety } from './views/safety.js';
import { renderNewYear } from './views/newyear.js';
import { renderAdmin } from './views/admin.js';
import { applyParking, formatIstTimestamp, isItemPublicVisible, loadMergedData, loadParking, onLiveBroadcast } from './store.js';

// Resolve routes relative to the deployment root. This supports both the
// GitHub Pages project URL (/Puduvai_Raksha/) and a custom domain (/).
const APP_BASE_PATH = new URL(document.querySelector('base')?.href || '/', location.href).pathname.replace(/\/?$/, '/');
function appRoutePath() {
  const pathname = window.location.pathname;
  if (APP_BASE_PATH !== '/' && pathname.startsWith(APP_BASE_PATH)) {
    return '/' + pathname.slice(APP_BASE_PATH.length);
  }
  return pathname || '/';
}
function appPath(path) {
  const clean = String(path || '/').replace(/^\/+/, '');
  return APP_BASE_PATH + clean;
}

const mainEl = document.getElementById('mainContent');
const langSelect = document.getElementById('languageSelect');
const netPill = document.getElementById('networkPill');
const netText = document.getElementById('networkText');
const modal = document.getElementById('appModal');
const toastStack = document.getElementById('toastStack');

const TRAV_KEY = 'pc_traveller_profile';
const WELCOME_DONE_KEY = 'pr_welcome_done';

let appData = {
  emergency_contacts: [
    { code: '112', name: 'National Emergency', category: 'all', desc: 'Police, Fire, Medical' },
    { code: '108', name: 'Ambulance', category: 'medical', desc: 'Medical emergency' },
    { code: '1093', name: 'Coastal Police', category: 'sea', desc: 'Sea rescue' },
    { code: '9489205029', display: '94892 05029', name: 'Parking & Traffic Help', category: 'traffic', desc: 'New Year lots & shuttles' },
    { code: '1098', name: 'Childline India', category: 'child', desc: 'Child safety' },
    { code: '181', name: 'Women Helpline', category: 'women', desc: 'Women support' },
    { code: '1930', name: 'Cyber Crime', category: 'fraud', desc: 'Online fraud' },
  ],
  places: [], itineraries: [], facilities: [], parking: [], new_year_info: [], announcements: [],
  shuttle_routes: [], two_wheeler_streets: [], green_corridors: [],
  vehicle_passes: [], pass_entry_points: [], road_blockings: [], traffic_diversions: [],
  church_arrangements: [], pending_confirmations: [], flag_risks: [],
  dos_list: [], donts_list: [], step_by_step: [], packing_checklist: {}, what_if_guide: [],
  traveller_profiles: [],
};
let installPrompt = null;

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}
function isIOS() {
  const nav = window.navigator;
  // An iPad introduces itself as a Mac, but a Mac has no touch screen.
  return (/iphone|ipad|ipod/i.test(nav.userAgent) && !window.MSStream) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
}

async function openIosInstallGuide() {
  try {
    const guide = await import('./ios-install.js');
    guide.openIosInstallGuide({ lang: getLang(), kicker: t('install_app', getLang()), openModal });
  } catch {
    toast('Could not open the install steps. Check your connection and try again.', 'warn');
  }
}

function openBrowserInstallGuide() {
  openModal('INSTALL APP', 'Install Puduvai Raksha on your device', `
    <p style="font-size:14px;color:var(--ink-soft);margin-top:0">This browser has not offered an automatic install prompt yet. To install the app directly:</p>
    <ol style="padding-left:20px;font-size:14px;color:var(--navy);display:grid;gap:9px;margin:10px 0 14px">
      <li>In <strong>Chrome</strong> or <strong>Edge</strong>, click the install icon in the address bar, or open the browser menu (<strong>⋮</strong> / <strong>⋯</strong>).</li>
      <li>Choose <strong>Install app</strong> / <strong>Install Puduvai Raksha</strong> (or <strong>Add to Home screen</strong> on mobile).</li>
      <li>Confirm by clicking <strong>Install</strong>.</li>
    </ol>
    <div class="notice notice-info" style="margin:0">Once installed, Puduvai Raksha opens full-screen and stays available offline.</div>
  `);
}

function toast(msg, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  toastStack.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function openModal(kicker, title, html) {
  document.getElementById('modalKicker').textContent = kicker;
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = html;
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
}

function closeModal() {
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
}

function getTravellerId() {
  return localStorage.getItem(TRAV_KEY) || '';
}
function setTravellerId(id) {
  if (id) localStorage.setItem(TRAV_KEY, id);
  else localStorage.removeItem(TRAV_KEY);
}

function openTravellerTip(profile) {
  openModal(`${profile.icon} QUICK SAFETY TIP`, profile.label, `
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px">
      <img src="assets/icons/ami-avatar.png" alt="Ami" style="width:52px;height:52px;border-radius:50%;border:2.5px solid var(--gold);background:var(--navy);flex-shrink:0">
      <p style="margin:0;color:var(--ink);font-size:14px;line-height:1.5">${escapeHtml(profile.tip)}</p>
    </div>
    <div class="btn-row" style="margin-top:12px">
      <a class="btn btn-primary" href="${escapeHtml(profile.quick_href)}" data-modal-link>${escapeHtml(profile.quick_label)} →</a>
      <button type="button" class="btn btn-outline" id="tipContinueBtn">Go to Home Grid</button>
    </div>
  `);
  modal.querySelectorAll('[data-modal-link]').forEach((a) => a.addEventListener('click', closeModal));
  modal.querySelector('#tipContinueBtn').addEventListener('click', closeModal);
}

function openTravellerPicker() {
  const lang = getLang();
  const profiles = appData.traveller_profiles || [];
  const cur = getTravellerId();
  openModal(t('change_traveller', lang), t('pick_trav_title', lang), `
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:8px">
      <img src="assets/icons/ami-avatar.png" alt="Ami" style="width:54px;height:54px;border-radius:50%;border:2.5px solid var(--gold);background:var(--navy);flex-shrink:0">
      <p style="margin:0;color:var(--ink-soft);font-size:13.5px">${escapeHtml(t('pick_trav_sub', lang))}</p>
    </div>
    <div class="pick-grid">
      ${profiles.map((p) => `
        <button type="button" class="pick-btn ${cur === p.id ? 'selected' : ''}" data-pick-trav="${escapeHtml(p.id)}">
          <span class="p-ico">${escapeHtml(p.icon)}</span>
          <span>${escapeHtml(p.label)}</span>
        </button>
      `).join('')}
    </div>
    <div class="btn-row" style="margin-top:14px;justify-content:space-between">
      <button type="button" class="btn btn-outline btn-sm" id="clearTravBtn">${escapeHtml(t('skip', lang))}</button>
      <a class="btn btn-danger btn-sm" href="tel:112" data-modal-link>☎ 112 Emergency</a>
    </div>
  `);
  modal.querySelectorAll('[data-pick-trav]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = btn.dataset.pickTrav;
      setTravellerId(id);
      route();
      const picked = profiles.find((p) => p.id === id);
      if (picked && picked.id !== 'general') {
        openTravellerTip(picked);
      } else {
        closeModal();
        toast('Showing everything for everyone!', 'ok');
      }
    })
  );
  modal.querySelector('#clearTravBtn').addEventListener('click', () => {
    setTravellerId('general');
    closeModal();
    route();
  });
  modal.querySelectorAll('[data-modal-link]').forEach((a) => a.addEventListener('click', closeModal));
}

function openLanguagePopup() {
  const cur = getLang();
  openModal(t('language', cur), t('pick_lang_title', cur), langButtons(cur));
  bindLangButtons(modal, closeModal);
}

function langButtons(cur) {
  return `<div class="pick-grid">${LANGUAGES.map((l) => `
    <button type="button" class="pick-btn ${cur === l.code ? 'selected' : ''}" lang="${l.code}" data-pick-lang="${l.code}" aria-pressed="${cur === l.code}">${escapeHtml(l.native)}</button>`).join('')}</div>`;
}

function bindLangButtons(root, done) {
  root.querySelectorAll('[data-pick-lang]').forEach((btn) =>
    btn.addEventListener('click', () => {
      setLang(btn.dataset.pickLang, true);
      langSelect.value = btn.dataset.pickLang;
      updateStaticI18n();
      route();
      done();
    })
  );
}

/* First visit: Step 1 Language Selection -> Step 2 Who's Travelling? */
function openWelcome(step = 1) {
  const el = document.getElementById('welcome');
  const lang = getLang();
  const profiles = appData.traveller_profiles || [];
  const curTrav = getTravellerId();

  if (step === 1) {
    el.innerHTML = `
      <div class="wel-logos">
        <span><img src="assets/logos/police.png" alt="Puducherry Police emblem"></span>
        <b>Puduvai Raksha</b>
        <span><img src="assets/logos/rru.png" alt="Rashtriya Raksha University logo"></span>
      </div>
      <div class="wel-main">
        <h1 id="welTitle">${escapeHtml(t('ami_hello', lang))}</h1>
        <img class="wel-ami" src="assets/icons/ami-sm.png" alt="Ami, a lion in police uniform, giving a thumbs up" width="420" height="630">
      </div>
      <div class="wel-panel">
        <p>${escapeHtml(t('pick_lang_title', lang))}</p>
        ${langButtons(lang)}
        <div class="btn-row" style="justify-content:center;margin-top:10px">
          <button type="button" class="btn btn-gold btn-lg" id="welNext">${escapeHtml(t('start', lang))} →</button>
          <button type="button" class="btn btn-outline" id="welSkipAll">${escapeHtml(t('skip', lang))}</button>
        </div>
      </div>`;
    el.hidden = false;
    document.body.classList.add('no-scroll');
    bindLangButtons(el, () => openWelcome(1));
    el.querySelector('#welNext').addEventListener('click', () => {
      setLang(getLang(), true);
      openWelcome(2);
    });
    el.querySelector('#welSkipAll').addEventListener('click', () => {
      setLang(getLang(), true);
      localStorage.setItem(WELCOME_DONE_KEY, '1');
      el.hidden = true;
      document.body.classList.remove('no-scroll');
      mainEl.focus({ preventScroll: true });
    });
    el.querySelector('#welNext').focus({ preventScroll: true });
    return;
  }

  // Step 2: Who's travelling?
  el.innerHTML = `
    <div class="wel-logos">
      <span><img src="assets/logos/police.png" alt="Puducherry Police emblem"></span>
      <b>Puduvai Raksha</b>
      <span><img src="assets/logos/rru.png" alt="Rashtriya Raksha University logo"></span>
    </div>
    <div class="wel-main">
      <h1 id="welTitle">${escapeHtml(t('pick_trav_title', lang))}</h1>
      <p style="color:#D9E8F5;font-size:14px;margin:4px 0 0">${escapeHtml(t('pick_trav_sub', lang))}</p>
    </div>
    <div class="wel-panel">
      <div class="pick-grid">
        ${profiles.map((p) => `
          <button type="button" class="pick-btn ${curTrav === p.id ? 'selected' : ''}" data-wel-trav="${escapeHtml(p.id)}">
            <span class="p-ico">${escapeHtml(p.icon)}</span>
            <span>${escapeHtml(p.label)}</span>
          </button>
        `).join('')}
      </div>
      <div class="btn-row" style="justify-content:center;margin-top:12px">
        <button type="button" class="btn btn-gold btn-lg" id="welFinish">${escapeHtml(t('start', lang))}</button>
        <button type="button" class="btn btn-outline" id="welSkipTrav">${escapeHtml(t('skip', lang))}</button>
      </div>
    </div>`;
  el.hidden = false;
  document.body.classList.add('no-scroll');
  el.querySelectorAll('[data-wel-trav]').forEach((btn) =>
    btn.addEventListener('click', () => {
      setTravellerId(btn.dataset.welTrav);
      el.querySelectorAll('[data-wel-trav]').forEach((b) => b.classList.toggle('selected', b === btn));
    })
  );
  const doneWelcome = () => {
    localStorage.setItem(WELCOME_DONE_KEY, '1');
    el.hidden = true;
    document.body.classList.remove('no-scroll');
    route();
    mainEl.focus({ preventScroll: true });
  };
  el.querySelector('#welFinish').addEventListener('click', doneWelcome);
  el.querySelector('#welSkipTrav').addEventListener('click', () => {
    if (!getTravellerId()) setTravellerId('general');
    doneWelcome();
  });
}

function openAmi() {
  const lang = getLang();
  openModal('Ami', t('ami_greeting', lang), `
    <div style="display:flex;gap:14px;align-items:center;margin-bottom:10px">
      <img src="assets/icons/ami-sm.png" alt="Ami" style="height:190px;width:auto">
      <p style="color:var(--ink-soft);font-size:13.5px;margin:0">${escapeHtml(t('ami_sub', lang))}</p>
    </div>
    <div class="btn-row" style="margin:12px 0">
      <a class="btn btn-danger btn-sm" href="tel:112" data-modal-link>☎ Call 112</a>
      <a class="btn btn-navy btn-sm" href="#/maps" data-modal-link>${(appData.parking || []).filter(isItemPublicVisible).length || 'All'} parking lots</a>
      <a class="btn btn-primary btn-sm" href="#/shuttles" data-modal-link>Shuttles</a>
      <a class="btn btn-crimson btn-sm" href="#/dos-donts" data-modal-link>Do's &amp; Don'ts</a>
      <a class="btn btn-secondary btn-sm" href="#/facilities" data-modal-link>Facilities</a>
      <a class="btn btn-outline btn-sm" href="#/newyear" data-modal-link>Traffic plan</a>
    </div>
    <div class="btn-row" style="margin-bottom:8px">
      <button type="button" class="btn btn-secondary btn-sm" id="amiLangBtn">Change language</button>
      <button type="button" class="btn btn-secondary btn-sm" id="amiTravBtn">${escapeHtml(t('change_traveller', lang))}</button>
    </div>
    <div class="notice notice-info" style="font-size:12px;margin-bottom:0">${escapeHtml(t('ami_note', lang))}</div>
  `);
  modal.querySelectorAll('[data-modal-link]').forEach((a) => a.addEventListener('click', closeModal));
  modal.querySelector('#amiLangBtn').addEventListener('click', () => openLanguagePopup(false));
  modal.querySelector('#amiTravBtn').addEventListener('click', () => openTravellerPicker());
}

async function refreshData() {
  // Updated in place: the open page keeps using this same object.
  Object.assign(appData, await loadMergedData(appData));
  lastParkingCheck = Date.now();
  updateSyncBanner();
}

/* Live parking: re-read while a parking page is open and visible, and when the visitor comes back to it. */
const PARKING_REFRESH_MS = 30 * 1000;
const PARKING_PAGES = ['/maps', '/facilities'];
// The home page asks less often: it only needs this for missing person alerts.
const HOME_REFRESH_MS = 2 * 60 * 1000;
let lastParkingCheck = 0;
let onParkingChange = null;
let currentVisit = 0;

async function refreshParking() {
  lastParkingCheck = Date.now();
  const changed = applyParking(appData, await loadParking());
  updateSyncBanner();
  if (changed && onParkingChange) onParkingChange();
}
function refreshParkingIfDue(minAgeMs) {
  const path = appRoutePath().replace(/(.)\/$/, '$1');
  const home = path === '/';
  if (document.visibilityState !== 'visible' || !(home || PARKING_PAGES.includes(path))) return;
  if (Date.now() - lastParkingCheck >= (home ? Math.max(minAgeMs, HOME_REFRESH_MS - 1000) : minAgeMs)) refreshParking();
}

function updateSyncBanner() {
  const bar = document.getElementById('liveSyncBar');
  if (!bar) return;
  const info = appData._parking;
  if (!info) return;
  const live = info.source === 'live';
  bar.classList.toggle('stale', !live);
  const offline = navigator.onLine ? '' : 'Offline. ';
  if (live) {
    bar.innerHTML = `<i class="live-dot"></i><strong>Parking last updated:</strong> ${updateTimeHtml(info.updated_at)}`;
  } else if (info.source === 'backup') {
    bar.innerHTML = `<strong>${offline}Parking is not live:</strong> Spaces last updated by the parking team on ${escapeHtml(formatIstTimestamp(info.updated_at))}.`;
  } else if (info.source === 'last_known') {
    bar.innerHTML = `<strong>${offline}Parking is not live:</strong> Showing the last known spaces from ${escapeHtml(formatIstTimestamp(info.fetched_at))}. They may have changed.`;
  } else {
    bar.innerHTML = `<strong>${offline}Parking spaces not confirmed:</strong> Lot locations are shown, but live space counts are not available right now.`;
  }
}


setInterval(refreshTimesAgo, 30 * 1000);

function updateNetworkUI() {
  const online = navigator.onLine;
  netPill.classList.toggle('offline', !online);
  netText.textContent = online ? t('online', getLang()) : t('offline', getLang());
  updateSyncBanner();
}

function updateStaticI18n() {
  const lang = getLang();
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n, lang);
  });
  updateNetworkUI();
}

/* Desktop menu and page headings reuse existing dictionary keys; English wording stays as it was. */
const HEADING_KEYS = { '/maps': 't_parking', '/shuttles': 't_shuttles', '/dos-donts': 't_dosdonts', '/facilities': 't_facilities', '/newyear': 't_newyear', '/safety': 't_emergency' };
function setText(el, key) {
  if (!el) return;
  el.dataset.en ??= el.textContent;
  const text = getLang() === 'en' ? el.dataset.en : t(key, getLang());
  if (el.textContent !== text) el.textContent = text;
}
function polishDom() {
  document.querySelectorAll('[data-i18n-alt]').forEach((el) => setText(el, el.dataset.i18nAlt));
  const key = HEADING_KEYS[appRoutePath().replace(/\/$/, '')];
  if (key) {
    const h1 = mainEl.querySelector('.page-header h1');
    if (h1) {
      h1.setAttribute('data-no-translate', '');
      setText(h1, key);
    }
  }
  document.querySelectorAll('a[href^="#/"]').forEach((a) => a.setAttribute('href', a.getAttribute('href').slice(1)));
}
new MutationObserver(polishDom).observe(document.body, { childList: true, subtree: true });

function navigate(url) {
  const target = String(url || '/').replace(/^#/, '');
  window.history.pushState(null, '', appPath(target));
  route();
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || a.target) return;
  const href = a.getAttribute('href');
  if (href === '#mainContent') { e.preventDefault(); mainEl.focus(); return; }
  if (!href.startsWith('/') && !href.startsWith('#/')) return;
  e.preventDefault();
  navigate(href.replace(/^#/, ''));
});

/* Old bookmarks such as /#/newyear move to /newyear */
function upgradeOldUrl() {
  const { hash, pathname, search } = window.location;
  if (hash.startsWith('#/')) window.history.replaceState(null, '', appPath(hash.slice(2)) + search);
  else if (pathname === appPath('index.html')) window.history.replaceState(null, '', `${APP_BASE_PATH}${search}${hash}`);
}

function markActiveNav(name) {
  document.body.classList.toggle('on-home', name === 'home');
  document.querySelectorAll('[data-nav]').forEach((a) => {
    a.classList.toggle('active', a.dataset.nav === name);
  });
}

async function route() {
  const path = appRoutePath().replace(/(.)\/$/, '$1');
  const params = new URLSearchParams(window.location.search);

  // A page that finishes loading after the visitor has moved on must not receive updates.
  const visit = ++currentVisit;
  onParkingChange = null;

  const ctx = {
    data: appData,
    lang: getLang(),
    canInstall: !isStandalone(),
    installLabel: t('install_app', getLang()),
    triggerInstall: async () => {
      if (installPrompt) {
        installPrompt.prompt();
        await installPrompt.userChoice;
        installPrompt = null;
        route();
      } else if (isIOS()) {
        openIosInstallGuide();
      }  else {
        openBrowserInstallGuide();
      }
    }, 
    openAmi,
    openLanguagePopup,
    openTravellerPicker,
    openModal,
    closeModal,
    toast,
    refreshData,
    refreshParking,
    onParkingChange: (update) => { if (visit === currentVisit) onParkingChange = update; },
  };

  window.scrollTo({ top: 0, behavior: 'instant' });
  if (modal.classList.contains('open')) closeModal();

  if (path === '/maps') {
    markActiveNav('maps');
    await renderMaps(mainEl, ctx, params);
  } else if (path === '/shuttles') {
    markActiveNav('shuttles');
    await renderShuttles(mainEl, ctx);
  } else if (path === '/dos-donts') {
    markActiveNav('dos-donts');
    renderDosDonts(mainEl, ctx);
  } else if (path === '/facilities') {
    markActiveNav('facilities');
    renderFacilities(mainEl, ctx);
  } else if (path === '/safety') {
    markActiveNav('safety');
    await renderSafety(mainEl, ctx, params);
  } else if (path === '/newyear') {
    markActiveNav('newyear');
    renderNewYear(mainEl, ctx);
  } else if (path === '/admin') {
    markActiveNav('admin');
    await renderAdmin(mainEl, ctx);
  } else {
    markActiveNav('home');
    renderHome(mainEl, ctx);
  }
  polishDom();
  refreshParkingIfDue(10 * 1000);
  // Home already uses the reviewed local dictionary. Translate all other views
  // (including Admin, Facilities, Parking, Shuttles, Traffic, Do's & Don'ts, Safety)
  // at runtime, including dynamic content inserted after filters/tab changes.
  if (path !== '/' && path !== '/index.html') await translatePage(mainEl, ctx.lang);
}

document.querySelectorAll('[data-modal-close]').forEach((el) => el.addEventListener('click', closeModal));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
document.getElementById('amiFab').addEventListener('click', openAmi);

langSelect.value = getLang();
langSelect.addEventListener('change', () => {
  setLang(langSelect.value, true);
  updateStaticI18n();
  route();
});

window.addEventListener('online', () => {
  updateNetworkUI();
  toast('Connection restored. Website information is available.', 'ok');
  refreshData().then(route);
});
window.addEventListener('offline', () => {
  updateNetworkUI();
  toast('Offline mode active. Saved guides & shuttles remain available.', 'warn');
});
window.addEventListener('popstate', route);
window.addEventListener('hashchange', () => { if (window.location.hash.startsWith('#/')) { upgradeOldUrl(); route(); } });
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  if (appRoutePath() === '/') route();
});

const inApp = /RakshaConnectApp/.test(navigator.userAgent);
document.documentElement.classList.toggle('in-app', inApp);
if (!inApp && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./service-worker.js').catch(() => {});
  });
}

onLiveBroadcast(() => {
  refreshData().then(() => {
    if (appRoutePath().replace(/(.)\/$/, '$1') !== '/admin') route();
  });
});

setInterval(() => {
  if (navigator.onLine) refreshData();
}, 15 * 60 * 1000);
setInterval(() => refreshParkingIfDue(PARKING_REFRESH_MS - 1000), PARKING_REFRESH_MS);
document.addEventListener('visibilitychange', () => refreshParkingIfDue(5 * 1000));

(async function init() {
  upgradeOldUrl();
  setLang(getLang(), false);
  updateStaticI18n();
  await refreshData();
  await route();
  const qs = new URLSearchParams(window.location.search);
  const forceWelcome = qs.get('welcome') === '1';
  // A scanned link to one page (for example a parking lot) opens that page directly.
  const deepLink = appRoutePath() !== '/';
  const welcomeNeeded = forceWelcome || ((!hasChosenLang() || !localStorage.getItem(WELCOME_DONE_KEY)) && !deepLink);

  if (welcomeNeeded) {
    openWelcome(1);
  }
})();
