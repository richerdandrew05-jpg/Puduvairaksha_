/* Static GitHub Pages version: emergency contacts and direct-help guidance.
 * Reports are not submitted or tracked because this build has no backend. */
import { escapeHtml } from '../api.js';

export async function renderSafety(container, ctx, params) {
  const contacts = ctx.data.emergency_contacts || [];
  let tab = (params && params.get('tab')) || 'contacts';
  if (tab === 'help' || tab === 'track') tab = 'contacts';
  if (tab !== 'report') tab = 'contacts';

  const draw = () => {
    const body = tab === 'report' ? `
      <div class="notice notice-danger">
        <strong>This GitHub Pages version cannot submit or track incident reports.</strong>
        It has no connected Python server or central database. Do not enter sensitive personal information into this website.
        In an emergency, call 112 or contact the nearest police officer directly.
      </div>
      <div class="card-grid">
        <article class="card">
          <h3>Missing or separated person</h3>
          <ul>
            <li>Stay near the last known meeting point if it is safe.</li>
            <li>Inform the nearest police officer or authorised event volunteer.</li>
            <li>Keep a recent photograph and clothing description ready.</li>
            <li>For a missing child, call 1098 or 112.</li>
          </ul>
          <div class="btn-row"><a class="btn btn-danger" href="tel:112">Call 112</a><a class="btn btn-primary" href="tel:1098">Childline 1098</a></div>
        </article>
        <article class="card">
          <h3>Medical emergency or accident</h3>
          <p>Call emergency services immediately. Share your exact landmark, the number of people needing help and any immediate hazards.</p>
          <div class="btn-row"><a class="btn btn-danger" href="tel:112">Emergency 112</a><a class="btn btn-primary" href="tel:108">Ambulance 108</a></div>
        </article>
        <article class="card">
          <h3>Women's safety or harassment</h3>
          <p>Move to a safer, well-lit public place if possible. Contact police or a nearby authorised help desk.</p>
          <div class="btn-row"><a class="btn btn-danger" href="tel:112">Emergency 112</a><a class="btn btn-primary" href="tel:181">Women Helpline 181</a></div>
        </article>
        <article class="card">
          <h3>Lost belongings or other concerns</h3>
          <p>Contact the nearest police help desk or event help point. This static website cannot create a case reference or send a report to staff.</p>
          <a class="btn btn-primary" href="tel:9489205029">Parking &amp; Traffic Help (94892 05029)</a>
        </article>
      </div>
      <div class="notice notice-info" style="margin-top:16px">This website provides public information only. A phone call or direct contact with an official help desk is required to alert responders.</div>
    ` : `
      <div class="notice notice-danger">
        <strong>In immediate danger, call directly — do not wait for this website.</strong>
        Emergency numbers can be dialled through your phone even when mobile data is unavailable.
      </div>
      <div class="card-grid">
        ${contacts.map((c) => `
          <article class="card" style="display:flex;flex-direction:column;border-color:${c.code === '112' ? '#f3bdbc' : 'var(--border)'}">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
              <span style="font-size:${(c.display || c.code).length > 7 ? '21px' : '28px'};font-weight:800;color:${c.code === '112' ? 'var(--danger)' : 'var(--navy)'}">${escapeHtml(c.display || c.code)}</span>
              <span class="badge badge-muted">${escapeHtml(c.category || 'help')}</span>
            </div>
            <h3 style="margin-bottom:4px">${escapeHtml(c.name)}</h3>
            <p style="font-size:13px">${escapeHtml(c.desc)}</p>
            <a class="btn ${c.code === '112' ? 'btn-danger' : 'btn-primary'}" href="tel:${escapeHtml(c.code)}" style="margin-top:auto">☎ Call ${escapeHtml(c.display || c.code)}</a>
          </article>
        `).join('')}
      </div>
      <div class="card" style="margin-top:16px">
        <h3>Need to report a safety concern?</h3>
        <p>The online reporting and central case-tracking service is not available in this GitHub Pages edition. Use the direct emergency contacts or speak to the nearest police officer or authorised help desk.</p>
        <button class="btn btn-secondary" id="goReportBtn" type="button">What should I do?</button>
      </div>
    `;

    container.innerHTML = `
      <div class="page-wrap">
        <div class="page-header">
          <div>
            <div class="eyebrow">SAFETY &amp; EMERGENCY ASSISTANCE</div>
            <h1>Emergency &amp; Help</h1>
            <p>Call straight away in an emergency. This public-information website does not dispatch responders.</p>
          </div>
        </div>
        <div class="tabs">
          <button class="tab-btn ${tab === 'contacts' ? 'active' : ''}" data-stab="contacts">Emergency Contacts</button>
          <button class="tab-btn ${tab === 'report' ? 'active' : ''}" data-stab="report">Reporting Guidance</button>
        </div>
        ${body}
      </div>
    `;
    container.querySelectorAll('[data-stab]').forEach((button) => button.addEventListener('click', () => {
      tab = button.dataset.stab;
      draw();
    }));
    const goReport = container.querySelector('#goReportBtn');
    if (goReport) goReport.addEventListener('click', () => { tab = 'report'; draw(); });
  };

  draw();
}
