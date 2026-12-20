import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { App as CapApp } from '@capacitor/app';
import * as geo from './geo.js';
import { CATS, GROUPS, CAT_BY_ID } from './pois.js';
import * as off from './offline.js';
import { routeKey, fetchRoutePois, selectPois, windowFor } from './setup.js';
import { aroundPoint, buildQuery, overpass, elementToPoi } from './pois.js';
import * as store from './store.js';

const maplibregl = window.maplibregl;
const $ = (id) => document.getElementById(id);
const native = Capacitor.isNativePlatform();

// Reste früherer Versionen entfernen
for (const k of ['pr.pois', 'pr.offline']) localStorage.removeItem(k);

// ---------- Zustand ----------
const S = store.loadSettings();
let route = null;            // {name, pts, cum, total, key}
let allPois = null;          // alle POIs der Offline-Datei (oder null)
let shown = new Map();       // angezeigte POIs: id -> poi
let loc = null;              // {lat, lon, acc, t}
let locPromise = null;

const nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const fmtDist = (m) => (m < 1000 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : nf.format(m / 1000) + ' km');
const fmtDate = (t) => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

// ---------- Karten (alle über das Protokoll "tc://": erst Offline-Cache, sonst Netz) ----------
maplibregl.addProtocol('tc', off.tcLoad);
const MAPS = [
  { id: 'cyclosm', name: 'CyclOSM (Rad)', srcs: ['cyclosm'] },
  { id: 'topo', name: 'OpenTopoMap (Wandern)', srcs: ['topo'] },
  { id: 'water', name: 'Wasser (OSM + OpenSeaMap)', srcs: ['osm', 'seamark'] },
];
if (!MAPS.some((m) => m.id === S.map)) S.map = 'cyclosm';
S.cats = S.cats.filter((id) => CAT_BY_ID[id]);

const layerOn = (key, mapId) => MAPS.find((m) => m.id === mapId).srcs.includes(key);
const KEYS = ['cyclosm', 'topo', 'osm', 'seamark'];

function buildStyle() {
  const sources = {}, layers = [{ id: 'bg', type: 'background', paint: { 'background-color': '#e8e8e8' } }];
  for (const k of KEYS) {
    sources['src-' + k] = { type: 'raster', tiles: off.SRC[k].tiles.map((u) => 'tc://' + u), tileSize: 256, maxzoom: off.SRC[k].max };
    layers.push({
      id: 'map-' + k, type: 'raster', source: 'src-' + k,
      layout: { visibility: layerOn(k, S.map) ? 'visible' : 'none' },
      paint: { 'raster-fade-duration': 0 },
    });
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
  zoom: savedView ? Math.max(savedView.z, off.ZMIN) : off.ZMIN,
  bearing: savedView ? savedView.b || 0 : 0,
  minZoom: off.ZMIN,
  maxZoom: 17.5,
  attributionControl: false,
  pitchWithRotate: false,
  touchPitch: false,
  maxPitch: 0,
  pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
  fadeDuration: 0,
});
const EMPTY = { type: 'FeatureCollection', features: [] };
if (location.hash === '#test') { window.__map = map; window.__shown = () => [...shown.keys()].sort(); } // nur für automatische Tests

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

map.on('load', async () => {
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
    id: 'pois', type: 'symbol', source: 'pois', minzoom: 9,
    layout: { 'icon-image': ['concat', 'poi-', ['get', 'c']], 'icon-allow-overlap': true, 'icon-ignore-placement': true },
  });
  map.addSource('me', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'me-halo', type: 'circle', source: 'me', paint: { 'circle-radius': 10, 'circle-color': '#fff' } });
  map.addLayer({ id: 'me-dot', type: 'circle', source: 'me', paint: { 'circle-radius': 6.5, 'circle-color': '#1a73e8' } });

  if (savedRoute) setRoute(savedRoute.name, savedRoute.pts, !savedView);
  applyRouteVisibility();
  buildMenu();
  updateScale();
  const file = await off.loadPoiFile();
  allPois = file ? file.list : null;
  await coldStart();
});

map.on('error', () => {}); // fehlende Kacheln (außerhalb des geladenen Bereichs) leise ignorieren

map.on('click', 'pois', (e) => {
  const f = e.features && e.features[0];
  const p = f && shown.get(f.properties.id);
  if (p) showPopup(p);
});

// ---------- Kompass & Maßstab ----------
map.on('rotate', () => { $('needle').style.transform = `rotate(${-map.getBearing()}deg)`; });
$('compass').onclick = () => map.easeTo({ bearing: 0, duration: 300 });

