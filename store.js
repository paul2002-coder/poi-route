// Lokale Speicherung (localStorage der WebView). Nichts verlässt das Gerät.
const K = { route: 'pr.route', pois: 'pr.pois', set: 'pr.settings', view: 'pr.view' };

function get(k) {
  try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : null; } catch { return null; }
}
function put(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; }
}

export const DEFAULTS = {
  map: 'cyclosm',
  cats: ['water', 'super', 'bakery'],
  mode: 'route',
  radius: 500,      // Abstand zur Route (m)
  dir: 'fwd',       // fwd | back | both
  range: 20,        // km, 0 = ganze Route
  around: 2000,     // Umkreis (m)
  tfKey: '',
  routeOn: true,    // Route sichtbar
  kmStep: 10,       // Kilometermarken (0 = aus)
  offZ: 16,         // Offline: höchste Zoomstufe
  offBuf: 1000,     // Offline: Breite beidseits der Route (m)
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

export const savePois = (list, meta) => put(K.pois, { list, meta });
export const loadPois = () => get(K.pois) || { list: [], meta: null };
export const clearPois = () => localStorage.removeItem(K.pois);

export const saveOffline = (m) => put('pr.offline', m);
export const loadOffline = () => get('pr.offline');
export const clearOffline = () => localStorage.removeItem('pr.offline');

export const saveView = (v) => put(K.view, v);
export const loadView = () => get(K.view);
