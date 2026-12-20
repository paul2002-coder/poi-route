import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { App as CapApp } from '@capacitor/app';
import * as geo from './geo.js';
import { CATS, GROUPS, CAT_BY_ID, buildQuery, aroundLine, aroundPoint, overpass, elementToPoi } from './pois.js';
import * as off from './offline.js';
import * as store from './store.js';

const maplibregl = window.maplibregl;
const $ = (id) => document.getElementById(id);
const native = Capacitor.isNativePlatform();

// ---------- Zustand ----------
const S = store.loadSettings();
let route = null;          // {name, pts, cum, total}
let pois = new Map();      // id -> poi
let poiMeta = null;
let loc = null;            // {lat, lon, acc, t}
let locPromise = null;
let searchCtl = null;

// ---------- Karten ----------
// Alle Kachelquellen laufen über das Protokoll "tc://": erst Offline-Cache, sonst Netz.
maplibregl.addProtocol('tc', off.tcLoad);
const MAPS = [
  { id: 'cyclosm', name: 'CyclOSM (Rad)', srcs: ['cyclosm'] },
  { id: 'topo', name: 'OpenTopoMap (Wandern)', srcs: ['topo'] },
  { id: 'osm', name: 'OpenStreetMap', srcs: ['osm'] },
  { id: 'water', name: 'Wasser (OSM + OpenSeaMap)', srcs: ['osm', 'seamark'] },
  { id: 'sat', name: 'Satellit (Sentinel-2)', srcs: ['sat'] },
];
const tfSrc = () => ({ tiles: [`https://tile.thunderforest.com/cycle/{z}/{x}/{y}.png?apikey=${encodeURIComponent(S.tfKey)}`], max: 20, kb: 25 });
const activeMaps = () => (S.tfKey ? [...MAPS, { id: 'tf', name: 'OpenCycleMap', srcs: ['tf'] }] : MAPS);
const srcDef = (k) => (k === 'tf' ? tfSrc() : off.SRC[k]);
if (!activeMaps().some((m) => m.id === S.map)) S.map = 'cyclosm';
S.cats = S.cats.filter((id) => CAT_BY_ID[id]);

// Welche Kachel-Ebenen sind für die gewählte Karte sichtbar?
const layerOn = (key, mapId) => {
  const m = activeMaps().find((x) => x.id === mapId);
  return !!m && m.srcs.includes(key);
};
const rasterSrc = (k) => ({ type: 'raster', tiles: srcDef(k).tiles.map((u) => 'tc://' + u), tileSize: 256, maxzoom: srcDef(k).max });
const rasterLayer = (k) => ({
  id: 'map-' + k, type: 'raster', source: 'src-' + k,
  layout: { visibility: layerOn(k, S.map) ? 'visible' : 'none' },
  paint: { 'raster-fade-duration': 0 },
});

function buildStyle() {
  const sources = {}, layers = [{ id: 'bg', type: 'background', paint: { 'background-color': '#e8e8e8' } }];
  for (const k of ['cyclosm', 'topo', 'osm', 'sat', 'seamark', ...(S.tfKey ? ['tf'] : [])]) {
    sources['src-' + k] = rasterSrc(k);
    layers.push(rasterLayer(k));
  }
  return { version: 8, sources, layers };
}

// ---------- Karte ----------
const savedView = store.loadView();
const savedRoute = store.loadRoute();
const map = new maplibregl.Map({
  container: 'map',
  style: buildStyle(),
  center: savedView ? savedView.c : [10.5, 51.1],
  zoom: savedView ? savedView.z : 5.5,
  bearing: savedView ? savedView.b || 0 : 0,
  attributionControl: false,
  pitchWithRotate: false,
  touchPitch: false,
  maxPitch: 0,
  maxZoom: 19.5,
  pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
  fadeDuration: 0,
});
const EMPTY = { type: 'FeatureCollection', features: [] };
if (location.hash === '#test') window.__map = map; // nur für automatische Tests

