/* Missing person alerts on the home page. They come with the live parking answer, so they need no extra request. */
import { apiAsset, escapeHtml } from './api.js';
import { t } from './i18n.js';
import { updateTimeHtml } from './update-time.js';

const LABELS = {
  en: ['Last seen', 'If you see this person, please call'],
  ta: ['கடைசியாகப் பார்த்த இடம்', 'இவரைப் பார்த்தால் அழைக்கவும்'],
  hi: ['आखिरी बार देखा गया', 'यह व्यक्ति दिखे तो कृपया कॉल करें'],
  te: ['చివరిసారి కనిపించిన చోటు', 'ఈ వ్యక్తి కనిపిస్తే దయచేసి కాల్ చేయండి'],
  ml: ['അവസാനം കണ്ടത്', 'ഈ വ്യക്തിയെ കണ്ടാൽ ദയവായി വിളിക്കുക'],
  kn: ['ಕೊನೆಯದಾಗಿ ಕಂಡದ್ದು', 'ಈ ವ್ಯಕ್ತಿಯನ್ನು ಕಂಡರೆ ದಯವಿಟ್ಟು ಕರೆ ಮಾಡಿ'],
  fr: ['Vu(e) pour la dernière fois', 'Si vous voyez cette personne, appelez'],
  de: ['Zuletzt gesehen', 'Wenn Sie diese Person sehen, rufen Sie bitte an'],
  it: ['Visto/a l’ultima volta', 'Se vedi questa persona, chiama'],
  ru: ['Последний раз видели', 'Если вы видели этого человека, позвоните'],
};

export function missingHtml(people, lang) {
  if (!people?.length) return '';
  const [lastSeen, pleaseCall] = LABELS[lang] || LABELS.en;
  return `<section class="missing-list" aria-label="${escapeHtml(t('t_missing', lang))}">${people.map((p) => `
    <article class="missing-card">
      <h2>${escapeHtml(t('t_missing', lang))}</h2>
      <div class="missing-in">
        ${p.photo_url ? `<img src="${escapeHtml(apiAsset(p.photo_url))}" alt="${escapeHtml(p.name)}">` : ''}
        <div>
          <strong class="missing-name">${escapeHtml(p.name)}</strong>
          ${p.age || p.gender ? `<p>${escapeHtml([p.age, p.gender].filter(Boolean).join(' · '))}</p>` : ''}
          <p>${escapeHtml(p.description)}</p>
          <p><b>${lastSeen}:</b> ${escapeHtml([p.last_seen, p.seen_at].filter(Boolean).join(' · '))}</p>
          <p class="missing-time">${updateTimeHtml(p.created_at)}</p>
        </div>
      </div>
      <a class="btn btn-danger btn-lg" href="tel:${escapeHtml(p.contact)}"><span>${pleaseCall}: <b>${escapeHtml(p.contact)}</b></span></a>
    </article>`).join('')}</section>`;
}
