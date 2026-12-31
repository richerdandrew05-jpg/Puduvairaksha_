/* iPhone and iPad: how to add the app to the Home Screen.
 * iOS has no install prompt that a website can open, so visitors need the steps.
 * Loaded only when the Install button is tapped. Steps checked against Apple's iPhone User Guide, December 2026. */
import { escapeHtml } from './api.js';

/* {share} = the Share symbol, {more} = the three-dot button, **bold** = words to look for on the phone.
 * Languages iPhones are commonly set to use Apple's own wording; the Indian languages keep the English words
 * with their meaning, because the phone menus are usually in English. */
const TEXT = {
  en: {
    title: 'Install Puduvai Raksha on iPhone',
    steps: [
      'Tap {more} beside the web address, then **Share** {share}. If you already see {share}, tap it directly.',
      'Scroll down and tap **Add to Home Screen**.',
      'Keep **Open as Web App** switched on, then tap **Add**.',
    ],
    note: 'Then open Puduvai Raksha once from its new icon while you have internet. It saves itself for offline use.',
    missing: 'No “Add to Home Screen”? Scroll to the end of the list and tap **Edit Actions** to add it, or open this website in **Safari**.',
    appTitle: 'Open this website in Safari first',
    appWhy: 'You are viewing it inside another app, and iPhone cannot install it from here.',
    appSteps: [
      'Tap {more} or the browser symbol on this screen and choose **Open in Safari** or **Open in browser**.',
      'Or copy the address below and paste it into **Safari**.',
      'In Safari, tap **Install App** again.',
    ],
    copy: 'Copy address', copied: 'Copied',
  },
  ta: {
    title: 'ஐபோனில் புதுவை ரக்ஷாவை நிறுவுங்கள்',
    steps: [
      'இணைய முகவரிக்கு அருகில் உள்ள {more} ஐத் தட்டி, **Share** (பகிர்) {share} ஐத் தட்டவும். {share} ஏற்கனவே தெரிந்தால் அதையே தட்டவும்.',
      'கீழே நகர்த்தி **Add to Home Screen** (முகப்புத் திரையில் சேர்) ஐத் தட்டவும்.',
      '**Open as Web App** இயக்கத்தில் இருக்கட்டும்; பிறகு **Add** (சேர்) ஐத் தட்டவும்.',
    ],
    note: 'பிறகு இணையம் இருக்கும்போது புதிய ஐகானிலிருந்து ஒருமுறை திறக்கவும். ஆஃப்லைன் பயன்பாட்டிற்காக அது தானாகவே சேமித்துக்கொள்ளும்.',
    missing: '“Add to Home Screen” இல்லையா? பட்டியலின் இறுதிக்குச் சென்று **Edit Actions** ஐத் தட்டிச் சேர்க்கவும், அல்லது இந்த இணையதளத்தை **Safari** இல் திறக்கவும்.',
    appTitle: 'முதலில் இந்த இணையதளத்தை Safari இல் திறக்கவும்',
    appWhy: 'இதை வேறொரு செயலிக்குள் பார்க்கிறீர்கள். இங்கிருந்து ஐபோனில் நிறுவ முடியாது.',
    appSteps: [
      'இந்தத் திரையில் {more} அல்லது உலாவி சின்னத்தைத் தட்டி, **Open in Safari** அல்லது **Open in browser** ஐத் தேர்ந்தெடுக்கவும்.',
      'அல்லது கீழே உள்ள முகவரியை நகலெடுத்து **Safari** இல் ஒட்டவும்.',
      'Safari இல் **ஆப்பை நிறுவு** என்பதை மீண்டும் தட்டவும்.',
    ],
    copy: 'முகவரியை நகலெடு', copied: 'நகலெடுக்கப்பட்டது',
  },
  hi: {
    title: 'iPhone पर पुदुवै रक्षा इंस्टॉल करें',
    steps: [
      'वेब पते के पास {more} पर टैप करें, फिर **Share** (शेयर करें) {share} पर। अगर {share} पहले से दिख रहा है, तो सीधे उसी पर टैप करें।',
      'नीचे स्क्रॉल करें और **Add to Home Screen** (होम स्क्रीन में जोड़ें) पर टैप करें।',
      '**Open as Web App** को चालू रहने दें, फिर **Add** (जोड़ें) पर टैप करें।',
    ],
    note: 'फिर इंटरनेट रहते हुए नए आइकन से इसे एक बार खोलें। यह ऑफ़लाइन उपयोग के लिए अपने आप सेव हो जाएगा।',
    missing: '“Add to Home Screen” नहीं दिख रहा? सूची के अंत तक जाएँ और **Edit Actions** पर टैप करके इसे जोड़ें, या यह वेबसाइट **Safari** में खोलें।',
    appTitle: 'पहले यह वेबसाइट Safari में खोलें',
    appWhy: 'आप इसे किसी दूसरे ऐप के अंदर देख रहे हैं। यहाँ से iPhone इसे इंस्टॉल नहीं कर सकता।',
    appSteps: [
      'इस स्क्रीन पर {more} या ब्राउज़र के निशान पर टैप करें और **Open in Safari** या **Open in browser** चुनें।',
      'या नीचे दिया गया पता कॉपी करके **Safari** में पेस्ट करें।',
      'Safari में फिर से **ऐप इंस्टॉल करें** पर टैप करें।',
    ],
    copy: 'पता कॉपी करें', copied: 'कॉपी हो गया',
  },
  te: {
    title: 'iPhoneలో పుదువై రక్షను ఇన్‌స్టాల్ చేయండి',
    steps: [
      'వెబ్ చిరునామా పక్కన ఉన్న {more} నొక్కి, తర్వాత **Share** (షేర్) {share} నొక్కండి. {share} ఇప్పటికే కనిపిస్తే నేరుగా దాన్నే నొక్కండి.',
      'కిందికి స్క్రోల్ చేసి **Add to Home Screen** (హోమ్ స్క్రీన్‌కు జోడించు) నొక్కండి.',
      '**Open as Web App** ఆన్‌లోనే ఉంచి, **Add** (జోడించు) నొక్కండి.',
    ],
    note: 'తర్వాత ఇంటర్నెట్ ఉన్నప్పుడు కొత్త ఐకాన్ నుండి ఒకసారి తెరవండి. ఆఫ్‌లైన్ ఉపయోగం కోసం అది తానే సేవ్ అవుతుంది.',
    missing: '“Add to Home Screen” కనిపించలేదా? జాబితా చివరికి వెళ్లి **Edit Actions** నొక్కి దాన్ని జోడించండి, లేదా ఈ వెబ్‌సైట్‌ను **Safari**లో తెరవండి.',
    appTitle: 'ముందుగా ఈ వెబ్‌సైట్‌ను Safariలో తెరవండి',
    appWhy: 'మీరు దీన్ని మరో యాప్ లోపల చూస్తున్నారు. ఇక్కడి నుండి iPhone దీన్ని ఇన్‌స్టాల్ చేయలేదు.',
    appSteps: [
      'ఈ స్క్రీన్‌పై {more} లేదా బ్రౌజర్ గుర్తును నొక్కి, **Open in Safari** లేదా **Open in browser** ఎంచుకోండి.',
      'లేదా కింది చిరునామాను కాపీ చేసి **Safari**లో పేస్ట్ చేయండి.',
      'Safariలో మళ్లీ **యాప్ ఇన్‌స్టాల్** నొక్కండి.',
    ],
    copy: 'చిరునామా కాపీ చేయండి', copied: 'కాపీ అయింది',
  },
  ml: {
    title: 'iPhone-ൽ പുതുവൈ രക്ഷ ഇൻസ്റ്റാൾ ചെയ്യുക',
    steps: [
      'വെബ് വിലാസത്തിനടുത്തുള്ള {more} ടാപ്പ് ചെയ്ത്, **Share** (പങ്കിടുക) {share} ടാപ്പ് ചെയ്യുക. {share} ഇതിനകം കാണുന്നുണ്ടെങ്കിൽ നേരിട്ട് അത് ടാപ്പ് ചെയ്യുക.',
      'താഴേക്ക് സ്ക്രോൾ ചെയ്ത് **Add to Home Screen** (ഹോം സ്ക്രീനിൽ ചേർക്കുക) ടാപ്പ് ചെയ്യുക.',
      '**Open as Web App** ഓണായി വെച്ച് **Add** (ചേർക്കുക) ടാപ്പ് ചെയ്യുക.',
    ],
    note: 'പിന്നീട് ഇന്റർനെറ്റ് ഉള്ളപ്പോൾ പുതിയ ഐക്കണിൽ നിന്ന് ഒരു തവണ തുറക്കുക. ഓഫ്‌ലൈൻ ഉപയോഗത്തിനായി അത് സ്വയം സേവ് ചെയ്യും.',
    missing: '“Add to Home Screen” കാണുന്നില്ലേ? പട്ടികയുടെ അവസാനം **Edit Actions** ടാപ്പ് ചെയ്ത് ചേർക്കുക, അല്ലെങ്കിൽ ഈ വെബ്സൈറ്റ് **Safari**-യിൽ തുറക്കുക.',
    appTitle: 'ആദ്യം ഈ വെബ്സൈറ്റ് Safari-യിൽ തുറക്കുക',
    appWhy: 'നിങ്ങൾ ഇത് മറ്റൊരു ആപ്പിനുള്ളിലാണ് കാണുന്നത്. ഇവിടെ നിന്ന് iPhone-ൽ ഇൻസ്റ്റാൾ ചെയ്യാനാവില്ല.',
    appSteps: [
      'ഈ സ്ക്രീനിലെ {more} അല്ലെങ്കിൽ ബ്രൗസർ ചിഹ്നം ടാപ്പ് ചെയ്ത് **Open in Safari** അല്ലെങ്കിൽ **Open in browser** തിരഞ്ഞെടുക്കുക.',
      'അല്ലെങ്കിൽ താഴെയുള്ള വിലാസം പകർത്തി **Safari**-യിൽ ഒട്ടിക്കുക.',
      'Safari-യിൽ വീണ്ടും **ആപ്പ് ഇൻസ്റ്റാൾ** ടാപ്പ് ചെയ്യുക.',
    ],
    copy: 'വിലാസം പകർത്തുക', copied: 'പകർത്തി',
  },
  kn: {
    title: 'iPhone ನಲ್ಲಿ ಪುದುವೈ ರಕ್ಷಾ ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಿ',
    steps: [
      'ವೆಬ್ ವಿಳಾಸದ ಪಕ್ಕದಲ್ಲಿರುವ {more} ಒತ್ತಿ, ನಂತರ **Share** (ಹಂಚಿಕೊಳ್ಳಿ) {share} ಒತ್ತಿ. {share} ಈಗಾಗಲೇ ಕಾಣಿಸುತ್ತಿದ್ದರೆ ನೇರವಾಗಿ ಅದನ್ನೇ ಒತ್ತಿ.',
      'ಕೆಳಗೆ ಸ್ಕ್ರಾಲ್ ಮಾಡಿ **Add to Home Screen** (ಹೋಮ್ ಸ್ಕ್ರೀನ್‌ಗೆ ಸೇರಿಸಿ) ಒತ್ತಿ.',
      '**Open as Web App** ಆನ್ ಆಗಿಯೇ ಇರಲಿ, ನಂತರ **Add** (ಸೇರಿಸಿ) ಒತ್ತಿ.',
    ],
    note: 'ನಂತರ ಇಂಟರ್ನೆಟ್ ಇರುವಾಗ ಹೊಸ ಐಕಾನ್‌ನಿಂದ ಒಮ್ಮೆ ತೆರೆಯಿರಿ. ಆಫ್‌ಲೈನ್ ಬಳಕೆಗಾಗಿ ಅದು ತಾನಾಗಿಯೇ ಉಳಿಸಿಕೊಳ್ಳುತ್ತದೆ.',
    missing: '“Add to Home Screen” ಕಾಣಿಸುತ್ತಿಲ್ಲವೇ? ಪಟ್ಟಿಯ ಕೊನೆಯಲ್ಲಿ **Edit Actions** ಒತ್ತಿ ಅದನ್ನು ಸೇರಿಸಿ, ಅಥವಾ ಈ ವೆಬ್‌ಸೈಟ್ ಅನ್ನು **Safari** ನಲ್ಲಿ ತೆರೆಯಿರಿ.',
    appTitle: 'ಮೊದಲು ಈ ವೆಬ್‌ಸೈಟ್ ಅನ್ನು Safari ನಲ್ಲಿ ತೆರೆಯಿರಿ',
    appWhy: 'ನೀವು ಇದನ್ನು ಬೇರೊಂದು ಆ್ಯಪ್ ಒಳಗೆ ನೋಡುತ್ತಿದ್ದೀರಿ. ಇಲ್ಲಿಂದ iPhone ಇದನ್ನು ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.',
    appSteps: [
      'ಈ ಪರದೆಯಲ್ಲಿ {more} ಅಥವಾ ಬ್ರೌಸರ್ ಚಿಹ್ನೆಯನ್ನು ಒತ್ತಿ **Open in Safari** ಅಥವಾ **Open in browser** ಆಯ್ಕೆಮಾಡಿ.',
      'ಅಥವಾ ಕೆಳಗಿನ ವಿಳಾಸವನ್ನು ನಕಲಿಸಿ **Safari** ನಲ್ಲಿ ಅಂಟಿಸಿ.',
      'Safari ನಲ್ಲಿ ಮತ್ತೆ **ಆ್ಯಪ್ ಇನ್‌ಸ್ಟಾಲ್** ಒತ್ತಿ.',
    ],
    copy: 'ವಿಳಾಸ ನಕಲಿಸಿ', copied: 'ನಕಲಿಸಲಾಗಿದೆ',
  },
  fr: {
    title: 'Installer Puduvai Raksha sur iPhone',
    steps: [
      'Touchez {more} à côté de l’adresse web, puis **Partager** {share}. Si {share} est déjà visible, touchez-le directement.',
      'Faites défiler et touchez **Sur l’écran d’accueil**.',
      'Laissez **Ouvrir comme app web** activé, puis touchez **Ajouter**.',
    ],
    note: 'Ouvrez ensuite Puduvai Raksha une fois depuis sa nouvelle icône avec une connexion Internet. L’app s’enregistre pour l’utilisation hors ligne.',
    missing: 'Pas de « Sur l’écran d’accueil » ? Allez en bas de la liste et touchez **Modifier les actions** pour l’ajouter, ou ouvrez ce site dans **Safari**.',
    appTitle: 'Ouvrez d’abord ce site dans Safari',
    appWhy: 'Vous le consultez dans une autre app, et l’iPhone ne peut pas l’installer d’ici.',
    appSteps: [
      'Touchez {more} ou le symbole du navigateur sur cet écran, puis **Ouvrir dans Safari** ou **Ouvrir dans le navigateur**.',
      'Ou copiez l’adresse ci-dessous et collez-la dans **Safari**.',
      'Dans Safari, touchez de nouveau **Installer l’app**.',
    ],
    copy: 'Copier l’adresse', copied: 'Copié',
  },
  de: {
    title: 'Puduvai Raksha auf dem iPhone installieren',
    steps: [
      'Tippen Sie neben der Webadresse auf {more} und dann auf **Teilen** {share}. Wenn {share} schon zu sehen ist, tippen Sie direkt darauf.',
      'Scrollen Sie nach unten und tippen Sie auf **Zu Home-Bildschirm hinzufügen**.',
      'Lassen Sie **Als Web-App öffnen** eingeschaltet und tippen Sie auf **Hinzufügen**.',
    ],
    note: 'Öffnen Sie Puduvai Raksha danach einmal mit Internetverbindung über das neue Symbol. Die App speichert sich dann für die Offline-Nutzung.',
    missing: 'Kein „Zu Home-Bildschirm hinzufügen“? Tippen Sie am Ende der Liste auf **Aktionen bearbeiten**, um es hinzuzufügen, oder öffnen Sie diese Website in **Safari**.',
    appTitle: 'Öffnen Sie diese Website zuerst in Safari',
    appWhy: 'Sie sehen sie gerade in einer anderen App. Von hier aus kann das iPhone sie nicht installieren.',
    appSteps: [
      'Tippen Sie auf diesem Bildschirm auf {more} oder das Browser-Symbol und wählen Sie **In Safari öffnen** oder **Im Browser öffnen**.',
      'Oder kopieren Sie die Adresse unten und fügen Sie sie in **Safari** ein.',
      'Tippen Sie in Safari erneut auf **App installieren**.',
    ],
    copy: 'Adresse kopieren', copied: 'Kopiert',
  },
  it: {
    title: 'Installa Puduvai Raksha su iPhone',
    steps: [
      'Tocca {more} accanto all’indirizzo web, poi **Condividi** {share}. Se vedi già {share}, toccalo direttamente.',
      'Scorri verso il basso e tocca **Aggiungi alla schermata Home**.',
      'Lascia attivo **Apri come app web**, poi tocca **Aggiungi**.',
    ],
    note: 'Poi apri Puduvai Raksha una volta dalla nuova icona con Internet attivo. L’app si salva per l’uso offline.',
    missing: 'Non vedi “Aggiungi alla schermata Home”? Vai in fondo all’elenco e tocca **Modifica azioni** per aggiungerlo, oppure apri questo sito in **Safari**.',
    appTitle: 'Apri prima questo sito in Safari',
    appWhy: 'Lo stai vedendo dentro un’altra app e da qui iPhone non può installarlo.',
    appSteps: [
      'Tocca {more} o il simbolo del browser in questa schermata e scegli **Apri in Safari** o **Apri nel browser**.',
      'Oppure copia l’indirizzo qui sotto e incollalo in **Safari**.',
      'In Safari, tocca di nuovo **Installa app**.',
    ],
    copy: 'Copia indirizzo', copied: 'Copiato',
  },
  ru: {
    title: 'Установить Puduvai Raksha на iPhone',
    steps: [
      'Коснитесь {more} рядом с адресом сайта, затем **Поделиться** {share}. Если {share} уже виден, коснитесь его сразу.',
      'Прокрутите вниз и коснитесь **На экран «Домой»**.',
      'Оставьте **Открыть как веб‑приложение** включённым и коснитесь **Добавить**.',
    ],
    note: 'Затем один раз откройте Puduvai Raksha с нового значка при включённом интернете. Приложение сохранится для работы офлайн.',
    missing: 'Нет пункта «На экран „Домой“»? В конце списка коснитесь **Редактировать действия** и добавьте его или откройте сайт в **Safari**.',
    appTitle: 'Сначала откройте этот сайт в Safari',
    appWhy: 'Вы смотрите его внутри другого приложения. Отсюда iPhone не может его установить.',
    appSteps: [
      'Коснитесь {more} или значка браузера на этом экране и выберите **Открыть в Safari** или **Открыть в браузере**.',
      'Или скопируйте адрес ниже и вставьте его в **Safari**.',
      'В Safari снова коснитесь **Установить**.',
    ],
    copy: 'Скопировать адрес', copied: 'Скопировано',
  },
};

