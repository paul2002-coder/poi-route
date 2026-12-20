// Kleine Einstellungen und die Route (localStorage der WebView). Große Daten liegen in offline.js.
const K = { route: 'pr.route', set: 'pr.settings', view: 'pr.view', setup: 'pr.setup' };

function get(k) {
  try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : null; } catch { return null; }
}
function put(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; }
}

export const DEFAULTS = {
  tab: 'setup',     // zuletzt gewählter Menü-Tab
  online: false,    // WLAN/Daten nutzen: Karten und POIs live laden
  map: 'cyclosm',
  routeOn: true,    // Route sichtbar
  kmStep: 10,       // Kilometermarken (0 = aus)
  width: 2000,      // Setup: Bereich beidseits der Route (m)
  // Unterwegs
  cats: ['water', 'super', 'bakery'],
  mode: 'route',    // route | around
  radius: 500,      // Abstand zur Route (m)
  dir: 'fwd',       // fwd | back | both
  range: 20,        // km, 0 = ganze Route
  around: 2000,     // Umkreis (m)
  shown: false,     // POIs sollen angezeigt werden
};

export const loadSettings = () => ({ ...DEFAULTS, ...(get(K.set) || {}) });
export const saveSettings = (s) => put(K.set, s);

export function saveRoute(name, pts) {
  const flat = new Array(pts.length * 2);
  pts.forEach((p, i) => { flat[2 * i] = Math.round(p[0] * 1e5) / 1e5; flat[2 * i + 1] = Math.round(p[1] * 1e5) / 1e5; });
  return put(K.route, { name, flat });
}
export function loadRoute() {
  const r = get(K.route);
  if (!r || !Array.isArray(r.flat) || r.flat.length < 4) return null;
  const pts = [];
  for (let i = 0; i < r.flat.length; i += 2) pts.push([r.flat[i], r.flat[i + 1]]);
  return { name: r.name || '', pts };
}
export const clearRoute = () => localStorage.removeItem(K.route);

// Stand der Offline-Daten: {key (Route), w, pois, poisT, tiles, mb, tilesT, failed}
export const saveSetup = (m) => put(K.setup, m);
export const loadSetup = () => get(K.setup);
export const clearSetup = () => localStorage.removeItem(K.setup);

export const saveView = (v) => put(K.view, v);
export const loadView = () => get(K.view);
