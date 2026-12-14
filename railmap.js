/* Syria rail network map. Lines and stations come from OpenStreetMap (ODbL); the Damascus metro line is indicative only. */
(function () {
  var el = document.getElementById('railMap'), dataEl = document.getElementById('railData');
  if (!el || !dataEl || typeof L === 'undefined') return;
  var D = JSON.parse(dataEl.textContent);
  var map = L.map(el, { scrollWheelZoom: false, zoomSnap: 0.25, minZoom: 6, maxZoom: 15 });
  var base = L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { attribution: 'Tiles &copy; Esri. Rail data &copy; OpenStreetMap contributors', maxZoom: 15 });
  var fb = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap contributors', maxZoom: 15 }), fell = false;
  base.on('tileerror', function () { if (!fell) { fell = true; map.removeLayer(base); fb.addTo(map); } });
  base.addTo(map);
  var STYLE = {
    track: { color: '#1b6b4f', weight: 3, opacity: 0.95 },
    hejaz: { color: '#c8793a', weight: 3, opacity: 0.95 },
    disused: { color: '#8a8a8a', weight: 2, opacity: 0.9, dashArray: '2 6' }
  };
  var layers = {};
  D.lines.forEach(function (f) {
    var cls = f.properties.cls;
    layers[cls] = L.geoJSON(f, { style: function () { return STYLE[cls]; }, interactive: false });
    layers[cls].addTo(map);
  });
  var st = L.layerGroup();
  D.stations.forEach(function (s) {
    var hejaz = s.k === 'hejaz', hide = s.n === 'Baniyas';
    var m = L.circleMarker([s.lat, s.lon], { radius: hejaz ? 6 : 4.5, color: '#14213d', weight: 1.5, fillColor: hejaz ? '#f2c14e' : '#ffffff', fillOpacity: 1 });
    var left = s.n === 'Latakia' || s.n === 'Tartous' || s.n === 'Baniyas';
    if (hejaz) m.bindTooltip(s.n + '<span class="rail-ar">' + s.a + '</span>', { permanent: true, direction: 'left', offset: [-8, 0], className: 'rail-lbl rail-lbl-z' });
    else m.bindTooltip(s.n.replace(' (Qadam)', '') + '<span class="rail-ar">' + s.a + '</span>', { permanent: !hide && s.k === 'city' && !(left && window.innerWidth < 700), direction: left ? 'left' : (s.k === 'border' ? 'top' : 'right'), offset: [left ? -6 : 6, 0], className: 'rail-lbl' });
    m.addTo(st);
  });
  function zl() { el.classList.toggle('rail-z', map.getZoom() >= 10); }
  map.on('zoomend', zl);
  st.addTo(map);
  var metro = L.layerGroup();
  L.polyline(D.metro.line.map(function (p) { return [p[1], p[0]]; }), { color: '#7a3fb0', weight: 4, opacity: 0.9, dashArray: '8 8' }).bindTooltip('Green Line, indicative route (alignment not published)', { sticky: true }).addTo(metro);
  D.metro.termini.forEach(function (t) { L.circleMarker([t[1], t[2]], { radius: 5, color: '#7a3fb0', weight: 2, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(t[0], { direction: 'top' }).addTo(metro); });
  metro.addTo(map);
  var all = L.latLngBounds([[32.35, 35.65], [37.3, 42.3]]);
  var dam = L.latLngBounds([[33.40, 36.12], [33.60, 36.42]]);
  map.setView([34.8, 38.5], 6); zl();
  var groups = { track: layers.track, hejaz: layers.hejaz, disused: layers.disused, stations: st, metro: metro };
  Array.prototype.forEach.call(document.querySelectorAll('[data-rail-layer]'), function (cb) {
    cb.addEventListener('change', function () {
      var g = groups[cb.getAttribute('data-rail-layer')];
      if (cb.checked) g.addTo(map); else map.removeLayer(g);
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-rail-view]'), function (b) {
    b.addEventListener('click', function () {
      map.fitBounds(b.getAttribute('data-rail-view') === 'damascus' ? dam : all, { paddingTopLeft: [50, 10], paddingBottomRight: [70, 10] });
      Array.prototype.forEach.call(document.querySelectorAll('[data-rail-view]'), function (x) { x.classList.toggle('active', x === b); });
    });
  });
  var fitted = false;
  function onSize() {
    if (!el.clientWidth) return;
    map.invalidateSize();
    if (!fitted) { fitted = true; map.fitBounds(all, { paddingTopLeft: [50, 10], paddingBottomRight: [70, 10] }); zl(); }
  }
  if (window.ResizeObserver) new ResizeObserver(onSize).observe(el);
  Array.prototype.forEach.call(document.querySelectorAll('[data-stab]'), function (b) { b.addEventListener('click', function () { setTimeout(onSize, 60); }); });
  map.on('click', function () { map.scrollWheelZoom.enable(); });
  map.on('mouseout', function () { map.scrollWheelZoom.disable(); });
})();
