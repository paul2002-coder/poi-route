// Offline-Daten für genau eine Route: Kartenkacheln und POI-Datei (Cache API der WebView).
// Kein DOM beim Import.
import { dist } from './geo.js';

export const TILE_CACHE = 'tiles-v1';
export const DATA_CACHE = 'data-v1';
const POI_KEY = '/data/pois.json';
export const MAX_TILES = 30000;
export const ZMIN = 7;
export const ZMAX = 16;

// Quellen: URL-Vorlage, höchste Zoomstufe und grobe mittlere Kachelgröße (KB, nur für die Schätzung)
export const SRC = {
  osm: { tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], max: 19, kb: 15 },
  cyclosm: { tiles: ['https://a.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png'], max: 20, kb: 25 },
  topo: { tiles: ['https://a.tile.opentopomap.org/{z}/{x}/{y}.png'], max: 17, kb: 30 },
  seamark: { tiles: ['https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png'], max: 18, kb: 3 },
};
export const ALL_SOURCES = [SRC.cyclosm, SRC.topo, SRC.osm, SRC.seamark];

const D = Math.PI / 180;

export function tileXY(lon, lat, z) {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const r = Math.max(-85.0511, Math.min(85.0511, lat)) * D;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return [Math.min(n - 1, Math.max(0, x)), Math.min(n - 1, Math.max(0, y))];
}

// Breite des Kartenkorridors je Zoomstufe: weit bei Übersicht, schmal bei Detail (spart Kacheln)
export function bufferFor(z, widthM) {
  const cap = z <= 11 ? Infinity : z <= 13 ? 3000 : z === 14 ? 2000 : 1000;
  return Math.min(widthM, cap);
}

// Alle Kacheln (z,x,y) im Korridor um die Route, je Zoomstufe dedupliziert
export function corridorTiles(pts, zmin, zmax, bufFn) {
  const out = [];
  for (let z = zmin; z <= zmax; z++) {
    const seen = new Set();
    const n = 2 ** z;
    const bufM = typeof bufFn === 'function' ? bufFn(z) : bufFn;
    const add = (lon, lat) => {
      const dlat = bufM / 111320;
      const dlon = bufM / (111320 * Math.cos(lat * D));
      const [x0, y1] = tileXY(lon - dlon, lat - dlat, z);
      const [x1, y0] = tileXY(lon + dlon, lat + dlat, z);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) seen.add(x * n + y);
    };
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      add(a[0], a[1]);
      if (i === pts.length - 1) break;
      const b = pts[i + 1];
      const step = Math.max(40, (40075016.686 / n) * Math.cos(a[1] * D) * 0.5);
      const k = Math.ceil(dist(a, b) / step);
      for (let j = 1; j < k; j++) add(a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k);
    }
    for (const key of seen) out.push([z, Math.floor(key / n), key % n]);
  }
  return out;
}

export const fillUrl = (tpl, z, x, y) => tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y);

export function tileUrls(tiles, sources) {
  const urls = [];
  for (const s of sources) for (const [z, x, y] of tiles) if (z <= s.max) urls.push(fillUrl(s.tiles[0], z, x, y));
  return urls;
}

// Kachelplan für die Route: alle drei Karten (CyclOSM, OpenTopoMap, OSM + Seezeichen)
export function plan(pts, widthM) {
  const tiles = corridorTiles(pts, ZMIN, ZMAX, (z) => bufferFor(z, widthM));
  let count = 0, kb = 0;
  for (const s of ALL_SOURCES) {
    const c = tiles.filter((t) => t[0] <= s.max).length;
    count += c; kb += c * s.kb;
  }
  return { count, mb: kb / 1024, tiles };
}

export const cacheAvailable = () => typeof caches !== 'undefined';

export async function download(urls, onProgress, signal, concurrency = 4) {
  const cache = await caches.open(TILE_CACHE);
  let i = 0, done = 0, bytes = 0, fail = 0;
  const worker = async () => {
    while (i < urls.length && !signal.aborted) {
      const u = urls[i++];
      try {
        if (!(await cache.match(u))) {
          const r = await fetch(u, { signal });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const buf = await r.arrayBuffer();
          bytes += buf.byteLength;
          await cache.put(u, new Response(buf, { headers: { 'content-type': r.headers.get('content-type') || 'image/png' } }));
        }
      } catch {
        if (signal.aborted) return;
        fail++;
      }
      done++;
      if (done % 20 === 0 || done === urls.length) onProgress(done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return { done, bytes, fail, aborted: signal.aborted };
}

export async function clearTiles() {
  if (cacheAvailable()) await caches.delete(TILE_CACHE);
}

// Protokoll "tc://<echte URL>": erst Offline-Cache, sonst Netz
export const net = { on: true }; // false = nur gespeicherte Kacheln

export async function tcLoad(params, abortController) {
  const url = params.url.replace(/^tc:\/\//, '');
  if (cacheAvailable()) {
    const hit = await (await caches.open(TILE_CACHE)).match(url);
    if (hit) return { data: await hit.arrayBuffer() };
  }
  if (!net.on) throw new Error('offline');
  const r = await fetch(url, { signal: abortController && abortController.signal });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return { data: await r.arrayBuffer() };
}

// ---------- POI-Datei ----------
// Eine JSON-Datei im lokalen Speicher: {v, w, t, list:[[id,lat,lon,cat,name,öffnungszeiten,routenmeter,abstand],...]}
export async function savePoiFile(list, widthM) {
  const body = JSON.stringify({
    v: 1, w: widthM, t: Date.now(),
    list: list.map((p) => [p.id, p.la, p.lo, p.c, p.n || '', p.o || '', p.s, p.d]),
  });
  const cache = await caches.open(DATA_CACHE);
  await cache.put(POI_KEY, new Response(body, { headers: { 'content-type': 'application/json' } }));
  return body.length;
}

export async function loadPoiFile() {
  if (!cacheAvailable()) return null;
  const hit = await (await caches.open(DATA_CACHE)).match(POI_KEY);
  if (!hit) return null;
  try {
    const j = await hit.json();
    if (j.v !== 1) return null;
    const list = j.list.map((a) => {
      const p = { id: a[0], la: a[1], lo: a[2], c: a[3], s: a[6], d: a[7] };
      if (a[4]) p.n = a[4];
      if (a[5]) p.o = a[5];
      return p;
    });
    return { w: j.w, t: j.t, list };
  } catch {
    return null;
  }
}

export async function clearPoiFile() {
  if (cacheAvailable()) await caches.delete(DATA_CACHE);
}

export async function keepStorage() {
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch { /* egal */ }
}