function makeIcon(cat) {
  const s = 30, r = 2;
  const c = document.createElement('canvas');
  c.width = c.height = s * r;
  const x = c.getContext('2d');
  x.scale(r, r);
  x.beginPath(); x.arc(s / 2, s / 2, s / 2 - 1.5, 0, Math.PI * 2);
  x.fillStyle = cat.color; x.fill();
  x.lineWidth = 2; x.strokeStyle = '#fff'; x.stroke();
  x.font = '15px system-ui, "Noto Color Emoji", sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(cat.emoji, s / 2, s / 2 + 1);
  return x.getImageData(0, 0, s * r, s * r);
}

function makeKmIcon(text) {
  const r = 2, h = 18;
  const m = document.createElement('canvas').getContext('2d');
  m.font = 'bold 11px system-ui, sans-serif';
  const w = Math.ceil(m.measureText(text).width) + 12;
  const c = document.createElement('canvas');
  c.width = w * r; c.height = h * r;
  const x = c.getContext('2d');
  x.scale(r, r);
  x.beginPath();
  if (x.roundRect) x.roundRect(1, 1, w - 2, h - 2, 6); else x.rect(1, 1, w - 2, h - 2);
  x.fillStyle = '#fff'; x.fill();
  x.lineWidth = 1.6; x.strokeStyle = '#e4007c'; x.stroke();
  x.fillStyle = '#111'; x.font = 'bold 11px system-ui, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, w / 2, h / 2 + 0.5);
  return x.getImageData(0, 0, w * r, h * r);
}

map.on('load', () => {
  map.addSource('route', { type: 'geojson', data: EMPTY, tolerance: 0.4 });
  map.addLayer({
    id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 5, 12, 9, 18, 14] },
  });
  map.addLayer({
    id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#e4007c', 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 2.5, 12, 5, 18, 8] },
  });
  map.addSource('km', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'km', type: 'symbol', source: 'km', minzoom: 7,
    layout: { 'icon-image': ['get', 'n'], 'icon-allow-overlap': false, 'icon-padding': 8 },
  });
  for (const c of CATS) map.addImage('poi-' + c.id, makeIcon(c), { pixelRatio: 2 });
  map.addSource('pois', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'pois', type: 'symbol', source: 'pois',
    layout: { 'icon-image': ['concat', 'poi-', ['get', 'c']], 'icon-allow-overlap': true, 'icon-ignore-placement': true },
  });
  map.addSource('me', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'me-halo', type: 'circle', source: 'me', paint: { 'circle-radius': 10, 'circle-color': '#fff' } });
  map.addLayer({ id: 'me-dot', type: 'circle', source: 'me', paint: { 'circle-radius': 6.5, 'circle-color': '#1a73e8' } });

  if (savedRoute) setRoute(savedRoute.name, savedRoute.pts, !savedView);
  const saved = store.loadPois();
  setPois(saved.list.filter((p) => CAT_BY_ID[p.c]), saved.meta, false);
  applyRouteVisibility();
  buildMenu();
  updateScale();
  coldStartLocate();
});

map.on('error', () => {});

map.on('click', 'pois', (e) => {
  const f = e.features && e.features[0];
  const p = f && pois.get(f.properties.id);
  if (p) showPopup(p);
});
map.on('mouseenter', 'pois', () => { map.getCanvas().style.cursor = 'pointer'; });
map.on('mouseleave', 'pois', () => { map.getCanvas().style.cursor = ''; });

// ---------- Kompass & Maßstab ----------
map.on('rotate', () => { $('needle').style.transform = `rotate(${-map.getBearing()}deg)`; });
$('compass').onclick = () => map.easeTo({ bearing: 0, duration: 300 });

