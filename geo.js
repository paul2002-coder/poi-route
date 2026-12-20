// Reine Geometrie-Funktionen (kein DOM). Punkte sind immer [lon, lat].
const R = 6371008.8;
const D = Math.PI / 180;

export function dist(a, b) {
  const dLat = (b[1] - a[1]) * D;
  const dLon = (b[0] - a[0]) * D;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * D) * Math.cos(b[1] * D) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function cumulative(pts) {
  const c = new Array(pts.length);
  c[0] = 0;
  for (let i = 1; i < pts.length; i++) c[i] = c[i - 1] + dist(pts[i - 1], pts[i]);
  return c;
}

function decode(s) {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

// GPX lesen: bevorzugt Track-Punkte, sonst Routen-Punkte. Mehrere Tracks/Segmente werden hintereinander gehängt.
export function parseGpx(text) {
  const grab = (tag) => {
    const out = [];
    const re = new RegExp('<' + tag + '\\b([^>]*)>', 'g');
    let m;
    while ((m = re.exec(text))) {
      const lat = /\blat\s*=\s*["']([^"']+)["']/.exec(m[1]);
      const lon = /\blon\s*=\s*["']([^"']+)["']/.exec(m[1]);
      if (!lat || !lon) continue;
      const la = parseFloat(lat[1]);
      const lo = parseFloat(lon[1]);
      if (!isFinite(la) || !isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) continue;
      const p = [lo, la];
      const prev = out[out.length - 1];
      if (prev && prev[0] === lo && prev[1] === la) continue;
      out.push(p);
    }
    return out;
  };
  let pts = grab('trkpt');
  if (pts.length < 2) pts = grab('rtept');
  const nm = /<name>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/name>/.exec(text);
  const name = nm ? decode(nm[1].trim()).slice(0, 80) : '';
  return { name, pts };
}

// Douglas-Peucker, Toleranz in Metern
export function simplify(pts, tol) {
  const n = pts.length;
  if (n < 3 || tol <= 0) return pts.slice();
  const lat0 = pts[(n / 2) | 0][1];
  const kx = Math.cos(lat0 * D) * R * D;
  const ky = R * D;
  const X = new Float64Array(n);
  const Y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    X[i] = pts[i][0] * kx;
    Y[i] = pts[i][1] * ky;
  }
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = X[a], ay = Y[a];
    const dx = X[b] - ax, dy = Y[b] - ay;
    const len2 = dx * dx + dy * dy;
    let max = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      let t = len2 ? ((X[i] - ax) * dx + (Y[i] - ay) * dy) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(X[i] - (ax + t * dx), Y[i] - (ay + t * dy));
      if (d > max) { max = d; idx = i; }
    }
    if (idx >= 0 && max > tol) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

// Index i des Segments (i..i+1), in dem Streckenmeter s liegen
export function segIndex(cum, s) {
  let lo = 0, hi = cum.length - 2;
  if (hi < 0) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= s) lo = mid; else hi = mid - 1;
  }
  return lo;
}

// Nächster Punkt der Linie (optional nur Segmente from..to-1). Liefert Abstand d (m) und Streckenmeter s.
export function project(pts, cum, p, from = 0, to = pts.length - 1) {
  const kx = Math.cos(p[1] * D) * R * D;
  const ky = R * D;
  let bd = Infinity, bi = from, bt = 0;
  for (let i = from; i < to; i++) {
    const ax = (pts[i][0] - p[0]) * kx, ay = (pts[i][1] - p[1]) * ky;
    const dx = (pts[i + 1][0] - p[0]) * kx - ax, dy = (pts[i + 1][1] - p[1]) * ky - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? -(ax * dx + ay * dy) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d2 = (ax + t * dx) ** 2 + (ay + t * dy) ** 2;
    if (d2 < bd) { bd = d2; bi = i; bt = t; }
  }
  const s = cum[bi] + bt * (cum[bi + 1] - cum[bi]);
  return { d: Math.sqrt(bd), s, i: bi };
}

export function pointAt(pts, cum, s) {
  const total = cum[cum.length - 1];
  s = Math.max(0, Math.min(total, s));
  const i = segIndex(cum, s);
  const len = cum[i + 1] - cum[i];
  const t = len ? (s - cum[i]) / len : 0;
  return [pts[i][0] + t * (pts[i + 1][0] - pts[i][0]), pts[i][1] + t * (pts[i + 1][1] - pts[i][1])];
}

// Teilstück der Route von sA bis sB (Streckenmeter)
export function sliceRoute(pts, cum, sA, sB) {
  const total = cum[cum.length - 1];
  sA = Math.max(0, Math.min(total, sA));
  sB = Math.max(0, Math.min(total, sB));
  const out = [pointAt(pts, cum, sA)];
  for (let i = segIndex(cum, sA) + 1; i < pts.length && cum[i] < sB; i++) {
    if (cum[i] > sA) out.push(pts[i]);
  }
  out.push(pointAt(pts, cum, sB));
  return out;
}

// Linie in Stücke teilen (max. Länge in m, max. Punktzahl); Stücke teilen je einen Randpunkt
export function chunkLine(pts, maxLen, maxVerts) {
  const chunks = [];
  let cur = [pts[0]];
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += dist(pts[i - 1], pts[i]);
    cur.push(pts[i]);
    if ((len >= maxLen || cur.length >= maxVerts) && i < pts.length - 1) {
      chunks.push(cur);
      cur = [pts[i]];
      len = 0;
    }
  }
  chunks.push(cur);
  return chunks;
}

export function bounds(pts) {
  let w = 180, s = 90, e = -180, n = -90;
  for (const [lo, la] of pts) {
    if (lo < w) w = lo; if (lo > e) e = lo;
    if (la < s) s = la; if (la > n) n = la;
  }
  return [[w, s], [e, n]];
}
