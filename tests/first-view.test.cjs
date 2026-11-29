'use strict';
// The studio's first map view (owner, 2026-11-30: "lic로 로그인하면 첫 화면이 너무 가까운데.....zoom7로잡고 … 전국지도가 한번에
// 보이게 해달라니까"): the whole country at zoom 7, and the map has a minZoom of its own. Without one Leaflet takes the
// smallest minZoom of its tile layers; when the cadastral layer (minZoom 16) was the only one (the Kakao base map draws
// outside Leaflet) the map jumped to zoom 16 where it stood.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'solar_pathfinder.html'), 'utf8');
const views = [...html.matchAll(/L\.map\("map", \{([^}]*)\}\)\.setView\(\[([\d.]+), ([\d.]+)\], ([^;]+)\);/g)];
assert.equal(views.length, 1, 'one first view');
const [, options, lat, lng, zoom] = views[0];
assert.equal(zoom.trim(), '7', 'zoom 7 on every screen: the whole country at once');
assert.deepEqual([Number(lat), Number(lng)], [36.0, 127.7], 'centred on the country (제주 to the DMZ)');
const minZoom = Number((options.match(/minZoom:\s*(\d+)/) || [])[1]);
const maxZoom = Number((options.match(/maxZoom:\s*(\d+)/) || [])[1]);
assert.equal(minZoom, 6, 'the map sets its own minZoom');
assert.equal(maxZoom, 21);
assert.ok(minZoom <= 7, 'the first view is inside the zoom range');

// Leaflet 1.9 (_updateZoomLevels): a map without its own minZoom is zoomed in to the smallest minZoom of its tile layers.
const layers = fs.readFileSync(path.join(root, 'assets', 'pathfinder', 'map-layers.js'), 'utf8');
const cadastralMin = Number((layers.match(/minZoom:(\d+),maxZoom:21/) || [])[1]);
assert.equal(cadastralMin, 16, 'the cadastral layer shows from zoom 16');
function zoomAfterLayers(mapMinZoom, start, layerMins) {
  const layersMin = layerMins.length ? Math.min(...layerMins) : undefined;
  return mapMinZoom === undefined && layersMin && start < layersMin ? layersMin : start;
}
assert.equal(zoomAfterLayers(undefined, 8, [cadastralMin]), 16, 'before: the cadastral layer alone pulled the map to zoom 16');
assert.equal(zoomAfterLayers(minZoom, 7, [cadastralMin]), 7, 'now: the first view stays');
// The only other places that zoom are a user's own actions (address search, a reservoir chosen from the list).
assert.equal((html.match(/\.setView\(/g) || []).length, 5, 'no new automatic map move');
console.log('PASS first view: the whole country at zoom 7; the map keeps it when the cadastral layer is the only tile layer');
