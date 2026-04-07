import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

/** YBCO ~92 K; жидкий азот 77 K — модель для демонстрации */
const T_LN2 = 77;
const T_MIN = 4;
const TC = 92;

/** Таргетная T проводника (ползунок) и фактическая T образца (динамика в «реальных» условиях) */
let temperatureEnvK = 77;
let temperatureSampleK = 77;
/** «Как на Плутоне»: холод + вакуум → нет затухания ω */
let idealConditions = false;
const T_IDEAL = 4;
const K_HEAT_FRICTION = 0.62;
const K_HEAT_MOTION = 0.04;
const K_COOL_TO_ENV = 0.16;

/** Геометрия магнита (центр по Y, половина высоты) — дальше задаёт MAGNET_TOP */
const MAGNET_HALF_H = 0.075;
const MAGNET_Y = MAGNET_HALF_H;

/** Кольцевая дорожка: два плотных ряда (минимальный зазор между кубиками, как сплошная лента) */
const TRACK_SEGMENTS = 48;
/** «Ширина» магнита вдоль радиуса после ориентации на кольце */
const MAGNET_RADIAL = 0.42;
const R_ROW_GAP = 0.04;
const R_INNER = 2.42;
const R_OUTER = R_INNER + MAGNET_RADIAL + R_ROW_GAP;
/** Центр коридора */
const R_PUCK = (R_INNER + R_OUTER) * 0.5;

const puckRadius = 0.34;
const puckHeight = 0.15;

/** Зазор левитации только в SC-режиме; у нормального металла диск лежит на магнитах */
const MIN_LEVITATION_GAP = 0.058;
const H_REST_ON_MAGNETS = 0.004;
const H_SC_MAX = 0.7;

/** Доля «сверхпроводимости» 0..1 от температуры (упрощённо) */
function superconductingFraction(T) {
  if (T <= T_LN2) return 1;
  if (T >= TC) return 0;
  return (TC - T) / (TC - T_LN2);
}

function levitationHeight(T) {
  const f = superconductingFraction(T);
  let h = H_REST_ON_MAGNETS + f * (H_SC_MAX - H_REST_ON_MAGNETS);
  if (T < T_LN2 && f > 0.98) {
    h += Math.min(0.012, (T_LN2 - T) * 0.00015);
  }
  return h;
}

/** Верх грани магнитов по Y (объявлено до puckCenterY для ясности порядка) */
let MAGNET_TOP = MAGNET_Y + MAGNET_HALF_H;

function puckCenterY(T) {
  const f = superconductingFraction(T);
  let h = levitationHeight(T);
  if (f > 0.12) {
    h = Math.max(h, MIN_LEVITATION_GAP);
  }
  return MAGNET_TOP + h + puckHeight * 0.5;
}

/**
 * Вязкое «торможение» вдоль рельса + «контакт» при потере SC.
 * В полностью сверхпроводящем режиме коэффициент мал, ниже 77 K — ещё меньше (учебная модель).
 */
function dampingCoeff(T) {
  const f = superconductingFraction(T);
  const contact = 3.85 * (1 - f);
  let viscous = 0.01 * f + 0.1 * (1 - f);
  if (T < T_LN2 && f > 0.95) {
    viscous *= 0.12 + 0.88 * THREE.MathUtils.clamp(T / T_LN2, 0, 1);
  }
  return viscous + contact;
}

const wrap = document.getElementById("canvas-wrap");
const statusEl = document.getElementById("status");
const tempSlider = document.getElementById("temp-slider");
const tempEnvDisplay = document.getElementById("temp-env-display");
const tempSampleDisplay = document.getElementById("temp-sample-display");
const idealBtn = document.getElementById("ideal-btn");

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: false,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.82;
wrap.insertBefore(renderer.domElement, wrap.firstChild);

const scene = new THREE.Scene();
const BG_NEUTRAL = 0xe8eaef;
scene.background = new THREE.Color(BG_NEUTRAL);
scene.fog = new THREE.FogExp2(BG_NEUTRAL, 0.0045);

const camera = new THREE.PerspectiveCamera(
  42,
  window.innerWidth / window.innerHeight,
  0.1,
  120
);
camera.position.set(7.8, 4.6, 7.8);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.42, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minDistance = 4.5;
controls.maxDistance = 22;

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const amb = new THREE.AmbientLight(0xb8bdc6, 0.52);
scene.add(amb);

const hemi = new THREE.HemisphereLight(0xf5f6f8, 0xc8ccd4, 0.55);
scene.add(hemi);

