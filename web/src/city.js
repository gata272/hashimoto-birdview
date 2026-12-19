// 橋本駅南口・鳥の視点
// PLATEAU LOD1 建物（city.bin）をマージした1メッシュで描き、
// 夕方/夜の光・霞・手続き型の点灯窓でミニチュア感を抑える。
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export const HOME = {
  // data coords: x=east, y=north(m). three: x=east, z=-north, y=up
  cam: new THREE.Vector3(26, 39, 148),     // 南口の通り上空 約52m
  target: new THREE.Vector3(-34, 9, -55),   // 駅方向（北）を見る
};

const DUSK = {
  fog: new THREE.Color(0xd8a37c),
  sun: new THREE.Color(0xffb37a), sunI: 2.3,
  hemiSky: new THREE.Color(0x9db4cc), hemiGround: new THREE.Color(0x6b5546),
  hemiI: 1.35, exposure: 1.05,
};
// 霧の濃さ（設定画面で切替）。標準は従来の見え方そのまま。
export const FOG_LEVELS = {
  none:     { near: 9000, far: 20000 },
  thin:     { near: 620,  far: 3300 },
  standard: { near: 210,  far: 1350 },
  thick:    { near: 85,   far: 620 },
};
const NIGHT = {
  fog: new THREE.Color(0x232b3f),
  sun: new THREE.Color(0x8fa8cc), sunI: 0.35,
  hemiSky: new THREE.Color(0x35435f), hemiGround: new THREE.Color(0x1d1a20),
  hemiI: 0.55, exposure: 1.0,
};

function parseCity(buf) {
  const dv = new DataView(buf);
  let o = 4;
  const nb = dv.getUint32(o, true); o += 4;
  const nr = dv.getUint32(o, true); o += 4;
  const buildings = [];
  for (let i = 0; i < nb; i++) {
    const n = dv.getUint8(o); o += 1;
    const base = dv.getInt16(o, true) / 10; o += 2;
    const top = dv.getInt16(o, true) / 10; o += 2;
    const seed = dv.getUint8(o); o += 1;
    const pts = [];
    for (let j = 0; j < n; j++) {
      pts.push([dv.getInt16(o, true) / 10, dv.getInt16(o + 2, true) / 10]);
      o += 4;
    }
    buildings.push({ pts, base, top, seed });
  }
  const roads = [];
  for (let i = 0; i < nr; i++) {
    const n = dv.getUint8(o); o += 1;
    const pts = [];
    for (let j = 0; j < n; j++) {
      pts.push([dv.getInt16(o, true) / 10, dv.getInt16(o + 2, true) / 10]);
      o += 4;
    }
    roads.push(pts);
  }
  return { buildings, roads };
}

function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

// 棟ごとの静かな色差（暖灰〜淡いベージュ、彩度は落とす）
function tint(seed, roof) {
  const h = (seed * 2654435761 % 1000) / 1000;
  const h2 = (seed * 40503 % 1000) / 1000;
  if (roof) {
    // 壁より暗く、棟ごとにばらつく暖灰。夕日を受ける面として壁と区別する
    const v = 0.34 + h * 0.15;
    return [v * 1.04, v * 0.96, v * 0.88];
  }
  const v = 0.62 + h * 0.20;
  return [v * (1.0 + h2 * 0.05), v * 0.94, v * (0.86 - h2 * 0.05)];
}

