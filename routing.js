/* Catchment explorer for Damascus.
   Engine: loads a compact street network built from OpenStreetMap (see data/build_network.py),
   snaps points to the nearest street, and runs Dijkstra to find the streets reachable within a given time.
   UI: Leaflet map, shown only on routing.html. */
(function (root) {
  'use strict';

  var MASK = { walk: 3, bike: 12, car: 48 };
  var FWD = { walk: 1, bike: 4, car: 16 };
  var BWD = { walk: 2, bike: 8, car: 32 };
  var SPEED_WALK = 5 / 3.6;   // m/s
  var SPEED_BIKE = 15 / 3.6;  // m/s
  var LAT0 = 33.5, LON0 = 36.3;
  var KY = 110574, KX = 111320 * Math.cos(LAT0 * Math.PI / 180);
  var CELL = 250;

  function px(lon) { return (lon - LON0) * KX; }
  function py(lat) { return (lat - LAT0) * KY; }

  var Engine = {};

  Engine.parse = function (buf) {
    var dv = new DataView(buf);
    var hl = dv.getUint32(0, true);
    var head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    var o = 4 + hl, nn = head.nodes, ne = head.edges, ng = head.geom;
    var n = {};
    n.head = head;
    var ni = new Int32Array(buf, o, nn * 2); o += nn * 8;
    n.nlon = new Float64Array(nn); n.nlat = new Float64Array(nn);
    for (var i = 0; i < nn; i++) { n.nlon[i] = ni[2 * i] / 1e6; n.nlat[i] = ni[2 * i + 1] / 1e6; }
    var eu = new Uint32Array(buf, o, ne * 4); o += ne * 16;
    var ef = new Float32Array(buf, eu.byteOffset, ne * 4);
    n.U = new Uint32Array(ne); n.V = new Uint32Array(ne); n.L = new Float32Array(ne); n.G = new Uint32Array(ne);
    for (i = 0; i < ne; i++) { n.U[i] = eu[4 * i]; n.V[i] = eu[4 * i + 1]; n.L[i] = ef[4 * i + 2]; n.G[i] = eu[4 * i + 3]; }
    var ea = new Uint8Array(buf, o, ne * 4); o += ne * 4;
    n.flags = new Uint8Array(ne); n.kmh = new Uint8Array(ne);
    for (i = 0; i < ne; i++) { n.flags[i] = ea[4 * i]; n.kmh[i] = ea[4 * i + 1]; }
    var gi = new Int32Array(buf, o, Math.max(ng, 1) * 2);
    n.glon = new Float64Array(ng); n.glat = new Float64Array(ng);
    for (i = 0; i < ng; i++) { n.glon[i] = gi[2 * i] / 1e6; n.glat[i] = gi[2 * i + 1] / 1e6; }
    n.ng = ng; n.nn = nn; n.ne = ne;
    n.arcs = {};
    buildGrid(n);
    return n;
  };

  Engine.edgePts = function (n, e) {
    var s = n.G[e], t = e + 1 < n.ne ? n.G[e + 1] : n.ng;
    var pts = [[n.nlon[n.U[e]], n.nlat[n.U[e]]]];
    for (var j = s; j < t; j++) pts.push([n.glon[j], n.glat[j]]);
    pts.push([n.nlon[n.V[e]], n.nlat[n.V[e]]]);
    return pts;
  };

  // cumulative distances along an edge polyline, scaled so the total equals the stored length
  function profile(n, e) {
    var pts = Engine.edgePts(n, e), cum = [0], i, tot = 0;
    for (i = 1; i < pts.length; i++) {
      var dx = px(pts[i][0]) - px(pts[i - 1][0]), dy = py(pts[i][1]) - py(pts[i - 1][1]);
      tot += Math.sqrt(dx * dx + dy * dy); cum.push(tot);
    }
    var k = tot > 0 ? n.L[e] / tot : 1;
    for (i = 0; i < cum.length; i++) cum[i] *= k;
    return { pts: pts, cum: cum };
  }

  function pointAt(pr, d) {
    var cum = pr.cum, pts = pr.pts, i = 1;
    if (d <= 0) return pts[0].slice();
    while (i < cum.length && cum[i] < d) i++;
    if (i >= cum.length) return pts[pts.length - 1].slice();
    var t = (d - cum[i - 1]) / Math.max(cum[i] - cum[i - 1], 1e-9);
    return [pts[i - 1][0] + t * (pts[i][0] - pts[i - 1][0]), pts[i - 1][1] + t * (pts[i][1] - pts[i - 1][1])];
  }

  // polyline between two offsets along an edge (offsets in metres from u), in travel order
  function partial(pr, a, b) {
    var out = [pointAt(pr, a)], i;
    if (b >= a) { for (i = 0; i < pr.cum.length; i++) if (pr.cum[i] > a && pr.cum[i] < b) out.push(pr.pts[i]); }
    else { for (i = pr.cum.length - 1; i >= 0; i--) if (pr.cum[i] < a && pr.cum[i] > b) out.push(pr.pts[i]); }
    out.push(pointAt(pr, b));
    return out;
  }

  function buildGrid(n) {
    var xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity, i;
    for (i = 0; i < n.nn; i++) {
      var x = px(n.nlon[i]), y = py(n.nlat[i]);
      if (x < xmin) xmin = x; if (x > xmax) xmax = x; if (y < ymin) ymin = y; if (y > ymax) ymax = y;
    }
    n.gx0 = xmin - 1000; n.gy0 = ymin - 1000;
    n.gnx = Math.ceil((xmax - xmin + 2000) / CELL) + 1; n.gny = Math.ceil((ymax - ymin + 2000) / CELL) + 1;
    var cells = new Map();
    function add(key, e) {
      var a = cells.get(key);
      if (!a) { cells.set(key, [e]); } else if (a[a.length - 1] !== e) a.push(e);
    }
    for (var e = 0; e < n.ne; e++) {
      var pts = Engine.edgePts(n, e);
      for (i = 1; i < pts.length; i++) {
        var x0 = px(pts[i - 1][0]), y0 = py(pts[i - 1][1]), x1 = px(pts[i][0]), y1 = py(pts[i][1]);
        var cx0 = Math.floor((Math.min(x0, x1) - n.gx0) / CELL), cx1 = Math.floor((Math.max(x0, x1) - n.gx0) / CELL);
        var cy0 = Math.floor((Math.min(y0, y1) - n.gy0) / CELL), cy1 = Math.floor((Math.max(y0, y1) - n.gy0) / CELL);
        for (var cy = cy0; cy <= cy1; cy++) for (var cx = cx0; cx <= cx1; cx++) add(cy * n.gnx + cx, e);
      }
    }
    n.cells = cells;
  }

  // nearest point on any street open to the mode; returns null if none within maxDist metres
  Engine.snap = function (n, mode, lon, lat, maxDist) {
    maxDist = maxDist || 1200;
    var x = px(lon), y = py(lat), mask = MASK[mode];
    var cx = Math.floor((x - n.gx0) / CELL), cy = Math.floor((y - n.gy0) / CELL);
    var best = null, bd = Infinity, R = Math.ceil(maxDist / CELL) + 1, r, i, j, e;
    for (r = 0; r <= R; r++) {
      if (best && bd <= (r - 1) * CELL) break;
      for (var gy = cy - r; gy <= cy + r; gy++) for (var gx = cx - r; gx <= cx + r; gx++) {
        if (Math.max(Math.abs(gx - cx), Math.abs(gy - cy)) !== r) continue;
        var list = n.cells.get(gy * n.gnx + gx);
        if (!list) continue;
        for (i = 0; i < list.length; i++) {
          e = list[i];
          if (!(n.flags[e] & mask)) continue;
          var pts = Engine.edgePts(n, e);
          for (j = 1; j < pts.length; j++) {
            var ax = px(pts[j - 1][0]), ay = py(pts[j - 1][1]), bx = px(pts[j][0]), by = py(pts[j][1]);
            var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
            var t = l2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / l2 : 0;
            t = Math.max(0, Math.min(1, t));
            var qx = ax + t * dx, qy = ay + t * dy, d = Math.hypot(x - qx, y - qy);
            if (d < bd) { bd = d; best = { e: e, seg: j, t: t, dist: d }; }
          }
        }
      }
    }
    if (!best || bd > maxDist) return null;
    var pr = profile(n, best.e);
    var off = pr.cum[best.seg - 1] + best.t * (pr.cum[best.seg] - pr.cum[best.seg - 1]);
    var p = pointAt(pr, off);
    return { e: best.e, off: off, lon: p[0], lat: p[1], dist: bd, mode: mode };
  };

  function perMeter(n, mode, e) {   // seconds per metre on edge e
    if (mode === 'walk') return (n.flags[e] & 64 ? 2 : 1) / SPEED_WALK;
    if (mode === 'bike') return 1 / SPEED_BIKE;
    return 3.6 / Math.max(n.kmh[e], 5);
  }

  function arcsFor(n, mode) {
    if (n.arcs[mode]) return n.arcs[mode];
    var cnt = new Uint32Array(n.nn + 1), e, f = FWD[mode], b = BWD[mode];
    for (e = 0; e < n.ne; e++) {
      if (n.flags[e] & f) cnt[n.U[e] + 1]++;
      if (n.flags[e] & b) cnt[n.V[e] + 1]++;
    }
    for (var i = 0; i < n.nn; i++) cnt[i + 1] += cnt[i];
    var m = cnt[n.nn], to = new Uint32Array(m), cost = new Float32Array(m), ed = new Uint32Array(m), fill = cnt.slice(0, n.nn);
    for (e = 0; e < n.ne; e++) {
      var c = n.L[e] * perMeter(n, mode, e), k;
      if (n.flags[e] & f) { k = fill[n.U[e]]++; to[k] = n.V[e]; cost[k] = c; ed[k] = e * 2; }
      if (n.flags[e] & b) { k = fill[n.V[e]]++; to[k] = n.U[e]; cost[k] = c; ed[k] = e * 2 + 1; }
    }
    return (n.arcs[mode] = { start: cnt, to: to, cost: cost, ed: ed });
  }

  // binary min-heap on (cost, node)
  function Heap() { this.k = []; this.v = []; }
  Heap.prototype.push = function (key, val) {
    var k = this.k, v = this.v, i = k.length; k.push(key); v.push(val);
    while (i > 0) { var p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  };
  Heap.prototype.pop = function () {
    var k = this.k, v = this.v, topK = k[0], topV = v[0], lk = k.pop(), lv = v.pop(), n = k.length;
    if (n > 0) {
      var i = 0;
      for (;;) {
        var c = 2 * i + 1; if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return [topK, topV];
  };

  // start nodes for a snapped point: leaving along the edge towards u or v
  function startNodes(n, snap) {
    var e = snap.e, mode = snap.mode, pm = perMeter(n, mode, e), out = [];
    if (n.flags[e] & BWD[mode]) out.push([n.U[e], snap.off * pm]);
    if (n.flags[e] & FWD[mode]) out.push([n.V[e], (n.L[e] - snap.off) * pm]);
    return out;
  }

  function dijkstra(n, mode, sources, maxCost, stopNodes) {
    var A = arcsFor(n, mode), dist = new Float64Array(n.nn).fill(Infinity), prev = new Int32Array(n.nn).fill(-1);
    var done = new Uint8Array(n.nn), h = new Heap(), i, left = stopNodes ? stopNodes.length : 0;
    for (i = 0; i < sources.length; i++) {
      if (sources[i][1] < dist[sources[i][0]]) { dist[sources[i][0]] = sources[i][1]; h.push(sources[i][1], sources[i][0]); }
    }
    while (h.k.length) {
      var t = h.pop(), c = t[0], u = t[1];
      if (done[u]) continue;
      done[u] = 1;
      if (c > maxCost) break;
      if (stopNodes && stopNodes.indexOf(u) >= 0) { left--; if (left <= 0) break; }
      for (var a = A.start[u]; a < A.start[u + 1]; a++) {
        var v = A.to[a], nc = c + A.cost[a];
        if (nc < dist[v]) { dist[v] = nc; prev[v] = a; h.push(nc, v); }
      }
    }
    return { dist: dist, prev: prev, arcs: A };
  }

  function srcOf(arcs, n, a) {   // start node of arc a
    var ed = arcs.ed[a], e = ed >> 1;
    return (ed & 1) ? n.V[e] : n.U[e];
  }

  // ---- route between two snapped points ----
  Engine.route = function (n, a, b) {
    var mode = a.mode, pm;
    var src = startNodes(n, a), best = Infinity, via = null;
    // same edge, direct travel
    if (a.e === b.e) {
      pm = perMeter(n, mode, a.e);
      if (b.off >= a.off && (n.flags[a.e] & FWD[mode])) { best = (b.off - a.off) * pm; via = { direct: true }; }
      else if (b.off < a.off && (n.flags[a.e] & BWD[mode])) { best = (a.off - b.off) * pm; via = { direct: true }; }
    }
    var eb = b.e; pm = perMeter(n, mode, eb);
    var entries = [];   // [node, extra cost, side]; side 'u' means the edge is entered at its u end
    if (n.flags[eb] & FWD[mode]) entries.push([n.U[eb], b.off * pm, 'u']);
    if (n.flags[eb] & BWD[mode]) entries.push([n.V[eb], (n.L[eb] - b.off) * pm, 'v']);
    var stops = entries.map(function (x) { return x[0]; });
    var r = dijkstra(n, mode, src, Infinity, stops.length ? stops : null);
    for (var i = 0; i < entries.length; i++) {
      var tot = r.dist[entries[i][0]] + entries[i][1];
      if (tot < best) { best = tot; via = { entry: entries[i][0], side: entries[i][2] }; }
    }
    if (!isFinite(best)) return null;
    var line = [], dist = 0;
    var pa = profile(n, a.e), pb = profile(n, b.e);
    if (via.direct) {
      line = partial(pa, a.off, b.off); dist = Math.abs(b.off - a.off);
    } else {
      var node = via.entry, arcsList = [];
      while (r.prev[node] >= 0) { arcsList.push(r.prev[node]); node = srcOf(r.arcs, n, r.prev[node]); }
      arcsList.reverse();
      var startNode = node;
      if (startNode === n.U[a.e] && (n.flags[a.e] & BWD[mode])) { line = partial(pa, a.off, 0); dist += a.off; }
      else { line = partial(pa, a.off, n.L[a.e]); dist += n.L[a.e] - a.off; }
      for (i = 0; i < arcsList.length; i++) {
        var ed = r.arcs.ed[arcsList[i]], e = ed >> 1, pr = profile(n, e), seg = (ed & 1) ? partial(pr, n.L[e], 0) : partial(pr, 0, n.L[e]);
        line = line.concat(seg.slice(1)); dist += n.L[e];
      }
      var last = via.side === 'u' ? partial(pb, 0, b.off) : partial(pb, n.L[eb], b.off);
      line = line.concat(last.slice(1)); dist += via.side === 'u' ? b.off : n.L[eb] - b.off;
    }
    return { seconds: best, meters: dist, line: line, mode: mode };
  };

  // ---- catchment around a snapped point ----
  Engine.catchment = function (n, a, maxSec, bandSec) {
    var mode = a.mode, r = dijkstra(n, mode, startNodes(n, a), maxSec, null), dist = r.dist;
    var f = FWD[mode], b = BWD[mode], nb = Math.ceil(maxSec / bandSec);
    var bands = []; for (var k = 0; k < nb; k++) bands.push([]);
    var km = new Float64Array(nb), cellMin = new Map();
    var cellSize = mode === 'walk' ? 60 : mode === 'bike' ? 100 : 200;
    var step = mode === 'car' ? 80 : 40;
    for (var e = 0; e < n.ne; e++) {
      var fl = n.flags[e];
      if (!(fl & MASK[mode])) continue;
      var tu = dist[n.U[e]], tv = dist[n.V[e]], isOrigin = e === a.e;
      if (!isFinite(tu) && !isFinite(tv) && !isOrigin) continue;
      var L = n.L[e], pm = perMeter(n, mode, e), canF = fl & f, canB = fl & b;
      var pr = profile(n, e);
      // resample polyline: vertices plus extra points so spacing <= step
      var pts = [], offs = [];
      for (var i = 0; i < pr.pts.length; i++) {
        if (i > 0) {
          var gap = pr.cum[i] - pr.cum[i - 1], m = Math.ceil(gap / step);
          for (var q = 1; q < m; q++) { var d = pr.cum[i - 1] + gap * q / m; offs.push(d); pts.push(pointAt(pr, d)); }
        }
        offs.push(pr.cum[i]); pts.push(pr.pts[i]);
      }
      var times = offs.map(function (d) {
        var t = Infinity;
        if (canF && isFinite(tu)) t = Math.min(t, tu + d * pm);
        if (canB && isFinite(tv)) t = Math.min(t, tv + (L - d) * pm);
        if (isOrigin) {
          if (d >= a.off && canF) t = Math.min(t, (d - a.off) * pm);
          if (d < a.off && canB) t = Math.min(t, (a.off - d) * pm);
        }
        return t;
      });
      var cur = null, curBand = -1;
      for (i = 1; i < pts.length; i++) {
        var tm = (times[i - 1] + times[i]) / 2;
        if (!(tm <= maxSec) || !isFinite(tm)) { cur = null; curBand = -1; continue; }
        var bi = Math.min(nb - 1, Math.floor(tm / bandSec));
        var segLen = offs[i] - offs[i - 1];
        km[bi] += segLen / 1000;
        if (bi !== curBand || !cur) { cur = [pts[i - 1]]; bands[bi].push(cur); curBand = bi; }
        cur.push(pts[i]);
        var mx = (px(pts[i - 1][0]) + px(pts[i][0])) / 2, my = (py(pts[i - 1][1]) + py(pts[i][1])) / 2;
        var key = Math.floor(mx / cellSize) + ',' + Math.floor(my / cellSize);
        var old = cellMin.get(key);
        if (old === undefined || bi < old) cellMin.set(key, bi);
      }
    }
    var cells = [], areaKm2 = new Float64Array(nb), per = cellSize * cellSize / 1e6;
    cellMin.forEach(function (bi, key) {
      var p = key.split(','), cx = +p[0], cy = +p[1];
      cells.push([bi, LON0 + cx * cellSize / KX, LAT0 + cy * cellSize / KY, LON0 + (cx + 1) * cellSize / KX, LAT0 + (cy + 1) * cellSize / KY]);
      areaKm2[bi] += per;
    });
    return { bands: bands, km: Array.prototype.slice.call(km), area: Array.prototype.slice.call(areaKm2), cells: cells, nb: nb, bandSec: bandSec };
  };

  // The network is published as base64 text (gzip-compressed binary), because the host serves only text-like files
  Engine.decode = function (txt) {
    var bin = atob(txt.replace(/\s+/g, '')), u8 = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    if (u8[0] === 0x1f && u8[1] === 0x8b) {
      if (typeof DecompressionStream === 'undefined') throw new Error('this browser cannot unpack the network data');
      var ds = new DecompressionStream('gzip');
      return new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer();
    }
    return Promise.resolve(u8.buffer);
  };
  // The network is embedded in the page (element rtNetData) so that nothing has to be fetched; a separate file is the fallback.
  Engine.load = function (url) {
    var el = typeof document !== 'undefined' && document.getElementById('rtNetData');
    var src = el && el.textContent && el.textContent.length > 1000
      ? Promise.resolve(el.textContent)
      : fetch(url).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); });
    return src.then(Engine.decode).then(Engine.parse);
  };

  root.RoutingEngine = Engine;
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
})(typeof window !== 'undefined' ? window : globalThis);