const key = new THREE.DirectionalLight(0xe8eef8, 0.72);
key.position.set(4, 8, 3);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.near = 0.5;
key.shadow.camera.far = 30;
key.shadow.camera.left = -12;
key.shadow.camera.right = 12;
key.shadow.camera.top = 10;
key.shadow.camera.bottom = -10;
key.shadow.bias = -0.00015;
scene.add(key);

const rim = new THREE.PointLight(0x8eb4e8, 0.38, 28);
rim.position.set(-4.5, 1.2, -1.5);
scene.add(rim);

const fill = new THREE.DirectionalLight(0xa8b8d8, 0.22);
fill.position.set(-5, 2.5, -3);
scene.add(fill);

/* Подставка */
const baseMat = new THREE.MeshStandardMaterial({
  color: 0x1a2330,
  metalness: 0.28,
  roughness: 0.72,
  envMapIntensity: 0.35,
});
const base = new THREE.Mesh(
  new THREE.CylinderGeometry(4.15, 4.15, 0.32, 72),
  baseMat
);
base.position.y = -0.26;
base.receiveShadow = true;
scene.add(base);

/* Магнитная дорожка — кольцо, как на ролике: серебряные кубики, шахматный порядок */
MAGNET_TOP = MAGNET_Y + MAGNET_HALF_H;

const magnetGeo = new THREE.BoxGeometry(
  MAGNET_RADIAL,
  MAGNET_HALF_H * 2,
  MAGNET_RADIAL
);

function makeMagnetMaterial(isNorth) {
  return new THREE.MeshStandardMaterial({
    color: isNorth ? 0xb8bcc8 : 0xaeb2bc,
    metalness: 0.52,
    roughness: 0.48,
    envMapIntensity: 0.42,
    emissive: isNorth ? 0x1a1010 : 0x10141a,
    emissiveIntensity: 0.018,
  });
}

for (let i = 0; i < TRACK_SEGMENTS; i++) {
  const theta = (i / TRACK_SEGMENTS) * Math.PI * 2;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const innerNorth = (i % 2) === 0;

  const inner = new THREE.Mesh(magnetGeo, makeMagnetMaterial(innerNorth));
  inner.position.set(R_INNER * c, MAGNET_Y, R_INNER * s);
  inner.rotation.y = -theta + Math.PI / 2;
  inner.castShadow = true;
  inner.receiveShadow = true;
  scene.add(inner);

  const outer = new THREE.Mesh(magnetGeo, makeMagnetMaterial(!innerNorth));
  outer.position.set(R_OUTER * c, MAGNET_Y, R_OUTER * s);
  outer.rotation.y = -theta + Math.PI / 2;
  outer.castShadow = true;
  outer.receiveShadow = true;
  scene.add(outer);
}

/* Образец YBCO: тёмный диск + лёгкое свечение и контур для читаемости на синем фоне */
const puckMat = new THREE.MeshStandardMaterial({
  color: 0x12161c,
  metalness: 0.12,
  roughness: 0.88,
  envMapIntensity: 0.22,
  emissive: 0x1c2838,
  emissiveIntensity: 0.06,
});
const puck = new THREE.Mesh(
  new THREE.CylinderGeometry(puckRadius, puckRadius, puckHeight, 48),
  puckMat
);
puck.castShadow = true;
puck.receiveShadow = true;
scene.add(puck);

const puckEdges = new THREE.LineSegments(
  new THREE.EdgesGeometry(
    new THREE.CylinderGeometry(puckRadius, puckRadius, puckHeight, 32, 1)
  ),
  new THREE.LineBasicMaterial({
    color: 0x6a8cc8,
    transparent: true,
    opacity: 0.5,
  })
);
puck.add(puckEdges);

const glowRingGeo = new THREE.TorusGeometry(puckRadius * 0.88, 0.02, 8, 64);
const glowMat = new THREE.MeshBasicMaterial({
  color: 0x66ccff,
  transparent: true,
  opacity: 0.55,
});
const glowRing = new THREE.Mesh(glowRingGeo, glowMat);
glowRing.rotation.x = Math.PI / 2;
puck.add(glowRing);

let puckAngle = 0;
let puckOmega = 0;
/** Импульс по касательной (рад/с — порядок как у прошлой линейной модели) */
const PUSH_IMPULSE = 2.65;

function resetSim() {
  puckAngle = 0;
  puckOmega = 0;
}