function updateScale() {
  const c = map.getCenter();
  const mpp = (40075016.686 * Math.cos((c.lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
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

async function coldStart() {
  const p = await locate(15000);
  if (p) map.jumpTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), savedView ? 12 : 13) });
  else toast('Standort nicht verfügbar');
  if (S.shown) applyFilter(false);
}

$('btn-locate').onclick = async () => {
  const p = await locate(12000);
  if (p) map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 14), duration: 500 });
  else toast('Standort nicht verfügbar');
};

// Zurück in den Vordergrund: Standort aktualisieren (Kamera bleibt), Auswahl neu berechnen (rein lokal)
async function onActive() {
  if (loc && Date.now() - loc.t < 5000) return;
  await locate(10000);
  if (S.shown && !S.online) applyFilter(false);
}
function onInactive() { clearTimeout(saveT); saveView(); }
if (native) {
  CapApp.addListener('appStateChange', ({ isActive }) => (isActive ? onActive() : onInactive()));
} else {
  document.addEventListener('visibilitychange', () => (document.hidden ? onInactive() : onActive()));
}

// ---------- Route ----------
function setRoute(name, pts, fit) {
  const cum = geo.cumulative(pts);
  const total = cum[cum.length - 1];
  route = { name, pts, cum, total, key: routeKey(pts, total) };
  map.getSource('route').setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: pts }, properties: {} });
  renderRouteInfo();
  renderKm();
  updateSetupEstimate();
  if (fit) fitRoute(false);
}
function fitRoute(animate = true) {
  if (!route) return;
  map.fitBounds(geo.bounds(route.pts), { padding: { top: 70, bottom: 90, left: 40, right: 40 }, maxZoom: 16, duration: animate ? 600 : 0, bearing: 0 });
}
function renderRouteInfo() {
  $('route-info').textContent = route ? `${route.name || 'Route'} · ${nf.format(route.total / 1000)} km` : 'Keine Route geladen';
}

async function wipeOfflineData() {
  if (setupCtl) setupCtl.abort();
  await Promise.all([off.clearTiles(), off.clearPoiFile()]);
  store.clearSetup();
  allPois = null;
  hidePois();
  renderSetupInfo();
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
    const cum = geo.cumulative(pts);
    const setup = store.loadSetup();
    if (setup && setup.key !== routeKey(pts, cum[cum.length - 1])) {
      await wipeOfflineData();
      toast('Neue Route – Offline-Daten bitte neu laden', 4000);
    }
    S.routeOn = true; store.saveSettings(S); applyRouteVisibility();
    setRoute(name, pts, true);
    renderSetupInfo();
  } catch {
    toast('Datei konnte nicht gelesen werden', 3500);
  }
};
$('btn-fit').onclick = () => { if (route) { closeSheet(); fitRoute(); } else toast('Keine Route geladen'); };
$('btn-del-route').onclick = async () => {
  if (!route) return;
  if (!confirm('Route und alle Offline-Daten löschen?')) return;
  route = null;
  map.getSource('route').setData(EMPTY);
  store.clearRoute();
  await wipeOfflineData();
  renderRouteInfo(); renderKm(); updateSetupEstimate();
  toast('Route gelöscht');
};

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

// ---------- POIs anzeigen (rein lokal, aus der Offline-Datei) ----------
function setShown(list) {
  shown = new Map(list.map((p) => [p.id, p]));
  map.getSource('pois').setData({
    type: 'FeatureCollection',
    features: list.map((p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lo, p.la] }, properties: { id: p.id, c: p.c } })),
  });
}
function hidePois() {
  if (popup) popup.remove();
  setShown([]);
  $('poi-info').textContent = '';
}

let popup = null;
function showPopup(p) {
  const cat = CAT_BY_ID[p.c];
  const box = document.createElement('div');
  const add = (tag, text) => { const el = document.createElement(tag); el.textContent = text; box.appendChild(el); };
  add('b', p.n || cat.label);
  if (p.n) add('span', cat.label);
  let line = p.d != null ? `${fmtDist(p.d)} neben der Route · km ${nf.format(p.s / 1000)}` : '';
  if (loc && route && p.s != null) {
    const ds = p.s - geo.project(route.pts, route.cum, [loc.lon, loc.lat]).s;
    line += `${line ? ' · ' : ''}${fmtDist(Math.abs(ds))} ${ds >= 0 ? 'voraus' : 'zurück'}`;
  }
  if (line) add('span', line);
  if (loc && S.mode === 'around') add('span', `${fmtDist(geo.dist([loc.lon, loc.lat], [p.lo, p.la]))} Luftlinie`);
  if (p.o) add('span', 'Öffnungszeiten: ' + p.o);
  if (popup) popup.remove();
  popup = new maplibregl.Popup({ closeButton: false, offset: 18, maxWidth: '260px' }).setLngLat([p.lo, p.la]).setDOMContent(box).addTo(map);
}

