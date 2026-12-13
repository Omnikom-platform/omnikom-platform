import { T } from './pack.mjs';
// the open data behind the relief map, one row for each data folder that terrain.mjs caches under .deps.
// build.mjs prints the line on the map (mapCredit) and the rows of CREDITS.md (creditRows) from this table, so a source
// is named in both or in neither; proof/map-relief.test.mjs (T3) fails when a data folder has no row.
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { PACK_DIR } from './pack.mjs';
const { TERRAIN } = await import(pathToFileURL(path.join(PACK_DIR, 'src', 'terrain-data.js')).href);   // the client's terrain data is pack data
export const SOURCES = [
  { dir: 'terrain-tiles', what: 'Elevation', credit: 'USGS 3DEP and SRTM', source: 'AWS Terrain Tiles (terrarium, zoom 10), whose sources include USGS 3DEP and NASA SRTM', url: T("map_sources.SOURCES.url") },
  { dir: 'nhd', what: 'Rivers, Delta channels and lakes', credit: 'USGS NHD', source: 'USGS National Hydrography Dataset (hydro.nationalmap.gov)', url: T("map_sources.SOURCES.url_2") },
  { dir: 'cdl', what: 'Farm fields', credit: 'USDA NASS Cropland Data Layer', source: `USDA National Agricultural Statistics Service, Cropland Data Layer ${TERRAIN.cdl}`, url: T("map_sources.SOURCES.url_3") },
  { dir: 'gnis', what: 'Names of summits, rivers and the Delta', credit: 'USGS GNIS', source: 'USGS Geographic Names Information System (carto.nationalmap.gov)', url: T("map_sources.SOURCES.url_4") },
];
export const mapCredit = () => `<p class="v-credit">Map data: ${SOURCES.map((r) => r.credit).join(', ')}</p>`;
export const creditRows = () => SOURCES.map((r) => `  - ${r.what}: ${r.source}, ${r.url}`).join('\n');