function updateStatus() {
  const T = temperatureSampleK;
  const f = superconductingFraction(T);
  const v = Math.abs(puckOmega * R_PUCK);
  const vStr = v < 0.015 ? v.toFixed(4) : v.toFixed(2);
  let state;
  if (f > 0.65) state = `<span class="ok">Сверхпроводник</span> · вихри «запинены»`;
  else if (f > 0.12)
    state = `<span class="warn">Смешанное состояние</span> · левитация слабеет`;
  else state = `<span class="bad">Нормальный металл</span> · контакт с полем/трением`;

  tempEnvDisplay.textContent = `${temperatureEnvK} K`;
  tempSampleDisplay.textContent = `${T.toFixed(2)} K`;

  const idealBlock = idealConditions
    ? `<span class="ok">Идеальные условия</span> (как на Плутоне) · T образца ≈ ${T_IDEAL} K · вакуум · ω <b>не</b> затухает<br/>`
    : `Таргет: ${temperatureEnvK} K · образец: ${T.toFixed(2)} K · T<sub>c</sub> ≈ ${TC} K<br/>`;

  const coldNote =
    !idealConditions && T < T_LN2
      ? `<span class="ok">Ниже 77 K</span> · в модели меньше потерь по рельсу<br/>`
      : "";

  statusEl.innerHTML = `
    ${idealBlock}
    Доля «SC»: ${(f * 100).toFixed(0)}% · |ω| = ${Math.abs(puckOmega).toFixed(4)} рад/с · |v| = ${vStr} м/с (усл.)<br/>
    ${state}${coldNote ? `<br/>${coldNote}` : ""}
  `;
}

tempSlider.addEventListener("input", () => {
  temperatureEnvK = THREE.MathUtils.clamp(
    Number(tempSlider.value),
    T_MIN,
    Number(tempSlider.max)
  );
  updateStatus();
});

idealBtn.addEventListener("click", () => {
  idealConditions = !idealConditions;
  idealBtn.classList.toggle("active", idealConditions);
  if (idealConditions) {
    temperatureSampleK = T_IDEAL;
  }
  updateStatus();
});

document.getElementById("push").addEventListener("click", () => {
  puckOmega += PUSH_IMPULSE / R_PUCK;
});

document.getElementById("reset").addEventListener("click", () => {
  resetSim();
  if (!idealConditions) {
    temperatureSampleK = temperatureEnvK;
  }
  updateStatus();
});

/* Постобработка: лёгкое свечение холода */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.06,
  0.35,
  0.94
);
composer.addPass(bloom);

updateStatus();

const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  controls.update();

  if (idealConditions) {
    temperatureSampleK = T_IDEAL;
  } else {
    const d = dampingCoeff(temperatureSampleK);
    const w2 = puckOmega * puckOmega;
    const heat =
      (K_HEAT_FRICTION * d * w2 + K_HEAT_MOTION * Math.abs(puckOmega)) *
      dt;
    const cool = K_COOL_TO_ENV * (temperatureSampleK - temperatureEnvK) * dt;
    temperatureSampleK += heat - cool;
    temperatureSampleK = THREE.MathUtils.clamp(
      temperatureSampleK,
      T_MIN,
      220
    );
    puckOmega -= d * puckOmega * dt;
  }

  const f = superconductingFraction(temperatureSampleK);
  if (Math.abs(puckOmega) < 1e-7) puckOmega = 0;
  puckAngle += puckOmega * dt;
  while (puckAngle > Math.PI * 2) puckAngle -= Math.PI * 2;
  while (puckAngle < 0) puckAngle += Math.PI * 2;

  const px = R_PUCK * Math.cos(puckAngle);
  const pz = R_PUCK * Math.sin(puckAngle);

  let py = puckCenterY(temperatureSampleK);
  if (f > 0.12) {
    const puckBottom = py - puckHeight * 0.5;
    const bottomMin = MAGNET_TOP + MIN_LEVITATION_GAP;
    if (puckBottom < bottomMin) {
      py = bottomMin + puckHeight * 0.5;
    }
  }

  puck.position.set(px, py, pz);
  puck.rotation.y = -puckAngle + Math.PI / 2;

  const speed01 = THREE.MathUtils.clamp(
    Math.abs(puckOmega) / 1.8,
    0,
    1
  );
  glowMat.color.setHSL(0.55 + (1 - f) * 0.08, 0.75, 0.45 + f * 0.35);
  glowMat.opacity = 0.18 + f * 0.32 + speed01 * 0.35;

  const emSc = 0.05 + f * 0.08 + speed01 * 0.12;
  puckMat.emissiveIntensity = emSc;

  puckEdges.material.opacity = 0.32 + speed01 * 0.45;

  updateStatus();

  composer.render();
}

animate();

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  bloom.setSize(window.innerWidth, window.innerHeight);
});