// Online (WLAN): POIs live von Overpass holen; Ergebnis hat dieselbe Form wie die Offline-Datei
async function liveCandidates(here) {
  const cats = S.cats;
  if (S.mode === 'route') {
    const s0 = here ? geo.project(route.pts, route.cum, [here.lon, here.lat]).s : null;
    const [a, b] = windowFor(S.dir, s0, S.range * 1000, route.total);
    const pts = geo.sliceRoute(route.pts, route.cum, a, b);
    const cum = geo.cumulative(pts);
    const r = await fetchRoutePois({ pts, cum, total: cum[cum.length - 1] }, S.radius, { cats, delay: 300 });
    if (r.failed === r.chunks) throw new Error('Keine Verbindung');
    for (const p of r.list) { const pr = geo.project(route.pts, route.cum, [p.lo, p.la]); p.s = Math.round(pr.s); p.d = Math.round(pr.d); }
    return r.list;
  }
  const els = await overpass(buildQuery(cats, aroundPoint(S.around, here.lat, here.lon), 30));
  return els.map(elementToPoi).filter(Boolean).map((p) => {
    if (route) { const pr = geo.project(route.pts, route.cum, [p.lo, p.la]); p.s = Math.round(pr.s); p.d = Math.round(pr.d); }
    return p;
  });
}

async function applyFilter(fresh) {
  if (!S.online && !allPois) { toast('Erst im Tab Setup Offline-Daten laden (oder WLAN nutzen einschalten)', 4000); return; }
  if (!S.cats.length) { toast('Keine Kategorie gewählt'); return; }
  if (S.mode === 'route' && !route) { toast('Keine Route geladen'); return; }
  let here = loc;
  if (fresh || !here) here = (await locate(8000)) || loc;
  const dirTxt = { fwd: 'voraus', back: 'zurück', both: 'beide Richtungen' }[S.dir];
  if (S.mode === 'around' && !here) { toast('Standort nicht verfügbar'); return; }
  let pool = allPois;
  if (S.online) {
    toast('Suche läuft …', 0);
    try { pool = await liveCandidates(here); } catch { toast('Netzfehler – bitte erneut versuchen', 3500); return; }
    $('toast').hidden = true;
  }
  let list, meta;
  if (S.mode === 'route') {
    const s0 = here ? geo.project(route.pts, route.cum, [here.lon, here.lat]).s : null;
    list = selectPois(pool, { mode: 'route', cats: S.cats, radius: S.radius, dir: S.dir, s0, rangeM: S.range * 1000, total: route.total });
    meta = `Route, ${fmtDist(S.radius)}, ${here ? dirTxt + ', ' : ''}${S.range ? S.range + ' km' : 'ganze Route'}${here ? '' : ' (kein Standort: ab Routenstart)'}`;
  } else {
    list = selectPois(pool, { mode: 'around', cats: S.cats, around: S.around, loc: here });
    meta = `Umkreis ${fmtDist(S.around)}`;
  }
  if (popup) popup.remove();
  setShown(list);
  S.shown = true; store.saveSettings(S);
  $('poi-info').textContent = `${nf0.format(list.length)} POIs angezeigt · ${meta}${S.online ? ' · live' : ''}`;
  if (fresh) {
    closeSheet();
    toast(list.length ? `${nf0.format(list.length)} POIs` : 'Keine POIs in dieser Auswahl');
  }
}
$('btn-show').onclick = () => applyFilter(true);
$('btn-hide').onclick = () => { S.shown = false; store.saveSettings(S); hidePois(); };

