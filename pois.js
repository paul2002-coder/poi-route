// POI-Kategorien, Overpass-Abfrage und Zuordnung. Kein DOM.
// filters: [OSM-Schlüssel, [erlaubte Werte], optional [Zusatzschlüssel, Zusatzwert]]
export const GROUPS = [
  ['food', 'Versorgung'],
  ['rest', 'Pause & Freizeit'],
  ['sleep', 'Übernachten'],
  ['transit', 'Verkehr'],
  ['bike', 'Rad'],
  ['water', 'Wasser (Paddeln)'],
];

export const CATS = [
  // Versorgung
  { id: 'water', g: 'food', label: 'Trinkwasser', emoji: '💧', color: '#1e88e5', filters: [['amenity', ['drinking_water']]] },
  { id: 'super', g: 'food', label: 'Supermarkt', emoji: '🛒', color: '#43a047', filters: [['shop', ['supermarket', 'convenience']]] },
  { id: 'bakery', g: 'food', label: 'Bäcker', emoji: '🥖', color: '#f9a825', filters: [['shop', ['bakery']]] },
  { id: 'farm', g: 'food', label: 'Hofladen', emoji: '🧺', color: '#7cb342', filters: [['shop', ['farm']]] },
  { id: 'kiosk', g: 'food', label: 'Kiosk', emoji: '🏪', color: '#fb8c00', filters: [['shop', ['kiosk']]] },
  { id: 'ice', g: 'food', label: 'Eisdiele', emoji: '🍦', color: '#ec407a', filters: [['amenity', ['ice_cream']]] },
  { id: 'cafe', g: 'food', label: 'Café', emoji: '☕', color: '#8d6e63', filters: [['amenity', ['cafe']]] },
  { id: 'food', g: 'food', label: 'Restaurant', emoji: '🍽️', color: '#ef6c00', filters: [['amenity', ['restaurant', 'fast_food', 'biergarten', 'pub']]] },
  { id: 'pharmacy', g: 'food', label: 'Apotheke', emoji: '💊', color: '#d81b60', filters: [['amenity', ['pharmacy']]] },
  { id: 'atm', g: 'food', label: 'Geldautomat', emoji: '💶', color: '#455a64', filters: [['amenity', ['atm']]] },
  { id: 'fuel', g: 'food', label: 'Tankstelle', emoji: '⛽', color: '#c62828', filters: [['amenity', ['fuel']]] },
  // Pause & Freizeit
  { id: 'picnic', g: 'rest', label: 'Rastplatz', emoji: '🧺', color: '#689f38', filters: [['tourism', ['picnic_site']]] },
  { id: 'table', g: 'rest', label: 'Picknicktisch', emoji: '🪑', color: '#8d6e63', filters: [['leisure', ['picnic_table']]] },
  { id: 'shelter', g: 'rest', label: 'Schutzhütte', emoji: '🛖', color: '#6d4c41', filters: [['amenity', ['shelter']], ['tourism', ['alpine_hut', 'wilderness_hut']]] },
  { id: 'view', g: 'rest', label: 'Aussicht', emoji: '🌄', color: '#00897b', filters: [['tourism', ['viewpoint']]] },
  { id: 'bath', g: 'rest', label: 'Badestelle', emoji: '🏊', color: '#0288d1', filters: [['leisure', ['bathing_place', 'swimming_area']]] },
  { id: 'shower', g: 'rest', label: 'Dusche', emoji: '🚿', color: '#039be5', filters: [['amenity', ['shower']]] },
  { id: 'toilet', g: 'rest', label: 'Toilette', emoji: '🚻', color: '#757575', filters: [['amenity', ['toilets']]] },
  { id: 'sight', g: 'rest', label: 'Sehenswürdigkeit', emoji: '🏰', color: '#8e24aa', filters: [['tourism', ['attraction']], ['historic', ['castle', 'ruins', 'fort', 'monument']]] },
  { id: 'peak', g: 'rest', label: 'Gipfel', emoji: '⛰️', color: '#5d4037', filters: [['natural', ['peak']]] },
  // Übernachten
  { id: 'lodging', g: 'sleep', label: 'Unterkunft', emoji: '🛏️', color: '#3949ab', filters: [['tourism', ['hotel', 'hostel', 'guest_house', 'apartment', 'motel', 'chalet']]] },
  { id: 'camp', g: 'sleep', label: 'Camping', emoji: '⛺', color: '#2e7d32', filters: [['tourism', ['camp_site', 'caravan_site']]] },
  // Verkehr
  { id: 'station', g: 'transit', label: 'Bahnhof / Haltepunkt', emoji: '🚉', color: '#5e35b1', filters: [['railway', ['station', 'halt']]] },
  { id: 'tram', g: 'transit', label: 'Tram-Haltestelle', emoji: '🚊', color: '#7e57c2', filters: [['railway', ['tram_stop']]] },
  { id: 'bus', g: 'transit', label: 'Bushaltestelle', emoji: '🚌', color: '#3949ab', filters: [['highway', ['bus_stop']]] },
  // Rad
  { id: 'bikeshop', g: 'bike', label: 'Fahrrad-Service', emoji: '🔧', color: '#546e7a', filters: [['shop', ['bicycle']], ['amenity', ['bicycle_repair_station']]] },
  { id: 'charge', g: 'bike', label: 'E-Bike-Ladestation', emoji: '🔌', color: '#00acc1', filters: [['amenity', ['charging_station'], ['bicycle', 'yes']]] },
  // Wasser
  { id: 'putin', g: 'water', label: 'Einsetzen / Aussteigen', emoji: '🛶', color: '#0277bd', filters: [['canoe', ['put_in', 'egress', 'put_in;egress']], ['waterway', ['access_point']]] },
  { id: 'slip', g: 'water', label: 'Slipanlage', emoji: '🛥️', color: '#01579b', filters: [['leisure', ['slipway']]] },
  { id: 'lock', g: 'water', label: 'Schleuse', emoji: '🚪', color: '#006064', filters: [['waterway', ['lock_gate']], ['lock', ['yes']]] },
  { id: 'weir', g: 'water', label: 'Wehr / Staustufe (Gefahr)', emoji: '⚠️', color: '#d32f2f', filters: [['waterway', ['weir', 'dam', 'waterfall']]] },
  { id: 'portage', g: 'water', label: 'Umtragestelle', emoji: '🎒', color: '#ef6c00', filters: [['canoe', ['portage']], ['waterway', ['portage']]] },
  { id: 'marina', g: 'water', label: 'Hafen / Marina', emoji: '⚓', color: '#1565c0', filters: [['leisure', ['marina']]] },
  { id: 'boatrent', g: 'water', label: 'Bootsverleih', emoji: '🚣', color: '#0097a7', filters: [['amenity', ['boat_rental']]] },
];
export const CAT_BY_ID = Object.fromEntries(CATS.map((c) => [c.id, c]));