const SYMBOL = 'style="display:inline-block;vertical-align:-5px;color:#0A6CDB" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" role="img"';
const SHARE = `<svg ${SYMBOL} aria-label="Share"><path d="M12 15V3M8 6.500 12 2.800l4 3.700M8.500 10H6v11h12V10h-2.500"/></svg>`;
const MORE = `<svg ${SYMBOL} aria-label="More"><circle cx="12" cy="12" r="9.500"/><path d="M8 12h.01M12 12h.01M16 12h.01" stroke-width="2.600"/></svg>`;

/* Room to scroll the last lines clear of the 112 SOS button, which always stays on top. */
const SOS_SPACE = '<div style="height:62px" aria-hidden="true"></div>';

const rich = (s) => escapeHtml(s)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replaceAll('{share}', SHARE)
  .replaceAll('{more}', MORE);
const list = (steps) => `<ol style="padding-left:22px;font-size:16px;line-height:1.5;color:var(--navy);display:grid;gap:14px;margin:12px 0 16px">${steps.map((s) => `<li>${rich(s)}</li>`).join('')}</ol>`;

/* Safari, Chrome, Edge and Firefox on iPhone all say "Safari/" in their name; a page shown inside
 * Instagram, Facebook and similar apps does not, or names the app. Some apps look exactly like Safari
 * and cannot be told apart, so the normal steps also say what to do when the option is missing. */