// ---------- Kartentyp ----------
function applyMap(id) {
  S.map = id; store.saveSettings(S);
  for (const k of KEYS) map.setLayoutProperty('map-' + k, 'visibility', layerOn(k, id) ? 'visible' : 'none');
}
$('btn-layers').onclick = () => {
  const box = $('layer-list');
  if (!box.hidden) { box.hidden = true; return; }
  box.textContent = '';
  for (const m of MAPS) {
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

// ---------- Setup: POIs und Karten laden ----------
let setupCtl = null;

function renderSetupInfo() {
  const m = store.loadSetup();
  const lines = [];
  if (!m) lines.push('Noch nichts geladen.');
  else {
    if (m.pois != null) lines.push(`POIs: ${nf0.format(m.pois)} im Bereich ${m.w / 1000} km (Stand ${fmtDate(m.poisT)})`);
    if (m.tiles != null) lines.push(`Karten: ${nf0.format(m.tiles)} Kacheln, ca. ${nf0.format(m.mb)} MB (Stand ${fmtDate(m.tilesT)})`);
    if (m.failed) lines.push(`Achtung: ${m.failed} Streckenabschnitte konnten nicht geladen werden – bitte erneut laden.`);
    if (m.tfail) lines.push(`Achtung: ${m.tfail} Kacheln fehlen – bitte erneut laden (vorhandene werden übersprungen).`);
    if (m.w !== S.width) lines.push('Der Bereich wurde geändert – zum Übernehmen neu laden.');
  }
  $('setup-info').textContent = lines.join('\n');
  syncRadiusOptions();
  if (typeof off.net === 'object' && $('btn-online').textContent) off.net.on = S.online || !m;
  showStorage(lines);
}

// Belegter Speicher der App (Kacheln + POIs)
async function showStorage(lines) {
  try {
    const e = await navigator.storage.estimate();
    if (e && e.usage) $('setup-info').textContent = lines.concat(`Belegter Speicher: ${nf0.format(e.usage / 1048576)} MB`).join('\n');
  } catch { /* nicht verfügbar */ }
}

function updateSetupEstimate() {
  const el = $('setup-est'), btn = $('btn-setup');
  if (!el || setupCtl) return;
  btn.disabled = false;
  if (!off.cacheAvailable()) { el.textContent = 'Offline-Speicher auf diesem Gerät nicht verfügbar.'; btn.disabled = true; return; }
  if (!route) { el.textContent = 'Erst eine Route laden.'; btn.disabled = true; return; }
  const p = off.plan(route.pts, S.width);
  let txt = `Karten: ca. ${nf0.format(p.count)} Kacheln, ca. ${nf0.format(p.mb)} MB. POIs: werden beim Laden ermittelt. Am besten im WLAN und am Ladegerät.`;
  if (p.count > off.MAX_TILES) { txt = `Zu viele Kacheln (${nf0.format(p.count)}, max. ${nf0.format(off.MAX_TILES)}) – kleineren Bereich wählen.`; btn.disabled = true; }
  else if (p.count > 10000) txt += '\nViele Kacheln: Das Laden dauert lange.';
  el.textContent = txt;
}

$('btn-setup').onclick = async () => {
  if (setupCtl) { setupCtl.abort(); return; }
  if (!route) return;
  const plan = off.plan(route.pts, S.width);
  if (plan.count > off.MAX_TILES) return;
  const ctl = (setupCtl = new AbortController());
  const prog = $('setup-prog');
  $('btn-setup').textContent = 'Abbrechen';
  off.keepStorage();
  const meta = { key: route.key, w: S.width };
  try {
    // 1) POIs
    const r = await fetchRoutePois(route, S.width, {
      signal: ctl.signal,
      onProgress: (k, n, c) => { prog.textContent = `POIs: Abschnitt ${Math.min(k + 1, n)}/${n} · ${nf0.format(c)} gefunden`; },
    });
    if (!r.list.length && r.failed === r.chunks) throw new Error('Keine Verbindung zum POI-Server');
    await off.savePoiFile(r.list, S.width);
    allPois = r.list;
    Object.assign(meta, { pois: r.list.length, poisT: Date.now(), failed: r.failed });
    store.saveSetup(meta);
    renderSetupInfo();
    // 2) Karten
    const urls = off.tileUrls(plan.tiles, off.ALL_SOURCES);
    const d = await off.download(urls, (done, n) => { prog.textContent = `Karten: ${nf0.format(done)}/${nf0.format(n)} Kacheln`; }, ctl.signal);
    if (d.aborted) throw Object.assign(new Error('abgebrochen'), { name: 'AbortError' });
    Object.assign(meta, { tiles: urls.length - d.fail, mb: Math.round(plan.mb), tilesT: Date.now(), tfail: d.fail });
    store.saveSetup(meta);
    prog.textContent = '';
    toast(meta.failed || meta.tfail ? 'Fertig, aber mit Lücken' : 'Offline-Daten bereit', 3500);
    if (!meta.failed && !meta.tfail) setTab('go');
  } catch (err) {
    prog.textContent = err.name === 'AbortError' ? 'Abgebrochen – bereits Geladenes bleibt gespeichert.' : 'Fehler: ' + (err.message || 'Laden fehlgeschlagen');
  } finally {
    setupCtl = null;
    $('btn-setup').textContent = 'Offline-Daten laden';
    renderSetupInfo();
    updateSetupEstimate();
  }
};

$('btn-setup-del').onclick = async () => {
  if (!store.loadSetup() && !allPois) return;
  if (!confirm('Alle Offline-Daten (POIs und Karten) löschen? Die Route bleibt.')) return;
  await wipeOfflineData();
  $('setup-prog').textContent = '';
  updateSetupEstimate();
  toast('Offline-Daten gelöscht');
};

// ---------- WLAN nutzen ----------
function applyOnline() {
  // Ohne geladene Offline-Daten bleibt das Netz für Kacheln immer erlaubt
  off.net.on = S.online || !store.loadSetup();
  $('btn-online').textContent = `📶 WLAN nutzen: ${S.online ? 'an' : 'aus'}`;
  $('btn-online').classList.toggle('on', S.online);
  $('online-hint').textContent = S.online
    ? 'Karten und POIs werden live geladen (wie Version 2). Verbraucht Akku und Daten.'
    : 'Nur gespeicherte Daten – spart Akku. Zum Laden im Setup-Tab: WLAN nutzen ist dafür nicht nötig.';
  syncRadiusOptions();
}
$('btn-online').onclick = () => { S.online = !S.online; store.saveSettings(S); applyOnline(); };

// ---------- Menü ----------
function openSheet() { $('layer-list').hidden = true; $('backdrop').hidden = false; $('sheet').hidden = false; }
function closeSheet() { $('backdrop').hidden = true; $('sheet').hidden = true; }
$('btn-menu').onclick = openSheet;
$('backdrop').onclick = closeSheet;

function setTab(t) {
  S.tab = t; store.saveSettings(S);
  $('tab-setup').hidden = t !== 'setup';
  $('tab-go').hidden = t !== 'go';
  $('seg-tab').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === t));
}