function buildBuildings(buildings) {
  const pos = [], nor = [], col = [], uvw = [], seedA = [], wallA = [];
  let roofTris = 0, roofFallbacks = 0;
  const push = (x, y, z, nx, ny, nz, c, u, v, seed, wall) => {
    pos.push(x, y, z); nor.push(nx, ny, nz); col.push(...c);
    uvw.push(u, v); seedA.push(seed / 255); wallA.push(wall);
  };
  for (const b of buildings) {
    let pts = b.pts;
    if (signedArea(pts) < 0) pts = [...pts].reverse(); // CCW in xy
    const bottom = Math.min(b.base, -3.2); // 地面(-2.6)より下まで壁を伸ばし隙間をなくす
    const top = Math.max(b.top, bottom + 2);
    const cw = tint(b.seed, false), cr = tint(b.seed, true);
    let u = (b.seed % 37) * 1.7;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < 0.05) continue;
      // CCW polygon: outward normal in xy is (dy, -dx)/len
      const nx = dy / len, nz = dx / len; // three z = -north
      const A = [x1, bottom, -y1], B = [x2, bottom, -y2];
      const C = [x2, top, -y2], D = [x1, top, -y1];
      push(...A, nx, 0, nz, cw, u, bottom, b.seed, 1);
      push(...B, nx, 0, nz, cw, u + len, bottom, b.seed, 1);
      push(...C, nx, 0, nz, cw, u + len, top, b.seed, 1);
      push(...A, nx, 0, nz, cw, u, bottom, b.seed, 1);
      push(...C, nx, 0, nz, cw, u + len, top, b.seed, 1);
      push(...D, nx, 0, nz, cw, u, top, b.seed, 1);
      u += len;
    }
    // roof cap (concave-safe earcut triangulation of the footprint)
    const contour = pts.map(([x, y]) => new THREE.Vector2(x, y));
    let tris = [];
    try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch { tris = []; }
    if (!tris.length && pts.length >= 3) {
      // earcutが失敗した棟も天井なしにしない（重心ファンで塞ぐ）
      roofFallbacks++;
      tris = pts.map((_, i) => [0, i, (i + 1) % pts.length]).slice(1, -1);
    }
    for (const t of tris) {
      // pts are CCW in (east, north); three z=-north is a reflection, so
      // keeping earcut order (a, b, c) yields geometric normal +y (up).
      // Reversing it made normals point down and roofs were backface-culled
      // from above — buildings looked like hollow facades (user report).
      for (const idx of [t[0], t[1], t[2]]) {
        const [x, y] = pts[idx];
        push(x, top, -y, 0, 1, 0, cr, x, y, b.seed, 0);
      }
      roofTris++;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("aUvW", new THREE.Float32BufferAttribute(uvw, 2));
  g.setAttribute("aSeed", new THREE.Float32BufferAttribute(seedA, 1));
  g.setAttribute("aWall", new THREE.Float32BufferAttribute(wallA, 1));
  g.userData = { roofTris, roofFallbacks };
  return g;
}

