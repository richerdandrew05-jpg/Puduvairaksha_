/* Free parking space for cars, bikes and buses separately.
 * Each lot has a capacity for each vehicle type. The free spaces are saved next to it as free_cars, free_2w
 * and free_heavy, and available_slots stays their sum. */
const TYPES = [
  { key: 'cars', capacity: 'capacity_cars', label: 'Cars' },
  { key: '2w', capacity: 'capacity_2w', label: 'Bikes' },
  { key: 'heavy', capacity: 'capacity_heavy', label: 'Buses' },
];
const count = (value) => Math.max(0, Math.round(Number(value) || 0));
const isCount = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;

/* The vehicle types of a lot, or [] when the capacities do not add up to the lot's total. */
export function vehicleTypes(pk) {
  const types = TYPES.map((t) => ({ ...t, total: count(pk?.[t.capacity]) })).filter((t) => t.total > 0);
  return types.reduce((sum, t) => sum + t.total, 0) === count(pk?.total_slots) ? types : [];
}

/* Free space for each type, or null when it is not known. An update that gave only one number for the whole
 * lot (the backup sheet, or the edit form) no longer matches the sum, so old values are never shown. */
export function vehicleSpace(pk) {
  const types = vehicleTypes(pk);
  if (!types.length || pk.unconfirmed || pk.availability_status === 'closed' || pk.status === 'closed') return null;
  const free = types.length === 1 ? [pk.available_slots] : types.map((t) => pk[`free_${t.key}`]);
  if (!free.every((n, i) => isCount(n, types[i].total))) return null;
  if (free.reduce((sum, n) => sum + n, 0) !== pk.available_slots) return null;
  if (pk.availability_status === 'full' && pk.available_slots > 0) return null;
  return types.map((t, i) => ({ ...t, free: free[i], pct: Math.round((free[i] / t.total) * 100) }));
}

/* Puts free percentages, such as { cars: 40, '2w': 75 }, into a lot record. */
export function setVehicleSpace(pk, percentages) {
  let available = 0;
  for (const t of vehicleTypes(pk)) {
    const free = Math.round((Math.max(0, Math.min(100, Number(percentages[t.key]) || 0)) / 100) * t.total);
    pk[`free_${t.key}`] = free;
    available += free;
  }
  pk.available_slots = available;
}

/* Same free percentage for every type. */
export function setAllVehicleSpace(pk, pct) {
  setVehicleSpace(pk, Object.fromEntries(TYPES.map((t) => [t.key, pct])));
}

/* Lots with the most free space for one vehicle type first. Lots without a separate number keep their place
 * by the overall percentage. */
export function sortByVehicle(lots, key, overallPct) {
  const rank = (pk) => vehicleSpace(pk)?.find((t) => t.key === key)?.pct ?? overallPct(pk);
  return [...lots].sort((a, b) => rank(b) - rank(a));
}

const colour = (pct) => (pct <= 20 ? '#C82333' : pct <= 45 ? '#B45309' : '#197A42');

export function vehicleSpaceHtml(pk) {
  const space = vehicleSpace(pk);
  if (!space) return '';
  return `<div class="slot-split">${space.map((t) => `
        <div class="slot-split-row">
          <b>${t.label}</b>
          <span class="slot-split-track"><i style="width:${t.pct}%;background:${colour(t.pct)}"></i></span>
          <strong style="color:${colour(t.pct)}">${t.free === 0 ? 'Full' : `${t.pct}% free`}</strong>
        </div>`).join('')}
      </div>`;
}
