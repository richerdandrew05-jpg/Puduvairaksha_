/* "I parked here": remembers the lot on this phone only. Nothing is sent anywhere. */
const KEY = 'rc_parked';

export function getParked() {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}

export function setParked(lot) {
  try {
    if (lot) localStorage.setItem(KEY, JSON.stringify({ name: lot.name, lot_no: lot.lot_no, at: Date.now() }));
    else localStorage.removeItem(KEY);
  } catch { /* storage blocked: feature is optional */ }
}

export function directionsUrl(p, mode = 'driving') {
  if (!p) return '#';
  if (mode === 'walking') {
    if (p.walking_url) return p.walking_url;
    return `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=walking`;
  }
  if (p.driving_url) return p.driving_url;
  const dLat = p.entrance_lat ?? p.lat;
  const dLon = p.entrance_lon ?? p.lon;
  return `https://www.google.com/maps/dir/?api=1&destination=${dLat},${dLon}&travelmode=driving`;
}

export function qrUrl(p) {
  if (!p) return '#';
  return p.qr_url || directionsUrl(p, 'driving');
}
