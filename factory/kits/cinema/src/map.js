// The three valleys in 3D (DESIGN.md 5): real relief from a valley to a city, brass contour lines, her eleven
// cities and her listings as lights. The camera flies a valley -> a valley -> a valley with the page scroll
// (app.js owns the ScrollTrigger and sends 'valleys:progress'). Loaded only on Home and the Neighborhoods hub.
// Quality tiers as in OmniSkipX quality.js: a hardware guess, then a measured frame time. Software renderers, slow
// devices, reduced motion and automated renderers keep the designed still (a render of this scene, made by stills.mjs).
// Review flags: ?q=high|mid|low forces a tier; ?capture=wide|tall renders the still for stills.mjs.
import { WebGLRenderer, Scene, PerspectiveCamera, PlaneGeometry, BufferAttribute, BufferGeometry, Mesh, Points, LineSegments, ShaderMaterial, Color, Vector3, AdditiveBlending, DataTexture, DataUtils, HalfFloatType, Texture, LinearFilter, LinearMipmapLinearFilter } from 'three';
import { TERRAIN, HEIGHTS_TXT, RIVERS_B64, FIELDS_B64, NAMES } from './terrain-data.js';
import { decodeHeights } from './terrain-decode.js';
import { fit, chapterKeys, chapterOf } from './fit.js';

