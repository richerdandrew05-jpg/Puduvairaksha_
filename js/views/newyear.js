/* New Year 2027 Traffic Arrangements Hub — Full Official Note Data */
import { escapeHtml } from '../api.js';

export function renderNewYear(container, ctx) {
  const {
    vehicle_passes = [],
    pass_entry_points = [],
    road_blockings = [],
    traffic_diversions = [],
    church_arrangements = [],
    green_corridors = [],
    pending_confirmations = [],
  } = ctx.data;

  let tab = 'overview';

  function draw() {
    let body = '';
    if (tab === 'overview') {
      body = `
        <div class="card" style="background:var(--navy);color:#fff;margin-bottom:16px">
          <div style="font-size:11px;letter-spacing:1.3px;color:var(--gold);font-weight:800">31 DEC 2026 (2:00 PM) – 1 JAN 2027 (9:00 AM) · PEDESTRIAN PARADISE</div>
          <h2 style="margin:4px 0 8px;color:#fff;font-family:var(--display)">White Town closes to vehicles at 2:00 PM (14:00 hrs) until 9:00 AM</h2>
          <p style="color:#D3E4F2;margin:0;font-size:14px">Per the 28 December official Puducherry Police press release, only vehicles with an official police pass may enter White Town from <strong>2:00 PM on 31 Dec to 9:00 AM on 1 Jan</strong>. Barricades block roads from <strong>Ambour Salai</strong>, <strong>Gingee Salai</strong>, <strong>S.V. Patel Salai</strong> &amp; <strong>Subbaiah Salai</strong>. All other vehicles go to the 10 marked parking lots.</p>
        </div>

        <h3 style="font-family:var(--display);color:var(--navy);margin:14px 0 8px">Four Vehicle Pass Types</h3>
        <div class="card-grid" style="grid-template-columns:repeat(auto-fit,minmax(210px,1fr));margin-bottom:16px">
          ${vehicle_passes.map((vp) => `
            <div class="card" style="border-left:8px solid ${escapeHtml(vp.hex)};padding:14px">
              <strong style="color:${escapeHtml(vp.hex)};font-size:16px">${escapeHtml(vp.color)} Pass</strong>
              <p style="margin:4px 0 0;font-size:13px">${escapeHtml(vp.who)}</p>
            </div>
          `).join('')}
        </div>

        <div class="card-grid-2" style="margin-bottom:16px">
          <section class="card">
            <h3>Day at a Glance (Timings)</h3>
            <div style="display:grid;gap:8px;font-size:13.5px">
              <div class="notice" style="margin:0"><strong>08:00 hrs</strong> — Skeletal duty &amp; 1st volunteer shift begin (NSS/NCC/CDVs).</div>
              <div class="notice notice-danger" style="margin:0"><strong>14:00 hrs (2:00 PM)</strong> — White Town closes to vehicles without a pass until <strong>09:00 hrs (9:00 AM) on 1 Jan</strong>.</div>
              <div class="notice notice-warn" style="margin:0"><strong>14:00 hrs onwards</strong> — Main duty &amp; 2nd volunteer shift (5 Zones, 10 Sectors).</div>
              <div class="notice" style="margin:0"><strong>22:00 hrs</strong> — 2nd volunteer shift ends. Main police duty continues.</div>
              <div class="notice notice-info" style="margin:0"><strong>1 Jan Morning</strong> — Traffic staff near temples, churches &amp; Sri Aurobindo Ashram.</div>
            </div>
          </section>

          <section class="card">
            <h3>Special Church Arrangements &amp; Patrols</h3>
            <ul style="padding-left:18px;font-size:13.5px;color:var(--ink-soft);margin:0 0 12px">
              ${church_arrangements.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
            </ul>
            <div class="notice notice-ok" style="margin:0">
              <strong>Traffic Bullet 1–10:</strong> 10 motorcycle patrol teams — 4 in Traffic (East), 2 each in North, South &amp; West with walkie-talkies.
            </div>
          </section>
        </div>

        <div class="btn-row">
          <a class="btn btn-primary" href="#/maps">🅿 10 Parking Lots</a>
          <a class="btn btn-gold" href="#/shuttles">⇄ 3 Shuttle Lines</a>
          <a class="btn btn-crimson" href="#/dos-donts">⚑ Do's &amp; Don'ts</a>
          <a class="btn btn-navy" href="tel:9489205029">☎ Help: 94892 05029</a>
        </div>
      `;
    } else if (tab === 'diversions') {
      body = `
        <div class="table-wrap" style="margin-bottom:16px">
          <table>
            <thead><tr><th>#</th><th>Junction</th><th>Diversion Rule</th></tr></thead>
            <tbody>
              ${traffic_diversions.map(([j, rule], i) => `
                <tr><td><strong>${i + 1}</strong></td><td><strong>${escapeHtml(j)}</strong></td><td>${escapeHtml(rule)}</td></tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        <div class="card" style="border-left:6px solid var(--ok)">
          <h3>3 Green Corridors to IGGGH&amp;PGI Hospital</h3>
          <div class="card-grid">
            ${green_corridors.map((g) => `<div class="notice notice-ok" style="margin:0"><strong>From ${escapeHtml(g.from)}</strong><br><small>${escapeHtml(g.route)}</small></div>`).join('')}
          </div>
        </div>
      `;
    } else if (tab === 'points') {
      body = `
        <div class="card-grid-2">
          <section class="card" style="border-top:5px solid var(--ok)">
            <h3>9 Entry / Exit Points (Pass Holders Only)</h3>
            <ol style="padding-left:20px;font-size:13.5px;color:var(--ink-soft);display:grid;gap:6px;margin:0">
              ${pass_entry_points.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}
            </ol>
          </section>
          <section class="card" style="border-top:5px solid var(--danger)">
            <h3>18 Road Blocking Points</h3>
            <ol style="padding-left:20px;font-size:13.5px;color:var(--ink-soft);display:grid;gap:6px;margin:0">
              ${road_blockings.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}
            </ol>
          </section>
        </div>
      `;
    } else {
      body = `
        <div class="notice notice-warn">
          <strong>From Puducherry Police — 9 Points Still to Confirm Before 31 December:</strong><br>
          Per the proposal rule, unconfirmed operational items remain explicitly flagged rather than presented as final orders.
        </div>
        <div class="card">
          <ol style="padding-left:20px;font-size:14px;color:var(--ink-soft);display:grid;gap:9px;margin:0">
            ${pending_confirmations.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          </ol>
        </div>
      `;
    }

    container.innerHTML = `
      <div class="page-wrap">
        <div class="page-header">
          <div>
            <div class="eyebrow">PUDUCHERRY POLICE OFFICIAL PRESS RELEASE · 28 DEC 2026</div>
            <h1>New Year 2027 Traffic Plan</h1>
            <p>White Town closure, 4 vehicle pass types, 13 diversions, 9 pass-holder gates, 18 blocked points, 4 churches, and 9 items awaiting final police sign-off.</p>
          </div>
          <a class="btn btn-danger" href="tel:112">☎ Call 112</a>
        </div>

        <div class="tabs">
          <button class="tab-btn ${tab === 'overview' ? 'active' : ''}" data-nytab="overview">Overview &amp; Passes</button>
          <button class="tab-btn ${tab === 'diversions' ? 'active' : ''}" data-nytab="diversions">13 Diversions</button>
          <button class="tab-btn ${tab === 'points' ? 'active' : ''}" data-nytab="points">9 Gates &amp; 18 Blocks</button>
          <button class="tab-btn ${tab === 'confirm' ? 'active' : ''}" data-nytab="confirm">Pending Confirmations (9)</button>
        </div>
        ${body}
      </div>
    `;

    container.querySelectorAll('[data-nytab]').forEach((b) =>
      b.addEventListener('click', () => { tab = b.dataset.nytab; draw(); })
    );
  }

  draw();
}