export function isInsideAnotherApp(ua) {
  return !/Safari\//.test(ua) || /FBAN|FBAV|Instagram|WhatsApp|Snapchat|Telegram|Twitter|LinkedInApp|MicroMessenger|\bLine\//i.test(ua);
}

export function openIosInstallGuide({ lang, kicker, openModal }) {
  const c = TEXT[lang] || TEXT.en;
  if (!isInsideAnotherApp(navigator.userAgent)) {
    openModal(kicker, c.title, `
      ${list(c.steps)}
      <div class="notice notice-info" style="margin:0 0 12px">${rich(c.note)}</div>
      <p style="font-size:14px;line-height:1.5;color:var(--ink-soft);margin:0">${rich(c.missing)}</p>${SOS_SPACE}`);
    return;
  }
  const address = new URL('.', document.baseURI).href;
  openModal(kicker, c.appTitle, `
    <p style="font-size:15px;line-height:1.5;color:var(--ink-soft);margin:0">${rich(c.appWhy)}</p>
    ${list(c.appSteps)}
    <p id="iosAddress" style="user-select:all;-webkit-user-select:all;font-size:16px;font-weight:700;color:var(--navy);background:#EDF2F7;border-radius:12px;padding:12px;margin:0 0 12px;overflow-wrap:anywhere">${escapeHtml(address)}</p>
    <button type="button" class="btn btn-primary" id="iosCopyBtn">${escapeHtml(c.copy)}</button>${SOS_SPACE}`);
  const btn = document.getElementById('iosCopyBtn');
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(address);
      btn.textContent = `✓ ${c.copied}`;
    } catch {
      // Copying is blocked in some apps: select the address so it can be copied by hand.
      window.getSelection().selectAllChildren(document.getElementById('iosAddress'));
    }
  });
}