(function () {
  const vs = document.querySelector('[data-valleys]'); if (!vs) return;
  const root = document.documentElement, q = new URLSearchParams(location.search);
  // no silent switch to the still (2026-10-19): every way out says why, on the section and in the console
  const off = (why) => { vs.dataset.glOff = why; window.__mapOff = why; console.info('[valleys] still map: ' + why); };
  const CAPTURE = __REVIEW__ ? q.get('capture') : null;   // review flag for stills.mjs: the launch build defines __REVIEW__ false
  if (root.classList.contains('static') && !CAPTURE) return off('motion is off (static page)');
  // phones get one framed view of the designed still and the cities as chips (v4.1): no live fly under 600 px
  if (!CAPTURE && matchMedia('(max-width: 599px)').matches) return off('narrow screen (under 600 px): phone layout');

  // ---------- tier ----------
  const gpu = (() => { try { const c = document.createElement('canvas'), gl = c.getContext('webgl2'); if (!gl) return null; const e = gl.getExtension('WEBGL_debug_renderer_info'); const n = e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'unknown'; gl.getExtension('WEBGL_lose_context')?.loseContext(); return n; } catch (e) { return null; } })();
  if (!gpu) return off('no WebGL2 in this browser (graphics acceleration off?)');
  const guess = () => {
    if (q.get('q')) return q.get('q');
    const g = gpu.toLowerCase(), mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4;
    if (/swiftshader|llvmpipe|software|basic render|microsoft basic/.test(g)) return 'low';
    if (/mali-[4t]|adreno \(tm\) [3-5]\d\d|powervr|gma/.test(g) || mem <= 2 || cores <= 2) return 'low';
    if (matchMedia('(pointer: coarse)').matches || /intel/.test(g) || mem <= 4) return 'mid';
    return 'high';
  };
  let tier = CAPTURE ? 'high' : guess();
  if (tier === 'low') return off('low tier: ' + gpu);
  const DPR = { high: Math.min(devicePixelRatio || 1, 1.5), mid: Math.min(devicePixelRatio || 1, 1.25) };   // round 2b D26: capped at 1.5

  // ---------- data ----------
  const T = TERRAIN, B = T.bounds, EX = 5.2;                       // 1 unit = 1 km; relief exaggerated 5.2x
  const LAT0 = (B.s + B.n) / 2, KX = 111.32 * Math.cos(LAT0 * Math.PI / 180), KZ = 110.57;
  const HG = decodeHeights(T, HEIGHTS_TXT);
  const toXZ = (lat, lng) => [(lng - B.w) * KX - T.wkm / 2, (B.n - lat) * KZ - T.hkm / 2];
  const hAt = (x, z) => {   // metres, between the four cells around the point
    const fx = Math.max(0, Math.min(T.gw - 1.001, (x + T.wkm / 2) / T.wkm * (T.gw - 1))), fz = Math.max(0, Math.min(T.gh - 1.001, (z + T.hkm / 2) / T.hkm * (T.gh - 1)));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * T.gw + i, h = HG.h;
    return h[k] * (1 - u) * (1 - v) + h[k + 1] * u * (1 - v) + h[k + T.gw] * (1 - u) * v + h[k + T.gw + 1] * u * v;
  };

  // ---------- renderer ----------
  const canvas = vs.querySelector('.v-gl');
  let renderer;
  try { renderer = new WebGLRenderer({ canvas, antialias: tier === 'high', powerPreference: 'high-performance', preserveDrawingBuffer: !!CAPTURE }); }
  catch (e) { return off('3D renderer failed to start: ' + e.message); }
  renderer.setPixelRatio(CAPTURE ? 1.5 : DPR[tier]);
  const scene = new Scene();
  const BG = new Color(0x0E1512); scene.background = BG;
  const camera = new PerspectiveCamera(34, 1, .5, 900);

  // ---------- land ----------
  const geo = new PlaneGeometry(T.wkm, T.hkm, T.gw - 1, T.gh - 1); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, n = pos.count, aH = new Float32Array(n), aW = new Float32Array(n);
  for (let k = 0; k < n; k++) { const water = HG.water[k] === 1; aW[k] = water ? 1 : 0; aH[k] = HG.h[k]; pos.setY(k, water ? -.12 : aH[k] / 1000 * EX); }
  // soften the water mask so the shoreline is a curve, not grid steps
  for (let pass = 0; pass < 2; pass++) { const c = aW.slice(); for (let j = 1; j < T.gh - 1; j++) for (let i = 1; i < T.gw - 1; i++) { let s = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) s += c[(j + b) * T.gw + i + a]; aW[j * T.gw + i] = s / 9; } }
  geo.setAttribute('aW', new BufferAttribute(aW, 1));
  // the heights and their slopes (metres, metres a km east, metres a km south) as one texture. The shader reads
  // it as a smooth surface (a cubic through the cells), so a contour line is a curve and the light has no crease along a row
  // of cells, however near the camera stands.
  const hd = new Uint16Array(n * 4), gx = T.wkm / (T.gw - 1), gz = T.hkm / (T.gh - 1), hk = (i, j) => HG.h[Math.max(0, Math.min(T.gh - 1, j)) * T.gw + Math.max(0, Math.min(T.gw - 1, i))];
  for (let j = 0; j < T.gh; j++) for (let i = 0; i < T.gw; i++) { const k = (j * T.gw + i) * 4; hd[k] = DataUtils.toHalfFloat(hk(i, j)); hd[k + 1] = DataUtils.toHalfFloat((hk(i + 1, j) - hk(i - 1, j)) / (2 * gx)); hd[k + 2] = DataUtils.toHalfFloat((hk(i, j + 1) - hk(i, j - 1)) / (2 * gz)); }
  const hTex = new DataTexture(hd, T.gw, T.gh, undefined, HalfFloatType); hTex.magFilter = hTex.minFilter = LinearFilter; hTex.needsUpdate = true;
  geo.computeVertexNormals();
  const U = { uSun: { value: new Vector3(-.82, .42, .3).normalize() }, uFog: { value: new Color().setRGB(14 / 255, 21 / 255, 18 / 255) }, uFocus: { value: new Vector3(0, 0, 0) }, uFocusR: { value: 70 }, uTime: { value: 0 }, uHalf: { value: [T.wkm / 2, T.hkm / 2] }, uRes: { value: [1, 1] }, uFogR: { value: [200, 380] },
    uField: { value: new DataTexture(new Uint8Array(4), 1, 1) }, uFS: { value: [T.fw, T.fh] }, uH: { value: hTex }, uHS: { value: [T.gw, T.gh] } };
  U.uField.value.needsUpdate = true;
  // the fields and the fine water (terrain-data.js FIELDS_B64, a PNG) reach the shader as one texture, decoded off the page;
  // until it is ready (or where a browser cannot decode it) the land draws without them
  const fieldsReady = (async () => {
    try {
      const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(FIELDS_B64), (c) => c.charCodeAt(0))], { type: 'image/png' }));
      const tx = new Texture(bmp); tx.flipY = false; tx.magFilter = LinearFilter; tx.minFilter = LinearMipmapLinearFilter; tx.needsUpdate = true; U.uField.value = tx;
    } catch (e) { console.info('[valleys] fields and fine water not drawn: ' + (e && e.message || e)); }
  })();
  // the dusk around the valley in focus, the distance fog and the dissolve at the land's edge: one rule for the land and the rivers
  const ATMOS = `uniform vec3 uFog; uniform vec3 uFocus; uniform float uFocusR; uniform vec2 uHalf; uniform vec2 uFogR;
      vec3 atmos(vec3 col, vec3 p, float w){
        float fd = distance(p.xz, uFocus.xz);
        col *= mix(mix(.42, 1.08, 1. - smoothstep(uFocusR * .35, uFocusR, fd)), 1.08, w);   // the valley in focus is lit, the rest falls into dusk; open water (w) keeps one tone in every view, so the Bay never reads as a hole
        float far = length(p - cameraPosition);
        col = mix(col, uFog, smoothstep(uFogR.x, uFogR.y, far));                      // distance fog, scaled to the camera's distance
        // the land dissolves into the exact page colour over a wide band at its edges (and a rounded falloff at the corners),
        // so an edge seen anywhere, even at the horizon, is never a line
        vec2 e = uHalf - abs(p.xz); float edge = smoothstep(0., 46., min(e.x, e.y)); edge *= edge;
        return mix(uFog, col, edge * (1. - smoothstep(.8, 1.0, length(p.xz / uHalf))));
      }`;
  const land = new Mesh(geo, new ShaderMaterial({
    uniforms: U,
    vertexShader: `attribute float aW; varying float vW; varying vec3 vP;
      void main(){ vW = aW; vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uSun; uniform sampler2D uField; uniform vec2 uFS; uniform sampler2D uH; uniform vec2 uHS; varying float vW; varying vec3 vP;
      ${ATMOS}
      float iso(float v, float w){ float d = abs(fract(v - .5) - .5) / max(fwidth(v), 1e-4); return 1. - clamp(d - w, 0., 1.); }
      // a line of a finer interval shows only where its neighbours stand apart on the screen (a map's rule: the nearer, the finer)
      float fine(float v){ return iso(v, 0.) * (1. - smoothstep(.16, .4, fwidth(v))); }
      // the height texture as a smooth surface: a cubic B-spline through the cells, read with four taps
      vec4 land(vec2 p){
        vec2 st = p - .5, f = fract(st), i = floor(st), f2 = f * f, f3 = f2 * f;
        vec2 w0 = (1. - 3. * f + 3. * f2 - f3) / 6., w1 = (4. - 6. * f2 + 3. * f3) / 6., w3 = f3 / 6., g0 = w0 + w1, g1 = 1. - g0;
        vec2 a = (i + w1 / g0 - .5) / uHS, b = (i + w3 / g1 + 1.5) / uHS;
        return g0.y * (g0.x * texture2D(uH, a) + g1.x * texture2D(uH, vec2(b.x, a.y))) + g1.y * (g0.x * texture2D(uH, vec2(a.x, b.y)) + g1.x * texture2D(uH, b));
      }
      void main(){
        vec4 hs = land((vP.xz + uHalf) / (uHalf * 2.) * (uHS - 1.) + .5);
        float vH = hs.x;
        vec3 n = normalize(vec3(-hs.y, 1000. / ${EX.toFixed(1)}${__TEXT__.map.land.s01}`,
  }));
  scene.add(land);

  // ---------- rivers and Delta waterways (USGS NHD flowlines), as ribbons laid on the land ----------
  // RIVERS_B64: a line is its stream order, its point count, its first point on a 8192 lattice of the box, then int8 steps.
  // Drawn wider than life so a river reads from 80 km away: 210 m at order 5, 70 m more for each order above it.
  {
    const rb = Uint8Array.from(atob(RIVERS_B64), (c) => c.charCodeAt(0)), rp = [], rs = [], ri = [];
    for (let o = 0; o < rb.length;) {
      const ord = rb[o], cnt = rb[o + 1] | rb[o + 2] << 8; let x = rb[o + 3] | rb[o + 4] << 8, y = rb[o + 5] | rb[o + 6] << 8; o += 7;
      const pts = [[x, y]]; for (let i = 1; i < cnt; i++, o += 2) { x += rb[o] << 24 >> 24; y += rb[o + 1] << 24 >> 24; pts.push([x, y]); }
      const km = pts.map(([a, b]) => [(a / 8191 - .5) * T.wkm, (b / 8191 - .5) * T.hkm]), hw = .105 + .035 * (ord - 5), base = rp.length / 3;
      km.forEach(([px, pz], i) => {
        const a = km[Math.max(0, i - 1)], b = km[Math.min(cnt - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, y0 = hAt(px, pz) / 1000 * EX + .05;
        rp.push(px - dz / L * hw, y0, pz + dx / L * hw, px + dz / L * hw, y0, pz - dx / L * hw); rs.push(-1, 1);
        if (i) ri.push(base + i * 2 - 2, base + i * 2 - 1, base + i * 2, base + i * 2 - 1, base + i * 2 + 1, base + i * 2);
      });
    }
    const rg = new BufferGeometry(); rg.setAttribute('position', new BufferAttribute(new Float32Array(rp), 3)); rg.setAttribute('aS', new BufferAttribute(new Float32Array(rs), 1)); rg.setIndex(ri);
    scene.add(new Mesh(rg, new ShaderMaterial({
      uniforms: { uFog: U.uFog, uFocus: U.uFocus, uFocusR: U.uFocusR, uHalf: U.uHalf, uFogR: U.uFogR, },
      vertexShader: 'attribute float aS; varying float vS; varying vec3 vP; void main(){ vS = aS; vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `${ATMOS} varying float vS; varying vec3 vP;
        void main(){ gl_FragColor = vec4(atmos(vec3(.62, .52, .36), vP, 0.), (1. - smoothstep(.45, 1., abs(vS))) * .7); }`,
      transparent: true, depthWrite: false, side: 2, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    })));
  }
  // ---------- the named elements (terrain-data.js NAMES: USGS GNIS summits and the Delta, the rivers' GNIS names from NHD) ----------
  const peakGeo = new BufferGeometry(), peaks = [];
  const named = NAMES.map((l) => { const [x, z] = toXZ(l.ll[0], l.ll[1]); const el = document.createElement('span'); el.className = 'v-name v-name-' + l.k; el.textContent = l.n; el.style.visibility = 'hidden'; vs.querySelector('.v-pins').append(el); return { el, n: l.n, k: l.k, p: new Vector3(x, hAt(x, z) / 1000 * EX + (l.k === 'peak' ? .35 : .1), z) }; });
  {
    const pg = peakGeo; pg.setAttribute('position', new BufferAttribute(new Float32Array(named.filter((k) => k.k === 'peak').flatMap((k) => [k.p.x, k.p.y, k.p.z])), 3));
    // an open triangle with its point up, the map sign of a summit, in the brass of the contour lines (gl_PointCoord runs down the screen, so y is turned)
    named.forEach((k) => { if (k.k === 'peak') peaks.push(k); });
    const pts = new Points(pg, new ShaderMaterial({ uniforms: { uPix: { value: renderer.getPixelRatio() } }, vertexShader: 'uniform float uPix; void main(){ gl_PointSize = 13. * uPix; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'void main(){ vec2 p = 1. - gl_PointCoord * 2.; float d = max(abs(p.x) * 1.73 + p.y, -p.y) - .78; float a = 1. - smoothstep(.0, .14, abs(d) - .1); if (a < .02) discard; gl_FragColor = vec4(.91, .78, .55, a); }', transparent: true, depthWrite: false, depthTest: false }));
    scene.add(pts);
  }
  // the label rule for a named element: a summit's name stands above its mark (or right, left or below it), a water's name on its point; a name gives way
  // to every city name and to the names placed before it (summits, the Delta, then the rivers), and never leaves the panel
  const placeNames = (placed, W, H) => { for (const k of named) {
    const v = k.p.clone().project(camera), x = (v.x * .5 + .5) * W, y = (-v.y * .5 + .5) * H; if (!k.w) { k.w = k.el.offsetWidth; k.h = k.el.offsetHeight; }
    const ok = (b) => v.z < 1 && b[0] > 1 && b[2] < W - 1 && b[1] > 1 && b[3] < H - 1 && !placed.some((q2) => b[0] < q2[2] + 24 && b[2] > q2[0] - 24 && b[1] < q2[3] + 4 && b[3] > q2[1] - 4);
    const b = (k.k === 'peak' ? [[x - k.w / 2, y - 10 - k.h, x + k.w / 2, y - 10], [x + 12, y - k.h / 2, x + 12 + k.w, y + k.h / 2], [x - 12 - k.w, y - k.h / 2, x - 12, y + k.h / 2], [x - k.w / 2, y + 10, x + k.w / 2, y + 10 + k.h]] : [[x - k.w / 2, y - k.h / 2, x + k.w / 2, y + k.h / 2]]).find(ok), on = !!b;
    k.on = on; k.sx = x; k.sy = y; k.el.style.visibility = on ? '' : 'hidden'; if (on) { k.el.style.transform = `translate3d(${b[0].toFixed(1)}px, ${b[1].toFixed(1)}px, 0)`; placed.push(b); }
  }
    // one rule (HEAD 17:12): a summit whose name gives way is hidden with its name, so no mark stands unnamed (a hidden mark is drawn far below the land)
    const at = peakGeo.attributes.position; peaks.forEach((k, i) => { const y = k.on ? k.p.y : -9999; if (at.getY(i) !== y) { at.setY(i, y); at.needsUpdate = true; } });
  };

  // ---------- lights: her cities (brass) and her listings (warm white) ----------
  const pins = [...vs.querySelectorAll('.v-pin')].map((el) => { const [lat, lng] = el.dataset.ll.split(',').map(Number); const [x, z] = toXZ(lat, lng); const y = hAt(x, z) / 1000 * EX; return { el, x, z, y, v: +el.dataset.ch || 0, p: new Vector3(x, y + 4, z) }; });   // data-ch: the chapter of the city's valley (build.mjs pin), as the words' li.v-ch
  const homes = (vs.dataset.homes || '').split(';').filter(Boolean).map((s) => { const [lat, lng] = s.split(',').map(Number); const [x, z] = toXZ(lat, lng); return [x, hAt(x, z) / 1000 * EX + .15, z]; }).filter(([x, , z]) => Math.abs(x) < T.wkm / 2 - 40 && Math.abs(z) < T.hkm / 2 - 40);
  const glowMat = (size, color) => new ShaderMaterial({
    uniforms: { uSize: { value: size }, uColor: { value: new Color(color) }, uTime: U.uTime, uRes: U.uRes, uPix: { value: renderer.getPixelRatio() } },
    vertexShader: `${__TEXT__.map.glowMat.vertexShader}`,
    fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ float d = length(gl_PointCoord - .5) * 2.; float core = smoothstep(.22, .0, d); float halo = exp(-d * d * 5.) * .55; float a = (core + halo) * vA; if (a < .01) discard; gl_FragColor = vec4(uColor * (core * 1.6 + halo), a); }`,
    transparent: true, depthWrite: false, blending: AdditiveBlending,
  });
  const ptsGeo = (arr) => { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(arr.flat()), 3)); g.setAttribute('aSeed', new BufferAttribute(Float32Array.from(arr, (_, i) => (i * .618) % 1), 1)); return g; };
  // one chapter per VALLEYS row (data-views: name, colour, camera view); each valley's cities light in its colour
  const VIEWS = JSON.parse(vs.dataset.views || '[]');
  // glows: the review's handle on every city light (J5 proof T9, T10 draw the still with and without them)
  const byColor = new Map(), glows = []; pins.forEach((p) => { const c = VIEWS[p.v]?.color || '#E7C891'; if (!byColor.has(c)) byColor.set(c, []); byColor.get(c).push([p.x, p.y + .2, p.z]); });
  byColor.forEach((pts, c) => { const g = new Points(ptsGeo(pts), glowMat(24, c)); scene.add(g); if (__REVIEW__) glows.push(g); });
  if (homes.length) scene.add(new Points(ptsGeo(homes), glowMat(10, 0xFFF1D6)));
  // a thin beam of light above each city, fading upwards
  const bg = new BufferGeometry(), bp = [], bt = [];
  pins.forEach((p) => { bp.push(p.x, p.y, p.z, p.x, p.y + 4, p.z); bt.push(0, 1); });
  bg.setAttribute('position', new BufferAttribute(new Float32Array(bp), 3)); bg.setAttribute('aT', new BufferAttribute(new Float32Array(bt), 1));
  scene.add(new LineSegments(bg, new ShaderMaterial({ vertexShader: 'attribute float aT; varying float vT; void main(){ vT = aT; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying float vT; void main(){ gl_FragColor = vec4(vec3(.91,.78,.55), (1. - vT) * .85); }', transparent: true, depthWrite: false, blending: AdditiveBlending })));

  // ---------- camera story ----------
  const P = { over: [[-2, 150, 110], [2, 0, -6], 36, 170], ch: [] };   // [camera position, target, fov, focus radius]; ch[i] = the pose of VALLEYS row i
  // v5.3 (Lead: "too much dark sky above the land"): each pose is built from its chapter's cities for the map panel:
  // az = bearing from the target to the camera (0 north, 90 east), pitch below the horizon, fov, shift along the view and
  // side across it (km), fr = the lit radius. The overview is typed here (it is no valley); a valley's view is its VALLEYS row
  // (places.mjs, sent in data-views), so a new valley is a row and nothing else. The distance fits the cities' spread to the
  // panel (with a margin), so the horizon stays out of frame.
  const OVER = { az: 160, pitch: 72, fov: 40, shift: -4, fr: 170 };
  if (__REVIEW__ && q.get('az')) { OVER.az = +q.get('az'); VIEWS.forEach((v) => { v.view.az = +q.get('az'); }); }   // review flag (stills only, not in the launch build): the same view from another bearing
  const compose = (v, c, aspect) => {
    const cs = v < 0 ? pins : pins.filter((p) => p.v === v), cx = cs.reduce((a, p) => a + p.x, 0) / cs.length, cz = cs.reduce((a, p) => a + p.z, 0) / cs.length;
    const az = c.az * Math.PI / 180, ux = Math.sin(az), uz = -Math.cos(az), fx = -ux, fz = -uz, rx = -fz, rz = fx;
    const as = cs.map((p) => (p.x - cx) * rx + (p.z - cz) * rz), bs = cs.map((p) => (p.x - cx) * fx + (p.z - cz) * fz);
    const w = Math.max(...as) - Math.min(...as), dpt = Math.max(...bs) - Math.min(...bs);
    const pi = c.pitch * Math.PI / 180, vf = c.fov * Math.PI / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * aspect);
    const D = Math.max((w / 2 + 6) / Math.tan(hf / 2), ((dpt / 2) * Math.sin(pi) + 6) / Math.tan(vf / 2), 26);
    const tx = cx + fx * (c.shift || 0) + rx * (c.side || 0), tz = cz + fz * (c.shift || 0) + rz * (c.side || 0);
    return [[tx + ux * D * Math.cos(pi), D * Math.sin(pi), tz + uz * D * Math.cos(pi)], [tx, 0, tz], c.fov, c.fr];
  };
  VIEWS.forEach((v, i) => { P.ch[i] = compose(i, v.view, 1.6); });
  const recompose = (aspect) => { P.over.splice(0, 4, ...compose(-1, OVER, aspect)); VIEWS.forEach((v, i) => P.ch[i].splice(0, 4, ...compose(i, v.view, aspect))); };
  const KEYS = chapterKeys(VIEWS.length).map(([p, i]) => [p, i < 0 ? P.over : P.ch[i]]);   // the fly ends where it began, on the overview beside the words
  const ease = (t) => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;
  function poseAt(p) {
    let i = 0; while (i < KEYS.length - 2 && p > KEYS[i + 1][0]) i++;
    const [p0, A] = KEYS[i], [p1, Bk] = KEYS[i + 1], t = ease(Math.max(0, Math.min(1, (p - p0) / Math.max(1e-6, p1 - p0))));
    return { pos: A[0].map((v, k) => lerp(v, Bk[0][k], t)), tgt: A[1].map((v, k) => lerp(v, Bk[1][k], t)), fov: lerp(A[2], Bk[2], t), fr: lerp(A[3], Bk[3], t) };
  }
  const cur = poseAt(0), ptr = { x: 0, y: 0, sx: 0, sy: 0 };
  const LIM = [T.wkm / 2 - 30, T.hkm / 2 - 30];             // the camera stays at least 30 km inside the land
  window.__mapDebug = { poseAt, LIM, half: [T.wkm / 2, T.hkm / 2], KEYS: () => KEYS, cam: camera, P, pins: pins.map((p) => ({ v: p.v, x: p.x, z: p.z, y: p.y, city: p.el.dataset.city })), homes };
  if (__REVIEW__) window.__mapDebug.glow = { set visible(on) { glows.forEach((g) => { g.visible = on; }); } };   // review only (not in the launch build): proof/map-diablo.test.mjs draws the still with and without the city glow
  // review measure (v5.3): the share of the panel above the land ("sky": the page colour, the fog and the dissolved land
  // edge all read as sky). Renders the current view and reads it back in the same task; per column, the rows from the top
  // down to the first pixel that is not the page colour. Returns the mean and the 90th percentile over the columns.
  window.__mapDebug.sky = (T0 = 24) => {   // T0: how far from the page colour a pixel must be to read as relief (dusk valley floors are near it)
    renderer.render(scene, camera);
    const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const cols = [];
    for (let x = 0; x < w; x += 4) { let y = h - 1; for (; y >= 0; y--) { const i = (y * w + x) * 4; if (Math.max(Math.abs(px[i] - 14), Math.abs(px[i + 1] - 21), Math.abs(px[i + 2] - 18)) > T0) break; } cols.push((h - 1 - y) / h); }
    cols.sort((a, b) => a - b);
    return { mean: cols.reduce((a, c) => a + c, 0) / cols.length, p90: cols[Math.floor(cols.length * .9)] };
  };
  // the same, by geometry (no colour judgement): a screen row is sky when its ray from the camera misses the land, meets it
  // past half of the edge's dissolve band, or meets it where the distance fog is nearly complete
  if (__REVIEW__) window.__mapDebug.skyGeo = () => {   // review builds only (no launch gate reads it): the launch build stays under its weight limit with the VALLEYS chapters in
    const o = new Vector3(), d = new Vector3(), cols = [], N = 60, fogEnd = U.uFogR.value[1] * .85, hx = T.wkm / 2 - 23, hz = T.hkm / 2 - 23;
    for (let i = 0; i <= N; i++) {
      const nx = -1 + 2 * i / N; let k = 0;
      for (; k < 200; k++) {
        const ny = 1 - 2 * k / 200;
        o.set(nx, ny, -1).unproject(camera); d.set(nx, ny, 1).unproject(camera).sub(o).normalize();
        if (d.y >= -1e-4) continue;
        const t = -o.y / d.y, x = o.x + d.x * t, z = o.z + d.z * t;
        if (Math.abs(x) > hx || Math.abs(z) > hz || t > fogEnd) continue;
        break;
      }
      cols.push(k / 200);
    }
    cols.sort((a, b) => a - b);
    return { mean: cols.reduce((a, c) => a + c, 0) / cols.length, p90: cols[Math.floor(cols.length * .9)] };
  };
  let target = 0, W = 1, H = 1, aspect = 1;
  vs.addEventListener('valleys:progress', (e) => { target = e.detail; });
  addEventListener('pointermove', (e) => { ptr.x = e.clientX / innerWidth * 2 - 1; ptr.y = e.clientY / innerHeight * 2 - 1; }, { passive: true });

  function resize() {
    W = canvas.clientWidth || innerWidth; H = canvas.clientHeight || innerHeight; aspect = W / H;
    recompose(aspect);   // v5.3: every pose fits the panel's aspect
    renderer.setSize(W, H, false); camera.aspect = aspect; camera.updateProjectionMatrix(); U.uRes.value = [W, H];
    pins.forEach((p) => { ownSide(p); p.w = 0; });   // labels are measured again, each on its own side
  }
  const v3 = new Vector3(), vw = { z: 1, x: 0, y: 0, set: false };
  // round 1 D28: easing is time-based (the same flight at 60 Hz and 120 Hz): k = 1 - exp(-dt * rate)
  let lastT = 0, settled = false;
  // round 1 D10: labels in priority order (data-pri) for the collision pass; each label's size is measured once
  const byPri = pins.slice().sort((a, b) => (+a.el.dataset.pri) - (+b.el.dataset.pri));
  const OFF = { r: '-7px, -50%', rl: '-7px, -50%', l: 'calc(-100% + 7px), -50%', b: '-50%, -7px', t: '-50%, calc(-100% + 7px)' };
  // v5.2: a label's box around its light, as app.js (the same anchors and sizes)
  // 17 px up or down (15 before): a light in the row of this pin then blocks the place above or the place below, never both (at 15 both were
  // blocked while the light stood within 1 px of the row, and the name fell back on that light: T8, a city on a city, 13% of the drift)
  // a second row, 26 px up or down, for a name with no place in the first (T8, the a valley drift: a city and a city stood on a neighbour's light)
  const DIAG = { tr: [9, -17], br: [9, 17], tl: [-9, -17], bl: [-9, 17], tr2: [9, -26], br2: [9, 26], tl2: [-9, -26], bl2: [-9, 26] };   // a name above or below and beside its light: where its text starts (right) or ends (left), from the light's point
  const boxOf = (p, a) => a === 'l' ? [7 - p.w, -p.h / 2, 7, p.h / 2] : a === 'b' ? [-p.w / 2, -7, p.w / 2, p.h - 7] : a === 't' ? [-p.w / 2, 7 - p.h, p.w / 2, 7] : [-7, -p.h / 2, p.w - 7, p.h / 2];
  const lblBox = (p, a) => { const b = boxOf(p, a); return [p.sx + b[0], p.sy + b[1], p.sx + b[2], p.sy + b[3]]; };
  const panel = canvas.parentElement;
  const sidePad = () => (/90deg/.test(getComputedStyle(panel).maskImage || getComputedStyle(panel).webkitMaskImage || '') ? Math.round(W * .07) : 0);
  function frame(now, snap, quiet) {
    const dt = lastT ? Math.min(.1, Math.max(0, (now - lastT) / 1000)) : 1 / 60; lastT = now;
    const want = poseAt(target), k = snap ? 1 : 1 - Math.exp(-dt * 6.4), kp = 1 - Math.exp(-dt * 4.5);
    let moved = 0;
    for (let i = 0; i < 3; i++) { moved = Math.max(moved, Math.abs(want.pos[i] - cur.pos[i]), Math.abs(want.tgt[i] - cur.tgt[i])); cur.pos[i] = lerp(cur.pos[i], want.pos[i], k); cur.tgt[i] = lerp(cur.tgt[i], want.tgt[i], k); }
    cur.fov = lerp(cur.fov, want.fov, k); cur.fr = lerp(cur.fr, want.fr, k);
    ptr.sx += (ptr.x - ptr.sx) * kp; ptr.sy += (ptr.y - ptr.sy) * kp;
    settled = moved < .02 && Math.abs(ptr.x - ptr.sx) < .01 && Math.abs(ptr.y - ptr.sy) < .01;
    // tall screens: the same land fits by climbing more than by backing away, so the camera stays over the land
    const fh = 1, fv = 1;   // v5.3: the poses already fit the panel's aspect (compose), so no extra climb on tall panels
    const t = now / 1000, drift = CAPTURE ? 0 : 1;
    let px = cur.tgt[0] + (cur.pos[0] - cur.tgt[0]) * fh + (Math.sin(t * .13) * 1.6 + ptr.sx * 2.2) * drift;
    let py = cur.tgt[1] + (cur.pos[1] - cur.tgt[1]) * fv - ptr.sy * 1.2 * drift;
    let pz = cur.tgt[2] + (cur.pos[2] - cur.tgt[2]) * fh + Math.cos(t * .11) * 1.2 * drift;
    // guard: the camera never stands past the land (bounds minus a margin); a clamped camera climbs by what it lost
    const cx = Math.max(-LIM[0], Math.min(LIM[0], px)), cz = Math.max(-LIM[1], Math.min(LIM[1], pz));
    py += Math.hypot(px - cx, pz - cz) * .8; px = cx; pz = cz;
    camera.position.set(px, py, pz); camera.lookAt(cur.tgt[0], cur.tgt[1], cur.tgt[2]);
    const dist = Math.hypot(px - cur.tgt[0], py - cur.tgt[1], pz - cur.tgt[2]); U.uFogR.value = [dist * 1.25, dist * 2.3];
    const fov = cur.fov; if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    U.uFocus.value.set(cur.tgt[0], 0, cur.tgt[2]); U.uFocusR.value = cur.fr; U.uTime.value = CAPTURE ? 0 : t;
    // v5.2: framing by data (src/fit.js, the still uses the same rule): the active valley's cities (all eleven on the
    // overview), labels included, inside the map panel with a margin. Measured on a clean projection, applied as zoom + shift.
    const ch = chapterOf(target, VIEWS.length);
    const act = ch < 0 ? pins : pins.filter((p) => p.v === ch);
    camera.zoom = 1; camera.clearViewOffset(); camera.updateProjectionMatrix();
    const pts = [];
    for (const p of act) { v3.copy(p.p).project(camera); if (v3.z >= 1) continue; if (!p.w) { p.w = p.el.offsetWidth; p.h = p.el.offsetHeight; } const b = boxOf(p, p.el.dataset.a || 'r'); pts.push({ x: (v3.x * .5 + .5) * W, y: (-v3.y * .5 + .5) * H, l: b[0], t: b[1], r: b[2], b: b[3] }); }
    // J5: a city's glow is never cut by the panel's edge. The view's own cities are framed with their glow whole: its disc is 2500 / distance px, a little past
    // where glowMat's edge rule starts to dim a light. a glow of ANOTHER valley is no longer taken into the frame (with 30 cities each one
    // taken in brought the next to the edge, four rounds did not end it, and the view backed away from its own valley): glowMat dims it out at the edge instead
    for (const p of act) { v3.set(p.x, p.y + .2, p.z); const r = 2500 / camera.position.distanceTo(v3); v3.project(camera); if (v3.z < 1) pts.push({ x: (v3.x * .5 + .5) * W, y: (-v3.y * .5 + .5) * H, l: -r, t: -r, r, b: r }); }
    if (pts.length) {
      const m = Math.round(Math.max(14, Math.min(36, Math.min(W, H) * .05)));
      const mv = CAPTURE ? Math.round(H * .12) : m;   // the still keeps room above and below: on phones its top and bottom fade (style.css), and no city stands there
      const g = fit(pts, { w: W, h: H, pad: [mv, m, mv, m + sidePad()] }, { sMin: .45, sMax: 1.6 });
      const ex = g.dx - W / 2 * (1 - g.s), ey = g.dy - H / 2 * (1 - g.s), ko = snap || !vw.set ? 1 : 1 - Math.exp(-dt * 5);
      vw.z += (g.s - vw.z) * ko; vw.x += (ex - vw.x) * ko; vw.y += (ey - vw.y) * ko; vw.set = true;
    }
    camera.zoom = vw.z; camera.setViewOffset(W, H, -vw.x, -vw.y, W, H); camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    if (quiet) return;
    // the city names follow their lights; a name never sits under the fixed header (it fades out within header + 12 px)
    const top = canvas.getBoundingClientRect().top, hb = document.querySelector('.hdr-bar'), safe = (hb ? hb.offsetHeight : 88) + 12;   // the header may return at any moment
    for (const p of pins) {
      v3.copy(p.p).project(camera);
      const on = v3.z < 1 && Math.abs(v3.x) <= 1 && Math.abs(v3.y) <= 1;
      const under = top + (-v3.y * .5 + .5) * H - 12 < safe;
      if (under !== p.under) { p.under = under; p.el.classList.toggle('is-under', under); }
      p.sx = (v3.x * .5 + .5) * W; p.sy = (-v3.y * .5 + .5) * H;
      const a0 = p.el.dataset.a || 'r', right = a0 === 'r' || a0 === 'rl';
      if (!p.w) { p.w = p.el.offsetWidth; p.h = p.el.offsetHeight; }
      const fl = right && p.sx + boxOf(p, a0)[2] > W - 2;   // a right-hand label that would leave the panel sits left of its light
      if (fl !== p.fl) { p.fl = fl; p.el.classList.toggle('flip', fl); p.w = 0; }
      p.a = fl ? 'l' : a0;
      if (!p.w) { p.w = p.el.offsetWidth; p.h = p.el.offsetHeight; }
      if (on !== p.on) { p.on = on; p.el.style.visibility = on ? '' : 'hidden'; }
    }
    // , every city is named: a name that would meet one placed before it (or leave the panel) takes another side
    // of its light: the side it stood on last, its own side, then right, left, above and below; failing that, the one name in its way takes another side. Only a name with no place after that is hidden (CSS
    // .lbl-off, shown on hover and focus); window.__mapNames counts them for the proof.
    // J5 names fixer: a city's name never lies on the ground light of another city or on a summit's mark (obs); only a name with no other place may
    const placed = [...vs.__cr || []], obs = [], sq = (p, r, g) => { v3.copy(p).project(camera); if (v3.z < 1) { const x = (v3.x * .5 + .5) * W, y = (-v3.y * .5 + .5) * H, b = [x - r, y - r, x + r, y + r]; b.g = g; obs.push(b); } };
    for (const p of pins) sq(v3.set(p.x, p.y, p.z), 10, p);
    for (const k of peaks) if (k.on !== false) sq(k.p, 9, k);   // a summit mark that is hidden (placeNames) is in no name's way
    const actFirst = byPri.slice().sort((a, b) => ((ch < 0 || a.v === ch) ? 0 : 1) - ((ch < 0 || b.v === ch) ? 0 : 1));
    const free = (b, lax) => !(b[0] < 1 || b[2] > W - 1 || b[1] < 1 || b[3] > H - 1 || (lax ? placed : placed.concat(obs)).some((q) => q.g !== b.p && b[0] < q[2] - 1 && b[2] > q[0] + 1 && b[1] < q[3] - 1 && b[3] > q[1] + 1));   // boxes may touch (1 px of rounding), never overlap (as the still)
    let hidden = 0;
    const live = actFirst.filter((p) => {
      if (!p.wr) {   // a name's size beside its light and above or below it, measured once
        const cl = p.el.classList, now = 'a-' + (p.s || p.el.dataset.a); cl.remove(now, 'flip'); cl.add('a-r'); p.wr = p.el.offsetWidth; p.hr = p.el.offsetHeight; p.sp = p.el.querySelector('span'); p.tw = p.sp.offsetWidth; p.tx = p.sp.offsetLeft; cl.remove('a-r'); cl.add('a-t'); p.wc = p.el.offsetWidth; p.hc = p.el.offsetHeight; cl.remove('a-t'); cl.add(now);
      }
      p.to = null; if (p.on && !p.under) return true;
      if (p.off) { p.off = false; p.el.classList.remove('lbl-off'); } p.to = p.s || p.a; return false;
    });
    const box = (p, a) => { const d = DIAG[a]; if (d) { const l = p.sx + (d[0] > 0 ? d[0] : d[0] - p.tw), c = [l, p.sy + d[1] - p.hr / 2, l + p.tw, p.sy + d[1] + p.hr / 2]; c.p = p; return c; } const b = boxOf(a === 't' || a === 'b' ? { w: p.wc, h: p.hc } : { w: p.wr, h: p.hr }, a), c = [p.sx + b[0], p.sy + b[1], p.sx + b[2], p.sy + b[3]]; c.p = p; return c; };
    // more places for a name (HEAD 17:07): beside, above and below its light, then above right, below right, above left and below left of it (the name alone moves, its ring stays on the light)
    const SIDES = ['r', 'l', 't', 'b', 'tr', 'br', 'tl', 'bl', 'tr2', 'br2', 'tl2', 'bl2'], meet = (b, q) => b[0] < q[2] - 1 && b[2] > q[0] + 1 && b[1] < q[3] - 1 && b[3] > q[1] + 1, put = (p, a) => { p.to = a; placed.push(box(p, a)); };
    for (const p of live) if (free(box(p, p.a))) put(p, p.a);   // first every name that is free on its own side, by priority
    for (const p of live) if (!p.to) { const s = [p.s, ...SIDES].find((a) => a && free(box(p, a))); if (s) put(p, s); }
    // then a name still without a place asks the one name in its way to take another side
    for (const p of live) if (!p.to) for (const a of SIDES) {
      const b = box(p, a), hs = placed.concat(obs).filter((q) => q.g !== p && meet(b, q)), q = hs.length === 1 && hs[0].p; if (!q || b[0] < 1 || b[2] > W - 1 || b[1] < 1 || b[3] > H - 1) continue;
      placed.splice(placed.indexOf(hs[0]), 1);
      const s2 = SIDES.find((s) => s !== q.to && free(box(q, s)) && !meet(box(q, s), b));
      if (s2) { put(q, s2); put(p, a); break; } placed.push(hs[0]);
    }
    for (const p of live) if (!p.to) { const s = SIDES.find((a) => free(box(p, a), 1)); if (s) put(p, s); }   // no place clear of every light and mark: the city is named all the same (HEAD 17:12: no city light in view without its name)
    for (const p of pins) {
      const hit = !p.to, a = p.to || p.a;
      if (a !== p.s) { p.el.classList.remove('a-' + (p.s || p.el.dataset.a), 'flip'); p.el.classList.add('a-' + a); p.s = a; const d = DIAG[a]; if (p.sp) p.sp.style.transform = d ? `translate(${d[0] > 0 ? d[0] + 7 - p.tx : d[0] + 7 - p.tx - p.tw}px, ${d[1]}px)` : ''; }
      const tf = `translate3d(${p.sx.toFixed(1)}px, ${p.sy.toFixed(1)}px, 0) translate(${OFF[a] || OFF.r})`;
      if (tf !== p.tf) { p.tf = tf; p.el.style.transform = tf; }
      if (!p.on || p.under) continue;
      if (hit !== !!p.off) { p.off = hit; p.el.classList.toggle('lbl-off', hit); }
      if (hit) hidden++;
    }
    // a named element also keeps clear of every city light (the light stands on the ground, its name at the top of its beam)
    placed.push(...obs.filter((q) => !q.g.n));
    window.__mapNames = { cities: pins.length, hidden };
    placeNames(placed, W, H);
    if (__REVIEW__) window.__mapObs = obs.filter((q) => !q.g.n || q.g.on).map((q) => [...q, q.g.n || q.g.el.dataset.city]);   // for proof/map-names.test.mjs: the lights and the summit marks that are drawn
  }

  // ---------- boot: prepare at idle time after load (never while the visitor scrolls), run only while on screen ----------
  // Shaders compile in parallel where the browser supports it (compileAsync); the frame-time test renders a few frames
  // without touching the page (quiet), so nothing moves on the still while it runs.
  function bench(n = 6) {
    const gl = renderer.getContext(), px = new Uint8Array(4), times = [];
    for (let i = 0; i < n; i++) { const t0 = performance.now(); frame(performance.now(), true, true); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); if (i > 1) times.push(performance.now() - t0); }
    return times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
  }
  // v5.3: label sides that differ in the 3D (its overview is seen from the south-south-east, the still from above the bay)
  // measured at 1024 px: a city's name met a city's, a city's met a city's. 2026-10-19 (owner): below its light, a city's
  // name sat on its own ground light and beam in the a valley view; to the left, no city light touches it (scratchpad
  // a city.mjs: 32 chapter views, Home and the hub, 1024 to 1904 px; above hid it behind a city's at 1024)
  const A3 = __DATA__.map.sideOverrides;
  // review flag ?a3=a city:l,a city:t tries other 3D sides without a rebuild (scratchpad a city.mjs measures them)
  if (q.get('a3')) q.get('a3').split(',').forEach((kv) => { const [c, side] = kv.split(':'); if (c && /^(r|l|t|b|rl)$/.test(side)) A3[c] = side; });
  const ownSide = (p) => { if (p.s) { p.el.classList.remove('a-' + p.s); p.el.classList.add('a-' + p.el.dataset.a); p.s = null; if (p.sp) p.sp.style.transform = ''; } if (!p.off) p.el.classList.remove('lbl-off'); p.wr = 0; };   // lbl-off: the still (app.js) may have hidden a name before the 3D took the pins
  const sides = (on) => pins.forEach((p) => { ownSide(p); const c = p.el.dataset.city, to = A3[c]; if (!to) return; p.a2d ||= p.el.dataset.a; const a = on ? to : p.a2d; p.el.classList.remove('a-' + p.el.dataset.a); p.el.classList.add('a-' + a); p.el.dataset.a = a; p.w = 0; });
  function giveUp() { sides(false); renderer.dispose(); renderer.forceContextLoss?.(); vs.classList.remove('is-gl'); pins.forEach((p) => { p.el.style.transform = ''; p.el.style.visibility = ''; p.el.classList.remove('lbl-off', 'flip'); }); window.__declutter?.(); }
  let running = false, visible = false, ok = false, ready = null;
  const idle = () => new Promise((r) => ('requestIdleCallback' in window ? requestIdleCallback(() => r(), { timeout: 2000 }) : setTimeout(r, 600)));
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
  // any error while preparing keeps the designed still and says why (an unhandled rejection used to leave no reason)
  function prepare() {
    return ready || (ready = prepareOnce().catch((e) => { off('3D map failed while preparing: ' + (e && e.message || e)); try { giveUp(); } catch (e2) { /* already torn down */ } return false; }));
  }
  function prepareOnce() {
    return (async () => {
      resize();
      try { await renderer.compileAsync(scene, camera); } catch (e) { /* older three/browser: compiled on first render */ }
      await idle();
      let ms = bench();
      if (ms > 26 && tier === 'high') { await idle(); tier = 'mid'; renderer.setPixelRatio(DPR.mid); resize(); ms = bench(); }
      // a slower graphics card draws fewer pixels before the still takes over (the owner's Quadro M1200 at 1523x718@1.25 measured 29.6 ms at mid)
      for (const pr of [1, .8]) { if (ms <= 30 || renderer.getPixelRatio() <= pr) continue; await idle(); tier = 'mid@' + pr; renderer.setPixelRatio(pr); resize(); ms = bench(); }
      window.__map = { tier, gpu, ms: +ms.toFixed(1), pr: renderer.getPixelRatio() };
      if (ms > 30) { off('too slow: ' + ms.toFixed(1) + ' ms a frame at the lowest sharpness'); giveUp(); return false; }
      ok = true; return true;
    })();
  }
  function run() {
    if (!ok || running || !visible) return;
    if (!vs.classList.contains('is-gl')) { sides(true); vs.classList.add('is-gl'); vs.dispatchEvent(new Event('valleys:gl')); }
    running = true;
    // round 2b D26: every tier draws at 30 fps while the camera is settled (no visible change, half the GPU work)
    let drawn = 0, n30 = 0, t30 = 0;
    const loop = (now) => { if (!visible) { running = false; return; } if (!(settled && now - drawn < 32)) { drawn = now; frame(now); if (settled) { n30++; if (now - t30 > 2000) { window.__mapFps = Math.round(n30 * 1000 / (now - t30)); n30 = 0; t30 = now; } } } requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  async function capture() {
    canvas.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;opacity:1;z-index:999';
    await fieldsReady;
    resize(); target = +q.get('p') || 0; frame(0, true); await nextFrame(); frame(0, true); frame(0, true);   // the last frame draws what the pass before it decided (a hidden summit mark); ?p= the chapter (0 = the overview), for the map stills
    window.__capture = { url: canvas.toDataURL('image/jpeg', .9), w: canvas.width, h: canvas.height, pins: Object.fromEntries(pins.map((p) => [p.el.dataset.city, [+(p.sx / W * 100).toFixed(2), +(p.sy / H * 100).toFixed(2)]])), names: named.filter((k) => k.on).map((k) => [k.n, k.k, +(k.sx / W * 100).toFixed(2), +(k.sy / H * 100).toFixed(2)]), cities: window.__mapNames };
  }
  addEventListener('resize', () => { if (vs.classList.contains('is-gl')) resize(); });
  if (CAPTURE) { capture(); return; }
  const afterLoad = () => idle().then(prepare).then(run);
  if (document.readyState === 'complete') afterLoad(); else addEventListener('load', afterLoad, { once: true });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) prepare().then(run); }, { rootMargin: '50% 0px' }).observe(vs);
})();