/* ---------------- user interface ---------------- */
(function () {
  if (typeof document === 'undefined' || !document.getElementById('rtMap') || typeof L === 'undefined') return;
  var E = window.RoutingEngine;
  var NET_URL = 'data/damascus-network.txt';
  var PAL = ['#2d0f5b', '#46338f', '#3a6fa8', '#21a0a0', '#4cc27b', '#a5d94d'];
  var MODE_COLOR = { walk: '#1d6b57', bike: '#2f6fb5', car: '#c97b3d' };
  var MODE_NAME = { walk: 'Walking', bike: 'Cycling', car: 'Driving' };
  var PRESETS = [
    ['Old City (Umayyad Mosque)', 33.5114, 36.3066], ['Marjeh Square', 33.5135, 36.2980],
    ['Al-Hejaz Station', 33.5003, 36.2960], ['Baramkeh', 33.5090, 36.2800], ['Mezzeh', 33.5030, 36.2500]
  ];
  var refit = true, net = null, mode = 'walk', minutes = 15, A = null, B = null, mA = null, mB = null;

  var $ = function (id) { return document.getElementById(id); };
  var map = L.map('rtMap', { preferCanvas: true, scrollWheelZoom: true }).setView([33.5114, 36.3066], 13);
  var esri = L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { attribution: 'Tiles &copy; Esri. Street network &copy; OpenStreetMap contributors', maxZoom: 18 });
  var fallback = L.tileLayer('https://maps.wikimedia.org/osm-intl/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap contributors, tiles by Wikimedia', maxZoom: 18 });
  var fell = false;
  esri.on('tileerror', function () { if (!fell) { fell = true; map.removeLayer(esri); fallback.addTo(map); } });
  esri.addTo(map);
  var canvas = L.canvas({ padding: 0.4 });
  var layer = L.layerGroup().addTo(map);

  function pin(label) { return L.divIcon({ className: 'rt-pin-wrap', html: '<span class="rt-pin">' + label + '</span>', iconSize: [28, 28], iconAnchor: [14, 14] }); }
  function fmtTime(sec) { var m = Math.round(sec / 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; }
  function fmtKm(m) { return (m / 1000).toFixed(m < 10000 ? 2 : 1) + ' km'; }
  function colour(i, nb) { return PAL[Math.round(i * (PAL.length - 1) / Math.max(nb - 1, 1))]; }

  function setHint() {
    var h;
    if (!net) h = 'Loading the street network.';
    else h = A ? 'Drag the marker or click the map to move the start point.' : 'Click the map to place a start point, or pick a place above.';
    $('rtHint').textContent = h;
  }

  function place(which, ll) {
    var m = L.marker(ll, { draggable: true, icon: pin(which), zIndexOffset: 1000 }).addTo(map);
    m.on('dragend', function () { var p = m.getLatLng(); if (which === 'A') A = [p.lat, p.lng]; else B = [p.lat, p.lng]; run(); });
    return m;
  }
  function removeB() { if (mB) { map.removeLayer(mB); mB = null; } B = null; }

  function onPoint(ll) {
    if (!net) return;
    A = ll; if (mA) mA.setLatLng(ll); else mA = place('A', ll); removeB();
    run();
  }
  map.on('click', function (ev) { onPoint([ev.latlng.lat, ev.latlng.lng]); });

  function clear() { layer.clearLayers(); }
  function message(html) { $('rtResult').innerHTML = html; }

  function run() {
    setHint(); clear();
    if (!net || !A) { if (!A) message('<p class="rt-empty">No start point yet.</p>'); return; }
    runCatchment();
  }

  function runCatchment() {
    var s = E.snap(net, mode, A[1], A[0]);
    if (!s) { message('<p class="rt-empty">No ' + MODE_NAME[mode].toLowerCase() + ' street within 1.2 km of this point. Move the marker closer to the city.</p>'); return; }
    var bandMin = minutes <= 5 ? 1 : minutes <= 10 ? 2 : 5, t0 = performance.now();
    var c = E.catchment(net, s, minutes * 60, bandMin * 60);
    c.cells.forEach(function (q) {
      L.rectangle([[q[2], q[1]], [q[4], q[3]]], { renderer: canvas, stroke: false, fillColor: colour(q[0], c.nb), fillOpacity: 0.3, interactive: false }).addTo(layer);
    });
    c.bands.forEach(function (lines, i) {
      if (lines.length) L.polyline(lines.map(function (l) { return l.map(function (p) { return [p[1], p[0]]; }); }), { renderer: canvas, color: colour(i, c.nb), weight: 3, opacity: 0.95, interactive: false }).addTo(layer);
    });
    var cumKm = 0, cumA = 0, rows = '';
    for (var i = 0; i < c.nb; i++) {
      cumKm += c.km[i]; cumA += c.area[i];
      rows += '<tr><td><span class="rt-sw" style="background:' + colour(i, c.nb) + '"></span>within ' + (i + 1) * bandMin + ' min</td><td>' + cumKm.toFixed(cumKm < 100 ? 1 : 0) + ' km</td><td>' + cumA.toFixed(cumA < 10 ? 2 : 1) + ' km&sup2;</td></tr>';
    }
    if (refit && c.cells.length) {
      var w = 180, so = 180, e2 = -180, no = -90;
      c.cells.forEach(function (q) { w = Math.min(w, q[1]); so = Math.min(so, q[2]); e2 = Math.max(e2, q[3]); no = Math.max(no, q[4]); });
      map.fitBounds([[so, w], [no, e2]], { padding: [30, 30], maxZoom: 16 });
    }
    refit = false;
    var moved = s.dist > 40 ? '<p class="rt-note">The start point is ' + Math.round(s.dist) + ' m from the nearest ' + MODE_NAME[mode].toLowerCase() + ' street, so the catchment starts from that street.</p>' : '';
    message('<h4>' + MODE_NAME[mode] + ' catchment, up to ' + minutes + ' minutes</h4><div class="rt-table-wrap"><table class="rt-table"><thead><tr><th>Travel time</th><th>Street length reached</th><th>Area reached</th></tr></thead><tbody>' + rows + '</tbody></table></div>' + moved +
      '<p class="rt-note">Area is counted in small grid cells that contain a reachable street, so it describes where the street network gives access, not the full built-up area.</p>');
  }

  function seg(id, attr, val, fn) {
    Array.prototype.forEach.call($(id).querySelectorAll('button'), function (b) {
      b.classList.toggle('active', b.getAttribute(attr) === val);
      b.setAttribute('aria-pressed', b.getAttribute(attr) === val ? 'true' : 'false');
      if (fn && !b._bound) { b._bound = true; b.addEventListener('click', function () { fn(b.getAttribute(attr)); }); }
    });
  }
  function setMode(m) { mode = m; refit = true; seg('rtMode', 'data-mode', mode); run(); }
  seg('rtMode', 'data-mode', mode, setMode);
  $('rtTime').addEventListener('change', function () { minutes = +this.value; refit = true; run(); });
  $('rtReset').addEventListener('click', function () {
    if (mA) { map.removeLayer(mA); mA = null; } removeB(); A = null; clear(); run();
  });
  var sel = $('rtPreset');
  PRESETS.forEach(function (p, i) { var o = document.createElement('option'); o.value = i; o.textContent = p[0]; sel.appendChild(o); });
  sel.addEventListener('change', function () {
    if (sel.value === '') return;
    var p = PRESETS[+sel.value]; refit = true; onPoint([p[1], p[2]]); map.panTo([p[1], p[2]]); sel.value = '';
  });
  setHint();
  $('rtStatus').textContent = 'Loading the street network.';
  E.load(NET_URL).then(function (n) {
    net = n; $('rtStatus').textContent = '';
    A = [33.5114, 36.3066]; mA = place('A', A); run();
  }).catch(function (err) {
    $('rtStatus').textContent = 'The street network could not be loaded (' + err.message + '). Reload the page to try again.';
  });
})();