const r5 = (x) => (Math.round(x * 1e5) / 1e5).toString();

// "around"-Bedingung für eine Linie (Radius in m) oder einen Punkt
export function aroundLine(radius, pts) {
  const flat = [];
  for (const p of pts) flat.push(r5(p[1]), r5(p[0]));
  return `around:${Math.round(radius)},${flat.join(',')}`;
}
export function aroundPoint(radius, lat, lon) {
  return `around:${Math.round(radius)},${r5(lat)},${r5(lon)}`;
}

const cond = (k, vals) => `["${k}"${vals.length === 1 ? `="${vals[0]}"` : `~"^(${vals.join('|')})$"`}]`;

// Alle gewählten Kategorien in wenigen Anweisungen (eine je OSM-Schlüssel; Filter mit Zusatzbedingung einzeln)
export function buildQuery(catIds, around, timeout = 30) {
  const byKey = new Map();
  const extra = [];
  for (const id of catIds) {
    const c = CAT_BY_ID[id];
    if (!c) continue;
    for (const [k, vals, x] of c.filters) {
      if (x) { extra.push(`nwr(${around})${cond(k, vals)}${cond(x[0], [x[1]])};`); continue; }
      if (!byKey.has(k)) byKey.set(k, new Set());
      vals.forEach((v) => byKey.get(k).add(v));
    }
  }
  const stmts = [];
  for (const [k, set] of byKey) stmts.push(`nwr(${around})${cond(k, [...set])};`);
  return `[out:json][timeout:${timeout}];(${stmts.join('')}${extra.join('')});out center tags;`;
}

export function classify(tags) {
  for (const c of CATS) {
    for (const [k, vals, x] of c.filters) {
      if (tags[k] && vals.includes(tags[k]) && (!x || tags[x[0]] === x[1])) return c.id;
    }
  }
  return null;
}

const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];

export async function overpass(query, signal, fetchFn = fetch) {
  let lastErr = null;
  for (const url of ENDPOINTS) {
    try {
      const res = await fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query),
        signal,
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (json.remark && /runtime error|timed out|out of memory/i.test(json.remark)) throw new Error('Server überlastet');
      return json.elements || [];
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      lastErr = e;
    }
  }
  throw lastErr || new Error('Keine Verbindung');
}

// Overpass-Element -> kompaktes POI-Objekt (nur Nötiges speichern)
export function elementToPoi(el) {
  const tags = el.tags || {};
  const cat = classify(tags);
  if (!cat) return null;
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  if (lat == null || lon == null) return null;
  const poi = { id: el.type[0] + el.id, la: lat, lo: lon, c: cat };
  if (tags.name) poi.n = tags.name.slice(0, 80);
  if (tags.opening_hours) poi.o = tags.opening_hours.slice(0, 120);
  return poi;
}