function updateScale() {
  const c = map.getCenter();
  const mpp = (40075016.686 * Math.cos(c.lat * Math.PI / 180)) / (512 * 2 ** map.getZoom());
  const target = mpp * 100;
  const pow = 10 ** Math.floor(Math.log10(target));
  const nice = [5, 2, 1].map((k) => k * pow).find((v) => v <= target) || pow;
  $('scale-bar').style.width = Math.round(nice / mpp) + 'px';
  $('scale-text').textContent = nice >= 1000 ? nice / 1000 + ' km' : nice + ' m';
}
map.on('zoom', updateScale);
map.on('moveend', updateScale);

let saveT = 0;
const saveView = () => { const c = map.getCenter(); store.saveView({ c: [c.lng, c.lat], z: map.getZoom(), b: map.getBearing() }); };
map.on('moveend', () => { clearTimeout(saveT); saveT = setTimeout(saveView, 600); });

// ---------- Hinweise ----------
let toastT = 0;
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT);
  if (ms) toastT = setTimeout(() => { t.hidden = true; }, ms);
}
const hideToast = () => { clearTimeout(toastT); $('toast').hidden = true; };

const nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const fmtDist = (m) => (m < 1000 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : nf.format(m / 1000) + ' km');

// ---------- Standort ----------
function setLoc(p) {
  loc = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, t: Date.now() };
  const src = map.getSource('me');
  if (src) src.setData({ type: 'Feature', geometry: { type: 'Point', coordinates: [loc.lon, loc.lat] }, properties: {} });
}

function locate(timeout = 12000) {
  if (locPromise) return locPromise;
  locPromise = (async () => {
    try {
      if (native) {
        let p = await Geolocation.checkPermissions();
        if (p.location !== 'granted' && p.coarseLocation !== 'granted') p = await Geolocation.requestPermissions({ permissions: ['location'] });
        if (p.location !== 'granted' && p.coarseLocation !== 'granted') return null;
      }
      const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout, maximumAge: 15000 });
      setLoc(pos);
      return loc;
    } catch {
      return null;
    } finally {
      locPromise = null;
    }
  })();
  return locPromise;
}

async function coldStartLocate() {
  const p = await locate(15000);
  if (p) map.jumpTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), savedView ? 12 : 13) });
  else toast('Standort nicht verfügbar');
}

$('btn-locate').onclick = async () => {
  const p = await locate(12000);
  if (p) map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 14), duration: 500 });
  else toast('Standort nicht verfügbar');
};

// Zurück in den Vordergrund: Standort-Punkt aktualisieren (Kamera bleibt, wo sie ist)
function onActive() { if (!loc || Date.now() - loc.t > 5000) locate(10000); }
function onInactive() { clearTimeout(saveT); saveView(); }
if (native) {
  CapApp.addListener('appStateChange', ({ isActive }) => (isActive ? onActive() : onInactive()));
} else {
  document.addEventListener('visibilitychange', () => (document.hidden ? onInactive() : onActive()));
}

// ---------- Route ----------
function setRoute(name, pts, fit) {
  const cum = geo.cumulative(pts);
  route = { name, pts, cum, total: cum[cum.length - 1] };
  map.getSource('route').setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: pts }, properties: {} });
  renderRouteInfo();
  renderKm();
  updateOffEstimate();
  if (fit) fitRoute(false);
}
function clearRoute() {
  route = null;
  map.getSource('route').setData(EMPTY);
  store.clearRoute();
  renderRouteInfo();
  renderKm();
  updateOffEstimate();
}
function fitRoute(animate = true) {
  if (!route) return;
  map.fitBounds(geo.bounds(route.pts), { padding: { top: 70, bottom: 90, left: 40, right: 40 }, maxZoom: 16, duration: animate ? 600 : 0, bearing: 0 });
}
function renderRouteInfo() {
  $('route-info').textContent = route ? `${route.name || 'Route'} · ${nf.format(route.total / 1000)} km` : 'Keine Route geladen';
}

