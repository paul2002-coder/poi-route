import assert from 'node:assert/strict';
import * as g from './geo.js';
import { buildQuery, aroundLine, aroundPoint, elementToPoi, overpass, classify, CATS, CAT_BY_ID, GROUPS } from './pois.js';
import { corridorTiles, tileXY, estimate, tileUrls, fillUrl, SRC } from './offline.js';

// Teststrecke: 20 km genau nach Osten bei lat 50 (Punkte alle ~100 m)
const lat = 50, step = 0.0014;
const pts = []; for (let i = 0; i <= 200; i++) pts.push([8 + i * step, lat]);
const cum = g.cumulative(pts);
const total = cum.at(-1);
console.log('Länge m', Math.round(total));
assert.ok(Math.abs(total - 200 * 0.0014 * 111195 * Math.cos(lat * Math.PI / 180)) < 80);

// GPX
const gpx = `<?xml version="1.0"?><gpx><metadata><name>Test &amp; Tour</name></metadata><trk><trkseg>
<trkpt lat="50.0" lon="8.0"><ele>1</ele></trkpt><trkpt lon='8.001' lat='50.0'/><trkpt lat="50.0" lon="8.001"/><trkpt lat="x" lon="1"/><trkpt lat="50.001" lon="8.002"></trkpt></trkseg></trk></gpx>`;
const p = g.parseGpx(gpx);
assert.equal(p.name, 'Test & Tour'); assert.equal(p.pts.length, 3);
assert.equal(g.parseGpx('<gpx><rte><rtept lat="1" lon="2"/><rtept lat="1.1" lon="2"/></rte></gpx>').pts.length, 2);

// Vereinfachen: gerade Linie -> 2 Punkte; Knick bleibt
assert.equal(g.simplify(pts, 3).length, 2);
const bent = [...pts.slice(0, 100), ...pts.slice(100).map(([x]) => [x, lat + (x - (8 + 100 * step)) * 0.9])];
assert.ok(g.simplify(bent, 3).length >= 3);

// Projektion: Punkt 150 m nördlich von km 10
const mid = g.pointAt(pts, cum, 10000);
const q = [mid[0], mid[1] + 150 / 111195];
const pr = g.project(pts, cum, q);
console.log('proj', pr);
assert.ok(Math.abs(pr.d - 150) < 2); assert.ok(Math.abs(pr.s - 10000) < 5);
// eingeschränkter Bereich liefert gleiche Werte
const i0 = g.segIndex(cum, 9000), i1 = g.segIndex(cum, 11000) + 1;
assert.ok(Math.abs(g.project(pts, cum, q, i0, i1).s - 10000) < 5);

// Slice
const sl = g.sliceRoute(pts, cum, 2500, 7500);
const sc = g.cumulative(sl);
assert.ok(Math.abs(sc.at(-1) - 5000) < 5, 'slice len ' + sc.at(-1));
const sl0 = g.sliceRoute(pts, cum, total, total + 5000);
assert.ok(sl0.length >= 2);

// Chunks
const ch = g.chunkLine(pts, 6000, 120);
console.log('chunks', ch.length, ch.map((c) => c.length));
assert.ok(ch.length >= 3);
for (let i = 1; i < ch.length; i++) assert.deepEqual(ch[i][0], ch[i - 1].at(-1));
assert.equal(ch.flat().length - (ch.length - 1), pts.length);
const ch2 = g.chunkLine(pts, 1e9, 50); assert.ok(ch2.every((c) => c.length <= 50));

// Overpass-Abfrage
const qq = buildQuery(['water', 'super', 'bakery', 'cafe', 'shelter'], aroundLine(500, [[8.1, 50.2], [8.2, 50.21]]));
console.log(qq);
assert.ok(qq.includes('around:500,50.2,8.1,50.21,8.2'));
assert.ok(qq.includes('["amenity"~"^(drinking_water|cafe|shelter)$"]'));
assert.ok(qq.includes('["shop"~"^(supermarket|convenience|bakery)$"]'));
assert.ok(qq.includes('["tourism"~"^(alpine_hut|wilderness_hut)$"]'));
assert.ok(buildQuery(['view'], aroundPoint(1000, 50, 8)).includes('["tourism"="viewpoint"]'));