function buildRoads(roads) {
  const pos = [];
  for (const pts0 of roads) {
    let pts = pts0;
    if (signedArea(pts) < 0) pts = [...pts].reverse();
    const contour = pts.map(([x, y]) => new THREE.Vector2(x, y));
    let tris = [];
    try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch { tris = []; }
    for (const t of tris) {
      // same winding rule as roofs: earcut order -> normal +y in three
      for (const idx of [t[0], t[1], t[2]]) {
        const [x, y] = pts[idx];
        pos.push(x, 0.12, -y);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

const SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
}`;
const SKY_FRAG = `
precision highp float;
varying vec3 vDir;
uniform float uNight;
uniform vec3 uSunDir;
void main() {
  float h = clamp(vDir.y, -0.05, 1.0);
  vec3 horizonD = vec3(0.94, 0.67, 0.47);
  vec3 midD = vec3(0.83, 0.62, 0.52);
  vec3 zenD = vec3(0.42, 0.52, 0.66);
  vec3 horizonN = vec3(0.13, 0.15, 0.24);
  vec3 midN = vec3(0.11, 0.14, 0.24);
  vec3 zenN = vec3(0.04, 0.06, 0.13);
  vec3 horizon = mix(horizonD, horizonN, uNight);
  vec3 mid = mix(midD, midN, uNight);
  vec3 zen = mix(zenD, zenN, uNight);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.18, h));
  col = mix(col, zen, smoothstep(0.12, 0.65, h));
  float sun = max(dot(normalize(vec3(vDir.x, 0.0, vDir.z)),
                      normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0);
  col += vec3(1.0, 0.55, 0.28) * pow(sun, 6.0) * exp(-h * 5.5) * (1.0 - uNight) * 0.55;
  col += vec3(1.0, 0.72, 0.42) * pow(max(dot(vDir, uSunDir), 0.0), 220.0)
       * (1.0 - uNight) * 1.4;
  gl_FragColor = vec4(col, 1.0);
}`;

export async function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = DUSK.exposure;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(DUSK.fog.clone(),
    FOG_LEVELS.standard.near, FOG_LEVELS.standard.far);

  const camera = new THREE.PerspectiveCamera(52, 1, 1, 14000);
  camera.position.copy(HOME.cam);

  const sunDir = new THREE.Vector3(-0.88, 0.16, 0.28).normalize(); // WNW, low
  const skyUniforms = {
    uNight: { value: 0 },
    uSunDir: { value: sunDir },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(9000, 32, 16),
    new THREE.ShaderMaterial({
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      uniforms: skyUniforms, side: THREE.BackSide, depthWrite: false, fog: false,
    }));
  scene.add(sky);

  const sun = new THREE.DirectionalLight(DUSK.sun, DUSK.sunI);
  sun.position.copy(sunDir).multiplyScalar(900);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -520; sc.right = 520; sc.top = 520; sc.bottom = -520;
  sc.near = 100; sc.far = 2200;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 1.2;
  sun.target.position.set(0, 0, 120);
  scene.add(sun, sun.target);

  const hemi = new THREE.HemisphereLight(DUSK.hemiSky, DUSK.hemiGround, DUSK.hemiI);
  scene.add(hemi);

  const buf = await (await fetch("city.bin")).arrayBuffer();
  const { buildings, roads } = parseCity(buf);

  const nightUniform = { value: 0 };
  // 地平線へ溶かす色（Lambert照明+ACES後で空の地平線に合うようHDR気味）
  const FADE_DUSK = new THREE.Color(1.55, 0.84, 0.47);
  const FADE_NIGHT = new THREE.Color(0.10, 0.12, 0.20);
  const horizonFade = { value: FADE_DUSK.clone() };
  const cityMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  cityMat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightUniform;
    sh.uniforms.uFadeColor = horizonFade;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>",
        `#include <common>
         attribute vec2 aUvW; attribute float aSeed; attribute float aWall;
         varying vec2 vUvW; varying float vSeed; varying float vWall;
         varying vec3 vWorldPos;`)
      .replace("#include <begin_vertex>",
        `#include <begin_vertex>
         vUvW = aUvW; vSeed = aSeed; vWall = aWall;
         vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>",
        `#include <common>
         varying vec2 vUvW; varying float vSeed; varying float vWall;
         varying vec3 vWorldPos;
         uniform float uNight; uniform vec3 uFadeColor;
         float hbHash(vec2 p) {
           vec3 p3 = fract(vec3(p.xyx) * 0.1031);
           p3 += dot(p3, p3.yzx + 33.33);
           return fract((p3.x + p3.y) * p3.z);
         }`)
      .replace("#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
         // データ端の建物は地平線色へ溶かす（霧なしでも境界を硬く見せない）
         float edgeFade = smoothstep(1400.0, 2100.0, length(vWorldPos.xz));
         diffuseColor.rgb = mix(diffuseColor.rgb, uFadeColor, edgeFade * 0.94);
         if (vWall > 0.5 && vUvW.y > 1.2) {
           vec2 cellSize = vec2(4.4, 3.5);
           vec2 cell = floor(vec2(vUvW.x / cellSize.x, vUvW.y / cellSize.y));
           vec2 f = fract(vec2(vUvW.x / cellSize.x, vUvW.y / cellSize.y));
           float win = step(0.28, f.x) * step(f.x, 0.72)
                     * step(0.30, f.y) * step(f.y, 0.78);
           float r = hbHash(cell + vec2(vSeed * 17.0, vSeed * 29.0));
           float lit = step(r, 0.045 + uNight * 0.30);
           float warm = 0.75 + hbHash(cell + 19.0) * 0.45;
           totalEmissiveRadiance += win * lit
             * vec3(1.0, 0.72, 0.42) * warm
             * (0.22 + uNight * 1.5) * (1.0 - edgeFade);
           // unlit glass slightly darker than facade
           diffuseColor.rgb *= 1.0 - win * (1.0 - lit) * (0.10 - uNight * 0.03);
         }
         if (vWall < 0.5) {
           // 屋根: 世界座標の斑で均一な板に見えないようにする
           float m = hbHash(floor(vUvW / 3.1) + vSeed * 41.0);
           float m2 = hbHash(floor(vUvW / 11.7) + vSeed * 13.0);
           diffuseColor.rgb *= 0.90 + m * 0.14 + m2 * 0.08;
         }`);
  };
  const cityGeo = buildBuildings(buildings);
  canvas.dataset.roofTris = String(cityGeo.userData.roofTris);
  canvas.dataset.roofFallbacks = String(cityGeo.userData.roofFallbacks);
  canvas.dataset.buildings = String(buildings.length);
  canvas.dataset.triangles = String(
    cityGeo.attributes.position.count / 3);
  const city = new THREE.Mesh(cityGeo, cityMat);
  city.castShadow = true;
  city.receiveShadow = true;
  scene.add(city);

  const gc = document.createElement("canvas");
  gc.width = gc.height = 256;
  const gx = gc.getContext("2d");
  gx.fillStyle = "#8a7663"; gx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const v = 96 + Math.random() * 70;
    gx.fillStyle = `rgba(${v + 30},${v + 8},${v - 14},0.20)`;
    gx.fillRect(Math.random() * 256, Math.random() * 256,
                4 + Math.random() * 26, 4 + Math.random() * 26);
  }
  const gtex = new THREE.CanvasTexture(gc);
  gtex.wrapS = gtex.wrapT = THREE.RepeatWrapping;
  gtex.repeat.set(230, 230);
  gtex.colorSpace = THREE.SRGBColorSpace;
  const groundMat = new THREE.MeshLambertMaterial(
    { map: gtex, emissive: 0x1d1610 });
  groundMat.onBeforeCompile = (sh) => {
    sh.uniforms.uFadeColor = horizonFade;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>",
        "#include <common>\nvarying vec3 vWorldPos;")
      .replace("#include <worldpos_vertex>",
        `#include <worldpos_vertex>
         vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>",
        `#include <common>
         varying vec3 vWorldPos; uniform vec3 uFadeColor;`)
      .replace("#include <map_fragment>",
        `#include <map_fragment>
         // 遠方の地面は地平線の色へ溶かし、円盤の縁を見せない
         // （霧「なし」でも硬い境界が出ない）
         float fadeD = length(vWorldPos.xz);
         diffuseColor.rgb = mix(diffuseColor.rgb, uFadeColor,
                                smoothstep(1100.0, 2600.0, fadeD));`);
  };
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(5200, 64), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -2.6;
  ground.receiveShadow = false;
  scene.add(ground);

  const roadMesh = new THREE.Mesh(
    buildRoads(roads),
    new THREE.MeshLambertMaterial({
      color: 0xcdb79c, emissive: 0x2b2118, polygonOffset: true, polygonOffsetFactor: -1,
    }));
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(HOME.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.rotateSpeed = 0.55;
  controls.minDistance = 55;
  controls.maxDistance = 950;
  controls.maxPolarAngle = 1.53;   // ほぼ水平まで（地下へ行かない）
  controls.minPolarAngle = 0.45;
  controls.screenSpacePanning = false;
  controls.update();

  let nightTarget = 0, nightT = 0;
  let fogTarget = { ...FOG_LEVELS.standard };
  const tmpC = new THREE.Color();
  function applyNight(t) {
    skyUniforms.uNight.value = t;
    nightUniform.value = t;
    scene.fog.color.copy(tmpC.copy(DUSK.fog).lerp(NIGHT.fog, t));
    horizonFade.value.copy(tmpC.copy(FADE_DUSK).lerp(FADE_NIGHT, t));
    sun.color.copy(tmpC.copy(DUSK.sun).lerp(NIGHT.sun, t));
    sun.intensity = THREE.MathUtils.lerp(DUSK.sunI, NIGHT.sunI, t);
    hemi.color.copy(tmpC.copy(DUSK.hemiSky).lerp(NIGHT.hemiSky, t));
    hemi.groundColor.copy(tmpC.copy(DUSK.hemiGround).lerp(NIGHT.hemiGround, t));
    hemi.intensity = THREE.MathUtils.lerp(DUSK.hemiI, NIGHT.hemiI, t);
    renderer.toneMappingExposure =
      THREE.MathUtils.lerp(DUSK.exposure, NIGHT.exposure, t);
  }

  function resize() {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  window.addEventListener("resize", resize);

  let raf = 0, running = true, lastT = performance.now();
  function frame() {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    nightT += (nightTarget - nightT) * Math.min(1, dt * 1.6);
    if (Math.abs(nightTarget - nightT) > 0.0005 || nightT > 0) applyNight(nightT);
    const fk = Math.min(1, dt * 3.2);
    scene.fog.near = Math.exp(THREE.MathUtils.lerp(
      Math.log(scene.fog.near), Math.log(fogTarget.near), fk));
    scene.fog.far = Math.exp(THREE.MathUtils.lerp(
      Math.log(scene.fog.far), Math.log(fogTarget.far), fk));
    controls.update();
    // keep the bird over the south side, above rooftops-ish, city not lost
    controls.target.x = THREE.MathUtils.clamp(controls.target.x, -480, 480);
    controls.target.z = THREE.MathUtils.clamp(controls.target.z, -420, 560);
    controls.target.y = THREE.MathUtils.clamp(controls.target.y, 4, 90);
    if (camera.position.y < 14) camera.position.y = 14;
    renderer.render(scene, camera);
  }
  frame();

  return {
    buildingCount: buildings.length,
    setNight(v) { nightTarget = v ? 1 : 0; },
    setFog(level) {
      if (FOG_LEVELS[level]) fogTarget = { ...FOG_LEVELS[level] };
    },
    reset() {
      camera.position.copy(HOME.cam);
      controls.target.copy(HOME.target);
      controls.update();
    },
    dispose() {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      controls.dispose();
      renderer.dispose();
    },
  };
}