$('btn-gpx').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const g = geo.parseGpx(await f.text());
    if (g.pts.length < 2) { toast('Keine Route in der Datei gefunden', 3500); return; }
    const pts = geo.simplify(g.pts, 3);
    const name = g.name || f.name.replace(/\.gpx$/i, '');
    if (!store.saveRoute(name, pts)) toast('Route zu groß zum Speichern – gilt nur bis zum Beenden', 4000);
    S.routeOn = true; store.saveSettings(S); applyRouteVisibility();
    setRoute(name, pts, true);
    closeSheet();
  } catch {
    toast('Datei konnte nicht gelesen werden', 3500);
  }
};
$('btn-fit').onclick = () => { if (route) { closeSheet(); fitRoute(); } else toast('Keine Route geladen'); };
$('btn-del-route').onclick = () => { if (route) { clearRoute(); toast('Route gelöscht'); } };

// ---------- Kilometermarken & Route ein/aus ----------
let kmNames = new Set();
function renderKm() {
  const src = map.getSource('km');
  if (!src) return;
  for (const n of kmNames) if (map.hasImage(n)) map.removeImage(n);
  kmNames = new Set();
  if (!route || !S.kmStep) { src.setData(EMPTY); return; }
  let step = S.kmStep;
  while (route.total / 1000 / step > 250) step *= 2;
  const feats = [];
  for (let km = step; km * 1000 < route.total; km += step) {
    const name = 'km-' + km;
    map.addImage(name, makeKmIcon(String(km)), { pixelRatio: 2 });
    kmNames.add(name);
    feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: geo.pointAt(route.pts, route.cum, km * 1000) }, properties: { n: name } });
  }
  src.setData({ type: 'FeatureCollection', features: feats });
}

function applyRouteVisibility() {
  const v = S.routeOn ? 'visible' : 'none';
  for (const id of ['route-casing', 'route-line', 'km']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', v);
  $('btn-route').classList.toggle('off', !S.routeOn);
}
$('btn-route').onclick = () => {
  if (!route) { toast('Keine Route geladen'); return; }
  S.routeOn = !S.routeOn; store.saveSettings(S); applyRouteVisibility();
};

// ---------- POIs ----------
function setPois(list, meta, persist = true) {
  pois = new Map(list.map((p) => [p.id, p]));
  poiMeta = meta;
  map.getSource('pois').setData({
    type: 'FeatureCollection',
    features: list.map((p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lo, p.la] }, properties: { id: p.id, c: p.c } })),
  });
  if (persist) { if (list.length) store.savePois(list, meta); else store.clearPois(); }
  $('poi-info').textContent = list.length ? `${list.length} POIs angezeigt${meta ? ' · ' + meta : ''}` : '';
}