// Zuordnung
assert.equal(classify({ amenity: 'drinking_water' }), 'water');
assert.equal(classify({ tourism: 'camp_site' }), 'camp');
assert.equal(classify({ shop: 'car' }), null);
const poi = elementToPoi({ type: 'way', id: 5, center: { lat: 1, lon: 2 }, tags: { shop: 'bakery', name: 'Bäckerei X', opening_hours: 'Mo-Fr 06:00-18:00' } });
assert.deepEqual(poi, { id: 'w5', la: 1, lo: 2, c: 'bakery', n: 'Bäckerei X', o: 'Mo-Fr 06:00-18:00' });

// Overpass-Client: Fallback + Fehler
let calls = [];
const fake = async (url) => { calls.push(url); if (calls.length === 1) return { ok: false, status: 504 }; return { ok: true, json: async () => ({ elements: [{ id: 1 }] }) }; };
assert.deepEqual(await overpass('q', undefined, fake), [{ id: 1 }]);
assert.equal(calls.length, 2);
await assert.rejects(overpass('q', undefined, async () => ({ ok: true, json: async () => ({ remark: 'runtime error: Query timed out', elements: [] }) })));

// Neue Kategorien
assert.equal(classify({ highway: 'bus_stop' }), 'bus');
assert.equal(classify({ railway: 'tram_stop' }), 'tram');
assert.equal(classify({ railway: 'halt' }), 'station');
assert.equal(classify({ canoe: 'put_in;egress' }), 'putin');
assert.equal(classify({ leisure: 'slipway', canoe: 'put_in' }), 'putin');
assert.equal(classify({ leisure: 'slipway' }), 'slip');
assert.equal(classify({ waterway: 'lock_gate' }), 'lock');
assert.equal(classify({ waterway: 'weir' }), 'weir');
assert.equal(classify({ canoe: 'portage' }), 'portage');
assert.equal(classify({ leisure: 'bathing_place' }), 'bath');
assert.equal(classify({ amenity: 'charging_station' }), null, 'Auto-Ladesäule ist kein E-Bike-Punkt');
assert.equal(classify({ amenity: 'charging_station', bicycle: 'yes' }), 'charge');
const q2 = buildQuery(['charge', 'bus', 'putin'], aroundPoint(300, 50, 8));
console.log(q2);
assert.ok(q2.includes('["amenity"="charging_station"]["bicycle"="yes"]'));
assert.ok(q2.includes('["highway"="bus_stop"]'));
assert.ok(q2.includes('["canoe"~"^(put_in|egress|put_in;egress)$"]'));
assert.equal(new Set(CATS.map((c) => c.id)).size, CATS.length, 'doppelte Kategorie-IDs');
for (const c of CATS) assert.ok(GROUPS.some((g) => g[0] === c.g), 'Gruppe fehlt: ' + c.id);
console.log('Kategorien:', CATS.length);

// Offline-Kacheln: 20 km gerade Strecke
const [tx, ty] = tileXY(8, 50, 10); assert.deepEqual([tx, ty], [534, 347]);
const t14 = corridorTiles(pts, 14, 14, 1000);
const t16 = corridorTiles(pts, 16, 16, 1000);
console.log('Kacheln z14/z16:', t14.length, t16.length);
assert.ok(t14.length > 15 && t14.length < 80);
assert.ok(t16.length > t14.length * 4 && t16.length < 1500);
assert.equal(new Set(t14.map((t) => t.join('/'))).size, t14.length);
const est = estimate(pts, 15, 1000, [SRC.osm, SRC.seamark]);
assert.ok(est.count > 0 && est.mb > 0);
assert.equal(fillUrl(SRC.sat.tiles[0], 9, 5, 7), 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/9/7/5.jpg');
// Satellit hat max. Zoom 14: höhere Stufen werden nicht geladen
assert.equal(tileUrls(corridorTiles(pts, 15, 16, 500), [SRC.sat]).length, 0);
console.log('Alle Unit-Tests ok');
