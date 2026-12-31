/* "Last updated" times for parking.
 * A separate file, so a phone holding an older saved store.js can never miss these functions. */
import { escapeHtml } from './api.js';

/* "6:29 pm", or "30 Dec, 6:29 pm" when it was not today. India time. */
export function formatUpdateTime(iso) {
  const day = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return new Date(iso).toLocaleString('en-IN', {
    hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
    ...(day(iso) === day(Date.now()) ? {} : { day: 'numeric', month: 'short' }),
  });
}

/* "5 minutes ago" in the visitor's language */
export function timeAgo(iso) {
  const min = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000));
  const f = new Intl.RelativeTimeFormat(document.documentElement.lang || 'en', { numeric: 'always' });
  if (min < 1) {
    const now = new Intl.RelativeTimeFormat(document.documentElement.lang || 'en', { numeric: 'auto' }).format(0, 'second');
    return now === 'now' ? 'just now' : now;
  }
  if (min < 60) return f.format(-min, 'minute');
  return min < 48 * 60 ? f.format(-Math.floor(min / 60), 'hour') : f.format(-Math.floor(min / 1440), 'day');
}

/* The part in brackets is kept current by refreshTimesAgo(). */
export function updateTimeHtml(iso) {
  return `<span data-no-translate><b>${escapeHtml(formatUpdateTime(iso))}</b> (<span data-ago="${escapeHtml(iso)}" aria-hidden="true">${escapeHtml(timeAgo(iso))}</span>)</span>`;
}
export function refreshTimesAgo() {
  document.querySelectorAll('[data-ago]').forEach((el) => {
    const text = timeAgo(el.dataset.ago);
    if (el.textContent !== text) el.textContent = text;
  });
}
