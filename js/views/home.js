/* Home: Ami stands on Beach Road and points people to what they need first */
import { escapeHtml } from '../api.js';
import { t, pickLocalized } from '../i18n.js';
import { icon } from '../icons.js';
import { getParked, setParked, directionsUrl } from '../parked.js';
import { missingHtml } from '../missing.js';
import { isItemPublicVisible } from '../store.js';

const CLOSES = Date.parse('2026-12-31T14:00:00+05:30');
const REOPENS = Date.parse('2027-01-01T09:00:00+05:30');
let timer = null;

function left() {
  const m = Math.max(0, Math.floor((CLOSES - Date.now()) / 60000));
  return [Math.floor(m / 1440), Math.floor((m % 1440) / 60), m % 60];
}

export function renderHome(container, ctx) {
  clearInterval(timer);
  const { data, lang, canInstall, installLabel, triggerInstall, openLanguagePopup, openTravellerPicker } = ctx;
  const T = (k) => escapeHtml(t(k, lang));
  const anns = (data.announcements || []).filter(isItemPublicVisible).slice(0, 4);
  const parked = getParked();
  const parkedLot = parked && (data.parking || []).find((p) => p.name === parked.name);
  const now = Date.now();
  const small = (href, ic, key, cls) => `
    <a href="${href}" class="svc ${cls}"><span class="svc-ico">${icon(ic, 26)}</span>
      <span><strong>${T(key)}</strong><small>${T(`${key}_sub`)}</small></span></a>`;

  container.innerHTML = `
    <section class="hero" aria-label="${T('ami_hello')}">
      <div class="hero-in">
        <div class="hero-text">
          <h1>${T('ami_hello')}</h1>
          <p>${T('ami_sub')}</p>
          <div class="hero-act">
            <a class="btn btn-gold btn-lg" href="#/maps">${icon('parking')} ${T('find_parking')}</a>
            <a class="btn btn-danger btn-lg" href="tel:112">${icon('phone')} ${T('call_112')}</a>
          </div>
          <div class="hero-links">
            <button type="button" id="homeTravBtn">${icon('person', 18)} ${T('change_traveller')}</button>
            <button type="button" id="homeLangBtn">${icon('globe', 18)} ${T('language')}</button>
            ${canInstall ? `<button type="button" id="heroInstallBtn" class="install-app-highlight">${icon('download', 18)} ${installLabel}</button>` : ''}
          </div>
        </div>
        <button type="button" class="hero-ami" id="amiStage" aria-label="Ami">
          <img src="assets/icons/ami-sm.png" alt="Ami, a lion in police uniform, giving a thumbs up" width="420" height="630">
        </button>
      </div>
    </section>

    ${now < REOPENS ? `
      <a class="closing" href="#/newyear">
        <span class="closing-txt">${icon('clock', 26)}<span><strong>${now < CLOSES ? T('closes_in') : T('closed_now')}</strong><small>${T('closing_note')}</small></span></span>
        ${now < CLOSES ? '<span class="count" id="count" role="timer"></span>' : ''}
      </a>` : ''}

    <div class="home-body">
      <div id="missingBox">${missingHtml(data.missing_persons, lang)}</div>
      ${parkedLot ? `
        <section class="parked">
          <span class="lot-no">P${parkedLot.lot_no}</span>
          <div><small>${T('my_vehicle')}</small><strong>${escapeHtml(parkedLot.name)}</strong></div>
          <div class="btn-row"><a class="btn btn-primary btn-sm" href="${directionsUrl(parkedLot)}" target="_blank" rel="noopener">${T('go_back')}</a>
          <button class="btn btn-outline btn-sm" id="clearParked">${T('clear')}</button></div>
        </section>` : ''}

      ${anns.length ? `<section class="ann-list" aria-label="Public announcements">${anns.map((a) => `
        <div class="ann-card ${escapeHtml(a.severity)}"><div><strong>${escapeHtml(pickLocalized(a.title, lang))}</strong>
        <span>${escapeHtml(pickLocalized(a.body, lang))}</span></div></div>`).join('')}</section>` : ''}

      <h2 class="home-h">${T('grid_heading')}</h2>
      <div class="svc-top">
        <a href="#/maps" class="big parking"><img src="assets/parking/map-p9.jpg" alt="" loading="lazy"><span class="big-in">${icon('parking', 34)}<strong>${T('t_parking')}</strong><small>${T('t_parking_sub')}</small></span></a>
        <a href="#/shuttles" class="big shuttles"><span class="big-in">${icon('bus', 34)}<strong>${T('t_shuttles')}</strong><small>${T('t_shuttles_sub')}</small></span></a>
        <a href="#/safety" class="big emergency"><span class="big-in">${icon('phone', 34)}<strong>${T('t_emergency')}</strong><small>${T('t_emergency_sub')}</small></span></a>
      </div>
      <div class="svc-list">
        ${small('#/safety?tab=report&amp;cat=missing_person', 'person', 't_missing', 'c-crimson')}
        ${small('#/dos-donts', 'shield', 't_dosdonts', 'c-teal')}
        ${small('#/newyear', 'road', 't_newyear', 'c-navy')}
        ${small('#/facilities', 'cross', 't_facilities', 'c-green')}
      </div>
      <p class="home-note">${T('grid_sub')}</p>

    </div>
  `;

  const tick = () => {
    const el = container.querySelector('#count');
    if (!el) return clearInterval(timer);
    const [d, h, m] = left();
    el.innerHTML = [[d, 'days'], [h, 'hours'], [m, 'mins']].map(([n, k]) => `<span><b>${n}</b>${T(k)}</span>`).join('');
  };
  if (now < CLOSES) { tick(); timer = setInterval(tick, 20000); }

  ctx.onParkingChange(() => {
    const html = missingHtml(data.missing_persons, lang);
    const box = container.querySelector('#missingBox');
    if (box && box.dataset.shown !== html) { box.innerHTML = html; box.dataset.shown = html; }
  });

  const stage = container.querySelector('#amiStage');
  stage.addEventListener('click', () => {
    stage.classList.remove('ami-jump');
    void stage.offsetWidth;
    stage.classList.add('ami-jump');
    ctx.openAmi();
  });
  const on = (sel, fn) => { const b = container.querySelector(sel); if (b) b.addEventListener('click', fn); };
  on('#heroInstallBtn', triggerInstall);
  on('#homeLangBtn', () => openLanguagePopup());
  on('#homeTravBtn', () => openTravellerPicker());
  on('#clearParked', () => { setParked(null); renderHome(container, ctx); });
}