let popup = null;
function showPopup(p) {
  const cat = CAT_BY_ID[p.c];
  const box = document.createElement('div');
  const add = (tag, text) => { const el = document.createElement(tag); el.textContent = text; box.appendChild(el); };
  add('b', p.n || cat.label);
  if (p.n) add('span', cat.label);
  if (p.s != null && route) {
    let line = `${fmtDist(p.d)} neben der Route · km ${nf.format(p.s / 1000)}`;
    if (loc) {
      const ds = p.s - geo.project(route.pts, route.cum, [loc.lon, loc.lat]).s;
      line += ` · ${fmtDist(Math.abs(ds))} ${ds >= 0 ? 'voraus' : 'zurück'}`;
    }
    add('span', line);
  } else if (loc) {
    add('span', `${fmtDist(geo.dist([loc.lon, loc.lat], [p.lo, p.la]))} Luftlinie`);
  } else if (p.d != null) {
    add('span', `${fmtDist(p.d)} vom Suchpunkt`);
  }
  if (p.o) add('span', 'Öffnungszeiten: ' + p.o);
  if (popup) popup.remove();
  popup = new maplibregl.Popup({ closeButton: false, offset: 18, maxWidth: '260px' }).setLngLat([p.lo, p.la]).setDOMContent(box).addTo(map);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function searchRoute(catIds, signal) {
  if (!route) throw new Error('Keine Route geladen');
  toast('Standort wird bestimmt …', 0);
  const here = (await locate(8000)) || loc;
  const total = route.total;
  const span = S.range ? S.range * 1000 : total;
  let s0 = 0, sA = 0, sB = Math.min(total, span);
  if (here) {
    s0 = geo.project(route.pts, route.cum, [here.lon, here.lat]).s;
    sA = S.dir === 'fwd' ? s0 : Math.max(0, s0 - span);
    sB = S.dir === 'back' ? s0 : Math.min(total, s0 + span);
  } else {
    toast('Kein Standort – Suche ab Routenstart', 2500);
    await sleep(1200);
  }
  const part = geo.sliceRoute(route.pts, route.cum, sA, sB);
  const simp = geo.simplify(part, Math.min(30, S.radius * 0.15));
  const chunks = geo.chunkLine(simp, 15000, 120);
  const i0 = geo.segIndex(route.cum, sA);
  const i1 = Math.min(route.pts.length - 1, geo.segIndex(route.cum, sB) + 1);
  const found = new Map();
  for (let k = 0; k < chunks.length; k++) {
    toast(chunks.length > 1 ? `Suche ${k + 1}/${chunks.length} …` : 'Suche …', 0);
    const els = await overpass(buildQuery(catIds, aroundLine(S.radius, chunks[k])), signal);
    for (const el of els) {
      const p = elementToPoi(el);
      if (!p || found.has(p.id)) continue;
      const pr = geo.project(route.pts, route.cum, [p.lo, p.la], i0, i1);
      if (pr.d > S.radius * 1.05) continue;
      p.d = Math.round(pr.d); p.s = Math.round(pr.s);
      found.set(p.id, p);
    }
    if (k < chunks.length - 1) await sleep(300);
  }
  const dirTxt = { fwd: 'voraus', back: 'zurück', both: 'beide Richtungen' }[S.dir];
  return {
    list: [...found.values()].sort((a, b) => a.s - b.s),
    meta: `Route, ${fmtDist(S.radius)}, ${here ? dirTxt + ', ' : ''}${S.range ? S.range + ' km' : 'ganze Route'}`,
  };
}

async function searchAround(catIds, signal) {
  toast('Standort wird bestimmt …', 0);
  const here = (await locate(10000)) || loc;
  if (!here) throw new Error('Standort nicht verfügbar');
  toast('Suche …', 0);
  const els = await overpass(buildQuery(catIds, aroundPoint(S.around, here.lat, here.lon)), signal);
  const found = new Map();
  for (const el of els) {
    const p = elementToPoi(el);
    if (!p || found.has(p.id)) continue;
    p.d = Math.round(geo.dist([here.lon, here.lat], [p.lo, p.la]));
    if (p.d > S.around * 1.02) continue;
    found.set(p.id, p);
  }
  return { list: [...found.values()].sort((a, b) => a.d - b.d), meta: `Umkreis ${fmtDist(S.around)}` };
}

async function runSearch() {
  if (!S.cats.length) { toast('Keine Kategorie gewählt'); return; }
  if (S.mode === 'route' && !route) { toast('Erst eine Route laden'); return; }
  if (searchCtl) searchCtl.abort();
  const ctl = (searchCtl = new AbortController());
  closeSheet();
  if (popup) popup.remove();
  try {
    const r = S.mode === 'route' ? await searchRoute(S.cats, ctl.signal) : await searchAround(S.cats, ctl.signal);
    if (ctl.signal.aborted) return;
    setPois(r.list, r.meta);
    toast(r.list.length ? `${r.list.length} POIs gefunden` : 'Keine POIs gefunden');
  } catch (e) {
    if (e.name === 'AbortError') return;
    toast('Suche fehlgeschlagen: ' + (e.message || 'Fehler'), 4000);
  } finally {
    if (searchCtl === ctl) searchCtl = null;
  }
}
$('btn-search').onclick = runSearch;
$('btn-clear-pois').onclick = () => { if (popup) popup.remove(); setPois([], null); toast('POIs gelöscht'); };

// ---------- Kartentyp ----------
function applyMap(id) {
  S.map = id; store.saveSettings(S);
  for (const k of ['cyclosm', 'topo', 'osm', 'sat', 'seamark', 'tf']) {
    if (map.getLayer('map-' + k)) map.setLayoutProperty('map-' + k, 'visibility', layerOn(k, id) ? 'visible' : 'none');
  }
  updateOffEstimate();
}
function syncTfLayer() {
  if (map.getLayer('map-tf')) { map.removeLayer('map-tf'); map.removeSource('src-tf'); }
  if (S.tfKey) {
    map.addSource('src-tf', rasterSrc('tf'));
    map.addLayer(rasterLayer('tf'), 'route-casing');
  } else if (S.map === 'tf') {
    S.map = 'cyclosm';
  }
  applyMap(S.map);
}
$('btn-layers').onclick = () => {
  const box = $('layer-list');
  if (!box.hidden) { box.hidden = true; return; }
  box.textContent = '';
  for (const m of activeMaps()) {
    const b = document.createElement('button');
    b.textContent = m.name;
    if (m.id === S.map) b.className = 'on';
    b.onclick = () => { applyMap(m.id); box.hidden = true; };
    box.appendChild(b);
  }
  box.hidden = false;
};
map.on('mousedown', () => { $('layer-list').hidden = true; });
map.on('touchstart', () => { $('layer-list').hidden = true; });

// ---------- Offline-Karte ----------
const mapSources = () => {
  const m = activeMaps().find((x) => x.id === S.map) || MAPS[0];
  return m.srcs.map(srcDef);
};
const mapName = () => (activeMaps().find((x) => x.id === S.map) || MAPS[0]).name;
let offCtl = null;

function renderOffInfo() {
  const o = store.loadOffline();
  $('off-info').textContent = o
    ? `Gespeichert: ${o.name} · bis Zoom ${o.z} · ${nf.format(o.buf / 1000)} km breit · ${o.count} Kacheln (${nf.format(o.mb)} MB)`
    : 'Nichts gespeichert';
}

function updateOffEstimate() {
  const el = $('off-est'), btn = $('btn-off-dl');
  if (!el || offCtl) return;
  btn.disabled = false;
  if (!off.cacheAvailable()) { el.textContent = 'Offline-Speicher auf diesem Gerät nicht verfügbar.'; btn.disabled = true; return; }
  if (!route) { el.textContent = 'Erst eine Route laden.'; btn.disabled = true; return; }
  const e = off.estimate(route.pts, S.offZ, S.offBuf, mapSources());
  const txt = `${mapName()}: ca. ${e.count} Kacheln, ca. ${nf.format(e.mb)} MB.`;
  if (e.count > off.MAX_TILES) { el.textContent = `${txt} Zu groß (max. ${off.MAX_TILES}) – Detailstufe oder Breite verringern.`; btn.disabled = true; }
  else el.textContent = txt + ' Am besten im WLAN laden.';
}

$('btn-off-dl').onclick = async () => {
  if (offCtl) { offCtl.abort(); return; }
  if (!route) return;
  const sources = mapSources();
  const e = off.estimate(route.pts, S.offZ, S.offBuf, sources);
  if (e.count > off.MAX_TILES) return;
  const urls = off.tileUrls(e.tiles, sources);
  const ctl = (offCtl = new AbortController());
  $('btn-off-dl').textContent = 'Abbrechen';
  try {
    const r = await off.download(urls, (d, n) => { $('off-est').textContent = `Lade … ${d}/${n}`; }, ctl.signal);
    if (r.aborted) { $('off-est').textContent = 'Abgebrochen – bereits geladene Kacheln bleiben gespeichert.'; }
    else {
      store.saveOffline({ name: mapName(), z: S.offZ, buf: S.offBuf, count: urls.length - r.fail, mb: Math.round((r.bytes / 1048576) * 10) / 10 });
      toast(r.fail ? `Fertig, ${r.fail} Kacheln fehlgeschlagen` : 'Offline-Karte gespeichert', 3500);
    }
  } catch (err) {
    $('off-est').textContent = 'Fehler: ' + (err.message || 'Download fehlgeschlagen');
  } finally {
    offCtl = null;
    $('btn-off-dl').textContent = 'Herunterladen';
    renderOffInfo();
    if (!$('off-est').textContent.startsWith('Abgebrochen') && !$('off-est').textContent.startsWith('Fehler')) updateOffEstimate();
  }
};
$('btn-off-del').onclick = async () => {
  if (offCtl) offCtl.abort();
  await off.clearCache();
  store.clearOffline();
  renderOffInfo();
  toast('Offline-Karte gelöscht');
};

// ---------- Menü ----------
function openSheet() { $('layer-list').hidden = true; $('backdrop').hidden = false; $('sheet').hidden = false; }
function closeSheet() { $('backdrop').hidden = true; $('sheet').hidden = true; }
$('btn-menu').onclick = openSheet;
$('backdrop').onclick = closeSheet;

function bindSeg(id, key, after) {
  const el = $(id);
  const paint = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === S[key]));
  el.querySelectorAll('button').forEach((b) => { b.onclick = () => { S[key] = b.dataset.v; store.saveSettings(S); paint(); after && after(); }; });
  paint();
}
function bindSel(id, key) {
  const el = $(id);
  el.value = String(S[key]);
  el.onchange = () => { S[key] = Number(el.value); store.saveSettings(S); };
}
function showMode() {
  $('opts-route').hidden = S.mode !== 'route';
  $('opts-around').hidden = S.mode !== 'around';
}
function buildMenu() {
  bindSeg('seg-mode', 'mode', showMode);
  bindSeg('seg-dir', 'dir');
  bindSel('sel-radius', 'radius');
  bindSel('sel-range', 'range');
  bindSel('sel-around', 'around');
  bindSel('sel-km', 'kmStep');
  $('sel-km').addEventListener('change', renderKm);
  bindSel('sel-offz', 'offZ');
  bindSel('sel-offbuf', 'offBuf');
  $('sel-offz').addEventListener('change', updateOffEstimate);
  $('sel-offbuf').addEventListener('change', updateOffEstimate);
  renderOffInfo();
  updateOffEstimate();
  showMode();
  const chips = $('chips');
  for (const [gid, gname] of GROUPS) {
    const h = document.createElement('div');
    h.className = 'grp'; h.textContent = gname;
    const row = document.createElement('div');
    row.className = 'chips-row';
    for (const c of CATS.filter((x) => x.g === gid)) {
      const b = document.createElement('button');
      b.className = 'chip'; b.dataset.id = c.id; b.textContent = `${c.emoji} ${c.label}`;
      b.onclick = () => {
        const i = S.cats.indexOf(c.id);
        if (i >= 0) S.cats.splice(i, 1); else S.cats.push(c.id);
        store.saveSettings(S); paintChips();
      };
      row.appendChild(b);
    }
    chips.append(h, row);
  }
  const paintChips = () => chips.querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', S.cats.includes(b.dataset.id)));
  $('cats-all').onclick = (e) => { e.preventDefault(); S.cats = CATS.map((c) => c.id); store.saveSettings(S); paintChips(); };
  $('cats-none').onclick = (e) => { e.preventDefault(); S.cats = []; store.saveSettings(S); paintChips(); };
  paintChips();

  $('tf-key').value = S.tfKey;
  $('tf-key').onchange = () => { S.tfKey = $('tf-key').value.trim(); store.saveSettings(S); syncTfLayer(); toast(S.tfKey ? 'OpenCycleMap freigeschaltet' : 'Key entfernt'); };
  renderRouteInfo();
}

// Android-Zurück-Taste: erst Menüs schließen, dann App beenden
if (native) {
  CapApp.addListener('backButton', () => {
    if (!$('sheet').hidden) closeSheet();
    else if (!$('layer-list').hidden) $('layer-list').hidden = true;
    else if (popup && popup.isOpen()) popup.remove();
    else CapApp.exitApp();
  });
}