function bindSeg(id, key, after) {
  const el = $(id);
  const paint = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === S[key]));
  el.querySelectorAll('button').forEach((b) => { b.onclick = () => { S[key] = b.dataset.v; store.saveSettings(S); paint(); after && after(); }; });
  paint();
}
function bindSel(id, key, after) {
  const el = $(id);
  el.value = String(S[key]);
  el.onchange = () => { S[key] = Number(el.value); store.saveSettings(S); after && after(); };
}
function showMode() {
  $('opts-route').hidden = S.mode !== 'route';
  $('opts-around').hidden = S.mode !== 'around';
}

// Abstand zur Route nur bis zur geladenen Breite anbieten
function syncRadiusOptions() {
  const sel = $('sel-radius');
  if (!sel) return;
  const m = store.loadSetup();
  const max = S.online || !(m && m.w) ? 5000 : m.w;
  let first = null;
  for (const o of sel.options) {
    o.hidden = o.disabled = Number(o.value) > max;
    if (!o.hidden) first = first || o.value;
  }
  if (S.radius > max) { S.radius = max; store.saveSettings(S); }
  sel.value = String(S.radius);
}

function buildMenu() {
  bindSel('sel-km', 'kmStep', renderKm);
  bindSel('sel-width', 'width', () => { updateSetupEstimate(); renderSetupInfo(); });
  bindSeg('seg-mode', 'mode', showMode);
  bindSeg('seg-dir', 'dir');
  bindSel('sel-radius', 'radius');
  bindSel('sel-range', 'range');
  bindSel('sel-around', 'around');
  showMode();

  const chips = $('chips');
  const paintChips = () => chips.querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', S.cats.includes(b.dataset.id)));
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
  $('cats-all').onclick = (e) => { e.preventDefault(); S.cats = CATS.map((c) => c.id); store.saveSettings(S); paintChips(); };
  $('cats-none').onclick = (e) => { e.preventDefault(); S.cats = []; store.saveSettings(S); paintChips(); };
  paintChips();

  $('seg-tab').querySelectorAll('button').forEach((b) => { b.onclick = () => setTab(b.dataset.v); });
  setTab(S.tab === 'go' && store.loadSetup() ? 'go' : 'setup');
  renderRouteInfo();
  renderSetupInfo();
  updateSetupEstimate();
  applyOnline();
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
