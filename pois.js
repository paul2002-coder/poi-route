// POI-Kategorien, Overpass-Abfrage und Zuordnung. Kein DOM.
// filters: [OSM-Schlüssel, [erlaubte Werte]]
export const CATS = [
  { id: 'water', label: 'Trinkwasser', emoji: '💧', color: '#1e88e5', filters: [['amenity', ['drinking_water']]] },
  { id: 'super', label: 'Supermarkt', emoji: '🛒', color: '#43a047', filters: [['shop', ['supermarket', 'convenience']]] },
  { id: 'bakery', label: 'Bäcker', emoji: '🥖', color: '#f9a825', filters: [['shop', ['bakery']]] },
  { id: 'cafe', label: 'Café', emoji: '☕', color: '#8d6e63', filters: [['amenity', ['cafe']]] },
  { id: 'food', label: 'Restaurant', emoji: '🍽️', color: '#ef6c00', filters: [['amenity', ['restaurant', 'fast_food', 'biergarten', 'pub']]] },
  { id: 'station', label: 'Bahnhof', emoji: '🚉', color: '#5e35b1', filters: [['railway', ['station', 'halt']]] },
  { id: 'lodging', label: 'Unterkunft', emoji: '🛏️', color: '#3949ab', filters: [['tourism', ['hotel', 'hostel', 'guest_house', 'apartment', 'motel', 'chalet']]] },
  { id: 'camp', label: 'Camping', emoji: '⛺', color: '#2e7d32', filters: [['tourism', ['camp_site', 'caravan_site']]] },
  { id: 'shelter', label: 'Schutzhütte', emoji: '🛖', color: '#6d4c41', filters: [['amenity', ['shelter']], ['tourism', ['alpine_hut', 'wilderness_hut']]] },
  { id: 'view', label: 'Aussicht', emoji: '🌄', color: '#00897b', filters: [['tourism', ['viewpoint']]] },
  { id: 'bike', label: 'Fahrrad-Service', emoji: '🔧', color: '#546e7a', filters: [['shop', ['bicycle']], ['amenity', ['bicycle_repair_station']]] },
  { id: 'toilet', label: 'Toilette', emoji: '🚻', color: '#757575', filters: [['amenity', ['toilets']]] },
  { id: 'fuel', label: 'Tankstelle', emoji: '⛽', color: '#c62828', filters: [['amenity', ['fuel']]] },
  { id: 'pharmacy', label: 'Apotheke', emoji: '💊', color: '#d81b60', filters: [['amenity', ['pharmacy']]] },
  { id: 'atm', label: 'Geldautomat', emoji: '💶', color: '#455a64', filters: [['amenity', ['atm']]] },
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

// Alle gewählten Kategorien in wenigen Anweisungen (eine je OSM-Schlüssel)
export function buildQuery(catIds, around) {
  const byKey = new Map();
  for (const id of catIds) {
    const c = CAT_BY_ID[id];
    if (!c) continue;
    for (const [k, vals] of c.filters) {
      if (!byKey.has(k)) byKey.set(k, new Set());
      vals.forEach((v) => byKey.get(k).add(v));
    }
  }
  const stmts = [];
  for (const [k, set] of byKey) {
    const vals = [...set];
    const cond = vals.length === 1 ? `="${vals[0]}"` : `~"^(${vals.join('|')})$"`;
    stmts.push(`nwr(${around})["${k}"${cond}];`);
  }
  return `[out:json][timeout:30];(${stmts.join('')});out center tags;`;
}

export function classify(tags) {
  for (const c of CATS) {
    for (const [k, vals] of c.filters) {
      if (tags[k] && vals.includes(tags[k])) return c.id;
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
