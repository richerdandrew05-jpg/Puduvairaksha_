/* Do's & Don'ts + Full Raksha Travel Risk Advisory View (from 18-page #SafePondyNewYear PDF) */
import { escapeHtml } from '../api.js';

const PACK_KEY = 'pc_packing_checks_v1';

function loadChecks() {
  try { return JSON.parse(localStorage.getItem(PACK_KEY) || '{}'); } catch { return {}; }
}
function saveChecks(obj) {
  localStorage.setItem(PACK_KEY, JSON.stringify(obj));
}

export function renderDosDonts(container, ctx) {
  const {
    dos_list = [], donts_list = [], flag_risks = [],
    step_by_step = [], packing_checklist = {}, what_if_guide = [],
  } = ctx.data;

  let tab = 'dos';
  let checks = loadChecks();

  function draw() {
    let body = '';
    if (tab === 'dos') {
      body = `
        <div class="card-grid-2" style="margin-bottom:18px">
          <section class="dos-panel">
            <h3>✓ Do</h3>
            <ul class="dd-list">
              ${dos_list.map((item) => `<li><span class="dd-mark">✓</span><span>${escapeHtml(item)}</span></li>`).join('')}
            </ul>
          </section>
          <section class="donts-panel">
            <h3>✕ Don't</h3>
            <ul class="dd-list">
              ${donts_list.map((item) => `<li><span class="dd-mark">✕</span><span>${escapeHtml(item)}</span></li>`).join('')}
            </ul>
          </section>
        </div>

        <section class="card" style="background:var(--navy);color:#fff;border-color:var(--navy)">
          <h3 style="color:var(--gold)">These can end your holiday at a police station</h3>
          <div class="card-grid-2" style="font-size:13.5px;margin-top:8px">
            <div>✕ Buying, carrying or using any illegal drug</div>
            <div>✕ Buying alcohol for someone under age</div>
            <div>✕ Drinking in public, or making trouble after drinking</div>
            <div>✕ Carrying alcohol across the border beyond legal limit</div>
            <div>✕ Touching, following, filming or passing remarks at anyone</div>
            <div>✕ Flying a drone without permission</div>
          </div>
        </section>
      `;
    } else if (tab === 'flags') {
      body = `
        <div class="card-grid" style="margin-bottom:14px">
          <div class="notice notice-danger" style="margin:0"><span class="flag-icon flag-red"></span><strong>Red Flag</strong> — Serious danger. Avoid it, or do exactly as told.</div>
          <div class="notice notice-warn" style="margin:0"><span class="flag-icon flag-yellow"></span><strong>Yellow Flag</strong> — Take care and plan ahead.</div>
          <div class="notice notice-ok" style="margin:0"><span class="flag-icon flag-green"></span><strong>Green Flag</strong> — Everyday good sense is enough.</div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Flag</th><th>Risk</th><th>When it rises</th><th>What to do</th></tr></thead>
            <tbody>
              ${flag_risks.map((r) => `
                <tr>
                  <td><span class="flag-icon flag-${escapeHtml(r.flag)}"></span><strong>${escapeHtml(r.flag.toUpperCase())}</strong></td>
                  <td><strong>${escapeHtml(r.risk)}</strong></td>
                  <td>${escapeHtml(r.when)}</td>
                  <td>${escapeHtml(r.action)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <p style="font-size:12px;color:var(--muted);margin-top:8px">General guidance for visitors — not crime statistics or a forecast. Orders from police and district administration always come first.</p>
      `;
    } else if (tab === 'sea-road') {
      body = `
        <div class="card-grid-2" style="margin-bottom:16px">
          <section class="card" style="border-top:5px solid var(--teal)">
            <h3>🌊 The sea looks calm. It is not.</h3>
            <p>Strong currents run close to Pondy's shore. <strong>No midnight dip, no New Year morning dip.</strong></p>
            <p><strong>Promenade Beach:</strong> Rocky shore, slippery stones — for walking ONLY, not bathing.</p>
            <p><strong>Sandy beaches:</strong> Bathe ONLY where lifeguards are on duty (ask first). On boats, always wear a life jacket.</p>
            <div class="notice notice-info" style="margin-bottom:8px">
              <strong>Caught in a rip current?</strong>
              <ol style="margin:6px 0 0;padding-left:18px">
                <li><strong>Don't fight it</strong> — swimming straight back tires you out.</li>
                <li><strong>Float</strong> on your back and breathe.</li>
                <li><strong>Raise one arm</strong> and shout for help.</li>
                <li><strong>Move sideways</strong> along the shore until the pull stops.</li>
              </ol>
            </div>
            <div class="btn-row">
              <a class="btn btn-danger btn-sm" href="tel:112">112 Emergency</a>
              <a class="btn btn-navy btn-sm" href="tel:1093">1093 Coastal Police</a>
            </div>
          </section>

          <section class="card" style="border-top:5px solid var(--gold)">
            <h3>🪖 Two heads, two helmets</h3>
            <p><strong>It is the law:</strong> Both rider AND pillion must wear helmets (₹1,000 fine; repeat offenders can lose licence for 3 months).</p>
            <p><strong>Drank? Leave the keys:</strong> Up to 6 months jail, ₹10,000 fine, or both even the first time.</p>
            <p><strong>Renting a scooter:</strong> Licensed shop only — black plate with yellow letters. Check registration/insurance, brakes, and film scratches first.</p>
            <p><strong>Autos &amp; cabs:</strong> Agree fare first or use an app. Match the number plate &amp; share it with a friend.</p>
            <div class="notice notice-warn" style="margin:0">
              <strong>Good Samaritan Law:</strong> Seen an accident? Call <strong>112</strong> or <strong>108</strong>. You cannot be forced to give your name or be a witness.
            </div>
          </section>
        </div>

        <div class="card-grid-2">
          <section class="card" style="border-top:5px solid var(--crimson)">
            <h3>💳 Room, Money &amp; Phone Fraud</h3>
            <ul style="padding-left:18px;font-size:13.5px;color:var(--ink-soft);margin:0 0 10px">
              <li>Real hotels answer on published numbers &amp; bill in business name — never rush to pay a personal UPI/QR.</li>
              <li><strong>A UPI PIN only sends money</strong> — never enter a PIN or scan to receive a refund!</li>
              <li>Test room lock/latch; count doors to fire exit. Don't open unexpected knocks — ring reception first.</li>
              <li>Post live photos tomorrow. Lost phone? Block SIM + report at <code>sancharsaathi.gov.in</code>.</li>
            </ul>
            <a class="btn btn-crimson btn-sm" href="tel:1930">☎ Money gone? Call 1930 NOW</a>
          </section>

          <section class="card" style="border-top:5px solid var(--navy)">
            <h3>🕛 31 Dec Midnight Crowd &amp; Respect</h3>
            <ul style="padding-left:18px;font-size:13.5px;color:var(--ink-soft);margin:0">
              <li>Pick a meeting point away from the main stage/statue — agree a <strong>time</strong> too (networks jam!).</li>
              <li>Stay near the edge and spot two side-street exits when you arrive.</li>
              <li><strong>If it starts to squeeze:</strong> forearms up in front of chest, move sideways a little at a time. Never push back.</li>
              <li>Single-use plastic is banned. Leave no bottles or glass on beaches or in White Town lanes.</li>
              <li><strong>Which Puducherry?</strong> Check hotel — Puducherry &amp; Karaikal (TN coast), Mahe (Kerala), Yanam (AP) are hours apart!</li>
            </ul>
          </section>
        </div>
      `;
    } else if (tab === 'steps') {
      body = `
        <div class="card-grid" style="grid-template-columns:repeat(auto-fit,minmax(230px,1fr));margin-bottom:18px">
          ${step_by_step.map((s) => `
            <article class="card" style="border-top:7px solid ${escapeHtml(s.color)}">
              <h3>${escapeHtml(s.phase)}</h3>
              <ul style="padding-left:18px;margin:6px 0 0;font-size:13.5px;color:var(--ink-soft);display:grid;gap:6px">
                ${s.items.map((it) => `<li>${escapeHtml(it)}</li>`).join('')}
              </ul>
            </article>
          `).join('')}
        </div>

        <h2 style="font-family:var(--display);color:var(--navy);margin:14px 0 10px">What to Carry (Interactive Checklist)</h2>
        <div class="card-grid-2">
          ${Object.entries(packing_checklist).map(([grp, items]) => `
            <section class="card">
              <h3>${escapeHtml(grp)}</h3>
              <div style="display:grid;gap:8px">
                ${items.map((it, i) => {
                  const key = `${grp}_${i}`;
                  return `<label class="checkbox-row"><input type="checkbox" data-pack="${escapeHtml(key)}" ${checks[key] ? 'checked' : ''}><span>${escapeHtml(it)}</span></label>`;
                }).join('')}
              </div>
            </section>
          `).join('')}
        </div>
        <div class="notice notice-gold" style="margin-top:12px;background:var(--gold-soft);border-color:var(--gold);color:var(--navy)">
          <strong>Leave at home:</strong> Heavy jewellery, spare bank cards, single-use plastic, and a drone without permission.
          <br><strong>Ami's tip:</strong> Send photos of your ID &amp; booking to someone you trust — and take a screenshot because network gets slow near midnight!
        </div>
      `;
    } else {
      body = `
        <div class="table-wrap">
          <table>
            <thead><tr><th>If this happens...</th><th>First step</th><th>One-tap Call</th></tr></thead>
            <tbody>
              ${what_if_guide.map((w) => `
                <tr>
                  <td><strong>${escapeHtml(w.case)}</strong></td>
                  <td>${escapeHtml(w.action)}</td>
                  <td><a class="btn ${w.num === '112' ? 'btn-danger' : 'btn-navy'} btn-sm" href="tel:${escapeHtml(w.num)}">☎ ${escapeHtml(w.num)}</a></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    container.innerHTML = `
      <div class="page-wrap">
        <div class="page-header">
          <div>
            <div class="eyebrow">RAKSHA TRAVEL RISK ADVISORY · #SAFEPONDYNEWYEAR</div>
            <h1>Do's, Don'ts &amp; Safety Guide</h1>
            <p>Practical guidance compiled with Ami from the 18-page Raksha Travel Risk Advisory — sea currents, helmets, fraud protection, packing checklist, and what to do if something goes wrong.</p>
          </div>
          <a class="btn btn-danger" href="tel:112">☎ Call 112</a>
        </div>

        <div class="tabs">
          <button class="tab-btn ${tab === 'dos' ? 'active' : ''}" data-ddtab="dos">Do's &amp; Don'ts</button>
          <button class="tab-btn ${tab === 'flags' ? 'active' : ''}" data-ddtab="flags">Read the Flags</button>
          <button class="tab-btn ${tab === 'sea-road' ? 'active' : ''}" data-ddtab="sea-road">Sea, Road &amp; Fraud</button>
          <button class="tab-btn ${tab === 'steps' ? 'active' : ''}" data-ddtab="steps">Step by Step &amp; Carry</button>
          <button class="tab-btn ${tab === 'whatif' ? 'active' : ''}" data-ddtab="whatif">If Something Goes Wrong</button>
        </div>
        ${body}
      </div>
    `;

    container.querySelectorAll('[data-ddtab]').forEach((b) =>
      b.addEventListener('click', () => { tab = b.dataset.ddtab; draw(); })
    );
    container.querySelectorAll('[data-pack]').forEach((cb) =>
      cb.addEventListener('change', () => {
        checks[cb.dataset.pack] = cb.checked;
        saveChecks(checks);
      })
    );
  }

  draw();
}
