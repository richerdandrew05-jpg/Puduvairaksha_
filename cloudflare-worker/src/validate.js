/* Server-side validation of a parking lot. Unknown simple fields are kept, never dropped. */
import { ApiError } from './http.js';

const VEHICLES = { heavy: 'heavy', '4w': '4W', '2w': '2W', both: 'both' };
const AVAILABILITY = ['open', 'available', 'filling_up', 'limited', 'full', 'closed', 'unknown_no_sensor'];
const STATUS = ['confirmed_operational', 'announced', 'awaiting_confirmation', 'pending_police_approval', 'closed', 'cancelled', 'disabled'];
const INTEGERS = { lot_no: [1, 9999], total_slots: [0, 1000000], available_slots: [0, 1000000], capacity_heavy: [0, 1000000], capacity_cars: [0, 1000000], capacity_2w: [0, 1000000] };
const COORDS = { lat: 90, entrance_lat: 90, lon: 180, entrance_lon: 180 };
const LINKS = ['qr_url', 'walking_url', 'driving_url', 'photo_source'];
const IMAGES = ['photo_url', 'map_url'];
// Set by the server or by the browser for its own use. Never stored from a request.
const NOT_STORED = new Set(['version', 'updated_at', 'updated_by', 'last_updated', 'is_stale']);

export const LOT_ID = /^[A-Za-z0-9_-]{1,40}$/;
const PHOTO_PATH = /^(?:https?:\/\/[^/]+\/)?(api\/photos\/[a-f0-9]{32})$/;
const DATA_IMAGE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
const MAX_IMAGE_CHARS = 1_500_000; // D1 rows are limited to 2 MB

const fail = (field, message) => { throw new ApiError(422, 'invalid_field', message, { field }); };

function safeLink(value) {
  if (/["'<>\s`\\]/.test(value)) return false;
  try { return ['https:', 'http:'].includes(new URL(value).protocol); } catch { return false; }
}

/* Returns the validated fields, plus any uploaded images to store separately. */
export function validateLot(input) {
  const lot = {};
  const uploads = [];
  for (const [key, value] of Object.entries(input)) {
    if (NOT_STORED.has(key) || key.startsWith('_')) continue;
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) fail(key, `Field name "${key.slice(0, 40)}" is not allowed.`);

    if (key === 'id') {
      if (!['string', 'number'].includes(typeof value) || !LOT_ID.test(String(value))) fail(key, 'Parking ID may use letters, numbers, - and _ only.');
      lot.id = value;
    } else if (key in INTEGERS) {
      const [min, max] = INTEGERS[key];
      if (!Number.isInteger(value) || value < min || value > max) fail(key, `${key} must be a whole number from ${min} to ${max}.`);
      lot[key] = value;
    } else if (key in COORDS) {
      if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > COORDS[key]) fail(key, `${key} is not a valid coordinate.`);
      lot[key] = value;
    } else if (key === 'vehicle_types') {
      const types = String(value).split(',').map((v) => VEHICLES[v.trim().toLowerCase()]);
      if (types.includes(undefined)) fail(key, 'Vehicle types must be heavy, 4W or 2W, separated by commas.');
      lot[key] = [...new Set(types)].join(',');
    } else if (key === 'availability_status') {
      if (!AVAILABILITY.includes(value)) fail(key, 'Unknown availability status.');
      lot[key] = value;
    } else if (key === 'status') {
      if (!STATUS.includes(value)) fail(key, 'Unknown verification status.');
      lot[key] = value;
    } else if (key === 'disabled') {
      if (typeof value !== 'boolean') fail(key, 'disabled must be true or false.');
      lot[key] = value;
    } else if (key === 'expires_at') {
      if (value !== '' && (typeof value !== 'string' || Number.isNaN(Date.parse(value)))) fail(key, 'Expiry must be a valid date and time.');
      lot[key] = value;
    } else if (LINKS.includes(key)) {
      if (typeof value !== 'string' || value.length > 2000 || (value && !safeLink(value))) fail(key, `${key} must be a full web address starting with https://.`);
      lot[key] = value;
    } else if (IMAGES.includes(key)) {
      if (typeof value !== 'string') fail(key, `${key} must be text.`);
      const stored = value.match(PHOTO_PATH);
      const uploaded = value.startsWith('data:') && value.length <= MAX_IMAGE_CHARS && value.match(DATA_IMAGE);
      if (stored) lot[key] = stored[1];
      else if (uploaded) uploads.push({ key, mime: uploaded[1], base64: uploaded[2] });
      else if (value.startsWith('data:')) fail(key, 'The photo must be a JPG, PNG or WebP image under about 1 MB.');
      else if (value === '' || (value.length <= 2000 && (/^assets\/(?!.*\.\.)[\w./-]+$/.test(value) || safeLink(value)))) lot[key] = value;
      else fail(key, `${key} must be an uploaded image or a full https:// address.`);
    } else if (key === 'name') {
      if (typeof value !== 'string' || !value.trim() || value.trim().length > 120) fail(key, 'Parking name is required (up to 120 characters).');
      lot[key] = value.trim();
    } else {
      if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) fail(key, `${key} must be a simple value.`);
      if (typeof value === 'string' && value.length > 1000) fail(key, `${key} is too long (up to 1,000 characters).`);
      lot[key] = value;
    }
  }
  return { lot, uploads };
}

/* Rules that need the whole record: run after an edit is merged over the stored lot. */
export function checkComplete(lot) {
  for (const key of ['name', 'lat', 'lon', 'lot_no', 'vehicle_types', 'total_slots', 'available_slots', 'availability_status', 'status']) {
    if (lot[key] === undefined || lot[key] === null || lot[key] === '') fail(key, `${key} is required.`);
  }
  if (lot.available_slots > lot.total_slots) fail('available_slots', 'Available slots cannot be more than total slots.');
}
