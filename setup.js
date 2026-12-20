// Setup (im WLAN): alle POIs im Bereich um die Route holen. Unterwegs: offline filtern. Kein DOM.
import * as geo from './geo.js';
import { CATS, buildQuery, aroundLine, overpass, elementToPoi } from './pois.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Kennung einer Route, damit Offline-Daten zur Route passen
export const routeKey = (pts, total) => `${pts.length}|${pts[0][0]},${pts[0][1]}|${Math.round(total)}`;

async function withRetry(fn, signal, tries, delay) {
  for (let a = 0; ; a++) {
    try { return await fn(); } catch (e) {
      if (e.name === 'AbortError' || a >= tries - 1) throw e;
      await sleep(delay * (a + 1));
    }
  }
}

// Alle Kategorien im Streifen "width" Meter beidseits der Route laden.
// Je POI werden Abstand zur Route (d) und Streckenmeter (s) vorberechnet.
export async function fetchRoutePois(route, width, { signal, onProgress = () => {}, fetchFn = fetch, delay = 500, retryDelay = 2500, cats } = {}) {
  const catIds = cats || CATS.map((c) => c.id);
  const total = route.total;
  const tol = Math.min(100, width * 0.05);
  const chunkLen = Math.max(4000, Math.min(15000, 40000 / (width / 1000)));
  const n = Math.max(1, Math.ceil(total / chunkLen));
  const found = new Map();
  let failed = 0;
  for (let k = 0; k < n; k++) {
    if (signal && signal.aborted) throw Object.assign(new Error('abgebrochen'), { name: 'AbortError' });
    onProgress(k, n, found.size);
    const sA = k * chunkLen, sB = Math.min(total, (k + 1) * chunkLen);
    const simp = geo.simplify(geo.sliceRoute(route.pts, route.cum, sA, sB), tol);
    const q = buildQuery(catIds, aroundLine(width + tol, simp), 90);
    let els;
    try {
      els = await withRetry(() => overpass(q, signal, fetchFn), signal, 3, retryDelay);
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      failed++;
      continue;
    }
    const i0 = Math.max(0, geo.segIndex(route.cum, Math.max(0, sA - 2 * width)));
    const i1 = Math.min(route.pts.length - 1, geo.segIndex(route.cum, Math.min(total, sB + 2 * width)) + 1);
    for (const el of els) {
      const p = elementToPoi(el);
      if (!p) continue;
      const pr = geo.project(route.pts, route.cum, [p.lo, p.la], i0, i1);
      if (pr.d > width) continue;
      const old = found.get(p.id);
      if (old && old.d <= pr.d) continue;
      p.d = Math.round(pr.d);
      p.s = Math.round(pr.s);
      found.set(p.id, p);
    }
    if (k < n - 1 && delay) await sleep(delay);
  }
  onProgress(n, n, found.size);
  return { list: [...found.values()], failed, chunks: n };
}

// Streckenfenster [sA, sB] in Metern ab Standort (s0) in Richtung dir
export function windowFor(dir, s0, rangeM, total) {
  const span = rangeM || total;
  if (s0 == null) return [0, Math.min(total, span)];
  return [dir === 'fwd' ? s0 : Math.max(0, s0 - span), dir === 'back' ? s0 : Math.min(total, s0 + span)];
}

// Offline-Auswahl aus der POI-Datei
export function selectPois(all, o) {
  const cats = new Set(o.cats);
  const out = [];
  if (o.mode === 'route') {
    const [sA, sB] = windowFor(o.dir, o.s0, o.rangeM, o.total);
    for (const p of all) if (cats.has(p.c) && p.d <= o.radius && p.s >= sA && p.s <= sB) out.push(p);
  } else {
    const here = [o.loc.lon, o.loc.lat];
    for (const p of all) if (cats.has(p.c) && geo.dist(here, [p.lo, p.la]) <= o.around) out.push(p);
  }
  return out;
}
