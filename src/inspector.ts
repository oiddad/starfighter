import * as THREE from 'three';
import { AiSquadronManager } from './ai/aiSquadron.js';
import { getThemesForShip, ShipId } from './config/themes.js';
import { DeathStarLevel } from './levels/deathStarLevel.js';
import { AWingCockpit } from './ships/awingCockpit.js';
import { TieFighterCockpit } from './ships/tieCockpit.js';
import { XWingCockpit } from './ships/xwingCockpit.js';
import { SpaceWorld } from './world/spaceWorld.js';

type InspectorSceneId =
  | 'death-star'
  | 'asteroids'
  | 'ship-xwing'
  | 'ship-tie'
  | 'ship-awing'
  | 'ai-lineup';

interface CameraPreset {
  label: string;
  target: [number, number, number];
  yaw: number;
  pitch: number;
  distance: number;
}

interface SceneEntry {
  id: InspectorSceneId;
  label: string;
  gridSize: number;
  gridDivisions: number;
  gridY: number;
  specs: string;
  presets: CameraPreset[];
}

const SCENES: SceneEntry[] = [
  {
    id: 'death-star',
    label: 'Death Star Trench Run (Level)',
    gridSize: 3600,
    gridDivisions: 18, // 200m squares!
    gridY: -1160,
    specs: [
      'Stage 1 (2:00): Blow Up 2 Hangar Controllers',
      'Stage 2 (2:00): Destroy 4 Shield Generators',
      'Stage 3 (2:30): 180° Trench -> Exhaust Port',
      'Death Star: 2.3km dia (r=1,150m)',
      'Trench Size: 76m tall x 76m deep (180° / ~3.5km)',
      'Turrets: 28 Tall Towers (18 Surf + 10 Trench)',
      'AI Battle: 30 TIEs (6 Trench Chasers) + 20 Allies',
      'Grid Square = 200m x 200m',
    ].join('\n'),
    presets: [
      { label: 'Wide 3/4 View', target: [0, 0, -1350], yaw: 0.72, pitch: 0.34, distance: 3500 },
      { label: 'Pilot Spawn POV', target: [0, 15, -200], yaw: 0, pitch: 0.06, distance: 660 },
      { label: 'Top-Down 180°', target: [180, 0, -1350], yaw: 0, pitch: 1.52, distance: 3800 },
      { label: 'Shield Generators', target: [0, 40, -240], yaw: 0.25, pitch: 0.16, distance: 780 },
      { label: 'Docking Bay 327', target: [188, 124, -224], yaw: 0.22, pitch: 0.12, distance: 155 },
      { label: 'Trench Mouth', target: [40, 0, -200], yaw: 0.42, pitch: 0.12, distance: 210 },
      { label: 'Exhaust Port (180°)', target: [0, 0, -2450], yaw: Math.PI - 0.35, pitch: 0.16, distance: 175 },
    ],
  },
  {
    id: 'asteroids',
    label: 'Asteroid Playground (Level)',
    gridSize: 900,
    gridDivisions: 18,
    gridY: -80,
    specs: [
      'Spawn: (0, 0, 0) facing -Z',
      'Playable Arena Radius: 440m',
      'Brick Asteroids: 68',
      'Practice Drones: 18 | Speed Rings: 7',
      'Grid Square = 50m x 50m',
    ].join('\n'),
    presets: [
      { label: 'Wide Belt View', target: [0, 0, -100], yaw: 0.55, pitch: 0.48, distance: 620 },
      { label: 'Spawn View', target: [0, 0, -90], yaw: 0, pitch: 0.08, distance: 95 },
      { label: 'Top-Down Map', target: [0, 0, -40], yaw: 0, pitch: 1.52, distance: 840 },
      { label: 'Planets Horizon', target: [0, 60, -280], yaw: -0.2, pitch: 0.18, distance: 520 },
    ],
  },
  {
    id: 'ship-xwing',
    label: "Poe's T-70 X-Wing (Playable)",
    gridSize: 16,
    gridDivisions: 16, // 1m squares!
    gridY: -1.5,
    specs: [
      'Cockpit Eye Origin: (0, 0, 0)',
      'Nose Length: ~4.7m forward',
      '4 Articulated S-Foil Wings + Astromech',
      'Grid Square = 1m x 1m',
    ].join('\n'),
    presets: [
      { label: '3/4 Hero View', target: [0, -0.2, -1.0], yaw: 0.72, pitch: 0.36, distance: 8.5 },
      { label: 'Pilot Seat POV', target: [0, -0.1, -1.2], yaw: 0, pitch: 0.08, distance: 1.2 },
      { label: 'Top View', target: [0, 0, -1.0], yaw: 0, pitch: 1.52, distance: 9.5 },
      { label: 'Side View', target: [0, -0.2, -1.2], yaw: Math.PI * 0.5, pitch: 0.06, distance: 8.0 },
      { label: 'Rear / Droid', target: [0, 0.05, 0.5], yaw: Math.PI - 0.35, pitch: 0.32, distance: 4.2 },
    ],
  },
  {
    id: 'ship-tie',
    label: 'Imperial TIE Fighter (Playable)',
    gridSize: 16,
    gridDivisions: 16,
    gridY: -2.4,
    specs: [
      'Cockpit Eye Origin: (0, 0, 0)',
      'Circular 8-Spoke Viewport @ z=-0.96',
      'Solar Wing Span: ~4.4m wide x 4.4m tall',
      'Grid Square = 1m x 1m',
    ].join('\n'),
    presets: [
      { label: '3/4 Hero View', target: [0, 0, -0.3], yaw: 0.72, pitch: 0.3, distance: 8.2 },
      { label: 'Pilot Seat POV', target: [0, -0.08, -1.1], yaw: 0, pitch: 0.06, distance: 1.15 },
      { label: 'Front View', target: [0, 0, -0.3], yaw: Math.PI, pitch: 0.06, distance: 7.5 },
      { label: 'Top View', target: [0, 0, -0.3], yaw: 0, pitch: 1.52, distance: 8.8 },
    ],
  },
  {
    id: 'ship-awing',
    label: 'RZ-1 A-Wing (Playable)',
    gridSize: 16,
    gridDivisions: 16,
    gridY: -1.4,
    specs: [
      'Cockpit Eye Origin: (0, 0, 0)',
      'Panoramic Bubble Canopy + Wedge Nose',
      'Side Rapid-Fire Cannons',
      'Grid Square = 1m x 1m',
    ].join('\n'),
    presets: [
      { label: '3/4 Hero View', target: [0, -0.1, -0.8], yaw: 0.72, pitch: 0.36, distance: 6.5 },
      { label: 'Pilot Seat POV', target: [0, -0.08, -1.1], yaw: 0, pitch: 0.08, distance: 1.1 },
      { label: 'Top View', target: [0, 0, -0.8], yaw: 0, pitch: 1.52, distance: 7.2 },
      { label: 'Side View', target: [0, -0.1, -0.8], yaw: Math.PI * 0.5, pitch: 0.06, distance: 6.2 },
    ],
  },
  {
    id: 'ai-lineup',
    label: 'AI Squadron Exterior Lineup',
    gridSize: 40,
    gridDivisions: 20,
    gridY: -3.5,
    specs: [
      'Left: AI Imperial TIE Fighter',
      'Center: AI Rebel X-Wing',
      'Right: AI Rebel A-Wing',
      'Grid Square = 2m x 2m',
    ].join('\n'),
    presets: [
      { label: 'Lineup 3/4', target: [0, 0, 0], yaw: 0.52, pitch: 0.34, distance: 26 },
      { label: 'Front Lineup', target: [0, 0, 0], yaw: Math.PI, pitch: 0.14, distance: 26 },
      { label: 'Top Scale Check', target: [0, 0, 0], yaw: 0, pitch: 1.52, distance: 30 },
    ],
  },
];

// --- DOM ---
const viewportEl = document.getElementById('viewport')!;
const sceneListEl = document.getElementById('scene-list')!;
const cameraPresetsEl = document.getElementById('camera-presets')!;
const modelOptionsSecEl = document.getElementById('model-options-section')!;
const modelOptionsEl = document.getElementById('model-options')!;
const specsEl = document.getElementById('scene-specs')!;
const camReadoutEl = document.getElementById('cam-readout')!;
const chkGrid = document.getElementById('chk-grid') as HTMLInputElement;
const chkGuides = document.getElementById('chk-guides') as HTMLInputElement;
const chkWireframe = document.getElementById('chk-wireframe') as HTMLInputElement;
const chkAutoRotate = document.getElementById('chk-autorotate') as HTMLInputElement;

// --- Renderer & Studio Scene ---
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
viewportEl.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b14);

const camera = new THREE.PerspectiveCamera(58, 1, 0.08, 12000);

// Studio lighting (used when inspecting standalone ships/models)
const studioLights = new THREE.Group();
const sKey = new THREE.DirectionalLight(0xfff5e4, 2.2);
sKey.position.set(14, 22, 18);
const sFill = new THREE.DirectionalLight(0x6ba8ff, 1.1);
sFill.position.set(-18, 10, -16);
const sHemi = new THREE.HemisphereLight(0xaac8ff, 0x262c3d, 0.9);
studioLights.add(sKey, sFill, sHemi);
scene.add(studioLights);

// Container for active content, grid, and spatial guides
const contentRoot = new THREE.Group();
const guidesRoot = new THREE.Group();
scene.add(contentRoot, guidesRoot);

let currentGrid: THREE.GridHelper | null = null;
let activeSceneId: InspectorSceneId = 'death-star';
let activeXWingRef: XWingCockpit | null = null;
let activeShipCockpitRef: XWingCockpit | TieFighterCockpit | AWingCockpit | null = null;
let activeShipType: ShipId | null = null;

// --- Smooth Spherical Orbit / Pan / Zoom Controller ---
const orbit = {
  target: new THREE.Vector3(0, 20, -220),
  desiredTarget: new THREE.Vector3(0, 20, -220),
  yaw: 0.62,
  desiredYaw: 0.62,
  pitch: 0.42,
  desiredPitch: 0.42,
  distance: 780,
  desiredDistance: 780,
};

let draggingMode: 'none' | 'orbit' | 'pan' = 'none';
let prevMouseX = 0;
let prevMouseY = 0;
const keys = new Set<string>();

renderer.domElement.addEventListener('mousedown', (e) => {
  prevMouseX = e.clientX;
  prevMouseY = e.clientY;
  if (e.button === 2 || e.button === 1 || e.shiftKey) {
    draggingMode = 'pan';
  } else if (e.button === 0) {
    draggingMode = 'orbit';
  }
});

window.addEventListener('mouseup', () => {
  draggingMode = 'none';
});

window.addEventListener('mousemove', (e) => {
  if (draggingMode === 'none') return;
  const dx = e.clientX - prevMouseX;
  const dy = e.clientY - prevMouseY;
  prevMouseX = e.clientX;
  prevMouseY = e.clientY;

  if (draggingMode === 'orbit') {
    orbit.desiredYaw -= dx * 0.0065;
    orbit.desiredPitch = THREE.MathUtils.clamp(orbit.desiredPitch + dy * 0.0065, -1.52, 1.54);
  } else if (draggingMode === 'pan') {
    const panScale = orbit.desiredDistance * 0.0016;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    orbit.desiredTarget.addScaledVector(right, -dx * panScale);
    orbit.desiredTarget.addScaledVector(up, dy * panScale);
  }
});

renderer.domElement.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.13 : 0.88;
    orbit.desiredDistance = THREE.MathUtils.clamp(orbit.desiredDistance * factor, 0.7, 5600);
  },
  { passive: false },
);

renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => keys.add(e.code));
window.addEventListener('keyup', (e) => keys.delete(e.code));

function applyPreset(preset: CameraPreset, instant = false): void {
  orbit.desiredTarget.set(...preset.target);
  orbit.desiredYaw = preset.yaw;
  orbit.desiredPitch = preset.pitch;
  orbit.desiredDistance = preset.distance;
  if (instant) {
    orbit.target.copy(orbit.desiredTarget);
    orbit.yaw = orbit.desiredYaw;
    orbit.pitch = orbit.desiredPitch;
    orbit.distance = orbit.desiredDistance;
  }
}

// --- Build Flight Path & Dimension Guides for Death Star ---
function buildDeathStarGuides(ds: DeathStarLevel): void {
  // 1. Spawn marker (bright green glowing pyramid + ring at (0, 48, 255))
  const spawnMat = new THREE.MeshBasicMaterial({ color: 0x38ff7a });
  const spawnBeacon = new THREE.Mesh(new THREE.ConeGeometry(8, 18, 4), spawnMat);
  spawnBeacon.rotation.x = -Math.PI * 0.5;
  spawnBeacon.position.copy(ds.spawnPosition);
  guidesRoot.add(spawnBeacon);

  const spawnRing = new THREE.Mesh(
    new THREE.TorusGeometry(14, 1.1, 8, 24),
    new THREE.MeshBasicMaterial({ color: 0x38ff7a }),
  );
  spawnRing.position.copy(ds.spawnPosition);
  guidesRoot.add(spawnRing);

  // 2. Curved cyan mission flight path: Spawn -> 620m Approach -> Full 180° (~3,540m) Trench -> Exhaust Port -> Pull Up!
  const pts: THREE.Vector3[] = [
    ds.spawnPosition.clone(),
    new THREE.Vector3(0, 18, -60),
    ds.equatorPoint(0, ds.outerRadius - 10, 0),
  ];
  for (let deg = 5; deg <= 180; deg += 5) {
    pts.push(ds.equatorPoint(THREE.MathUtils.degToRad(deg), ds.trenchFloorRadius + 36, 0));
  }
  pts.push(ds.exhaustPortPos.clone());
  pts.push(ds.equatorPoint(THREE.MathUtils.degToRad(186), ds.outerRadius + 210, 110));

  const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
  const line = new THREE.Line(
    lineGeo,
    new THREE.LineBasicMaterial({ color: 0x38e8ff }),
  );
  guidesRoot.add(line);

  // 3. Axis helper at Death Star center
  const axes = new THREE.AxesHelper(140);
  axes.position.copy(ds.center);
  guidesRoot.add(axes);
}

function setWireframeOnTree(obj: THREE.Object3D, enabled: boolean): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if ('wireframe' in m) {
          (m as THREE.MeshStandardMaterial).wireframe = enabled;
        }
      }
    }
  });
}

// --- Load Selected Scene / Model ---
function loadScene(id: InspectorSceneId): void {
  activeSceneId = id;
  contentRoot.clear();
  guidesRoot.clear();
  activeXWingRef = null;
  activeShipCockpitRef = null;
  activeShipType = null;

  if (currentGrid) {
    scene.remove(currentGrid);
    currentGrid = null;
  }

  const entry = SCENES.find((s) => s.id === id)!;
  specsEl.textContent = entry.specs;

  currentGrid = new THREE.GridHelper(entry.gridSize, entry.gridDivisions, 0x38e8ff, 0x1e2c45);
  currentGrid.position.y = entry.gridY;
  currentGrid.visible = chkGrid.checked;
  scene.add(currentGrid);

  const isStandaloneModel = id !== 'death-star' && id !== 'asteroids';
  studioLights.visible = isStandaloneModel;

  if (id === 'death-star') {
    const ds = new DeathStarLevel();
    contentRoot.add(ds.root);

    const ai = new AiSquadronManager();
    ai.spawnDeathStarBattle(ds.center, ds.outerRadius, ds.hangarBays);
    contentRoot.add(ai.root);

    buildDeathStarGuides(ds);
  } else if (id === 'asteroids') {
    const world = new SpaceWorld();
    contentRoot.add(world.root);
    const axes = new THREE.AxesHelper(40);
    guidesRoot.add(axes);
  } else if (id === 'ship-xwing') {
    const ship = new XWingCockpit(getThemesForShip('xwing')[0]);
    contentRoot.add(ship.root);
    activeXWingRef = ship;
    activeShipCockpitRef = ship;
    activeShipType = 'xwing';
    guidesRoot.add(new THREE.AxesHelper(2.5));
  } else if (id === 'ship-tie') {
    const ship = new TieFighterCockpit(getThemesForShip('tie')[0]);
    contentRoot.add(ship.root);
    activeShipCockpitRef = ship;
    activeShipType = 'tie';
    guidesRoot.add(new THREE.AxesHelper(2.5));
  } else if (id === 'ship-awing') {
    const ship = new AWingCockpit(getThemesForShip('awing')[0]);
    contentRoot.add(ship.root);
    activeShipCockpitRef = ship;
    activeShipType = 'awing';
    guidesRoot.add(new THREE.AxesHelper(2.5));
  } else if (id === 'ai-lineup') {
    const ai = new AiSquadronManager();
    ai.spawnDeathStarBattle(new THREE.Vector3(0, 0, 0), 460);
    // Grab one representative of each AI ship type and place them cleanly side-by-side!
    const tie = ai.fighters.find((f) => f.kind === 'tie')!;
    const xwing = ai.fighters.find((f) => f.kind === 'xwing')!;
    const awing = ai.fighters.find((f) => f.kind === 'awing')!;
    tie.mesh.position.set(-10, 0, 0);
    tie.mesh.rotation.set(0, 0, 0);
    xwing.mesh.position.set(0, 0, 0);
    xwing.mesh.rotation.set(0, 0, 0);
    awing.mesh.position.set(10, 0, 0);
    awing.mesh.rotation.set(0, 0, 0);
    contentRoot.add(tie.mesh, xwing.mesh, awing.mesh);
    guidesRoot.add(new THREE.AxesHelper(4));
  }

  guidesRoot.visible = chkGuides.checked;
  if (chkWireframe.checked) {
    setWireframeOnTree(contentRoot, true);
  }

  // Update sidebar UI
  sceneListEl.querySelectorAll('.ui-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-id') === id);
  });

  cameraPresetsEl.innerHTML = '';
  entry.presets.forEach((p, idx) => {
    const btn = document.createElement('button');
    btn.className = 'ui-btn preset-btn' + (idx === 0 ? ' active' : '');
    btn.textContent = p.label;
    btn.addEventListener('click', () => {
      applyPreset(p, false);
      cameraPresetsEl.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
    cameraPresetsEl.appendChild(btn);
  });

  // Model-specific interactive buttons (S-Foils toggle & Paint Swatches!)
  modelOptionsEl.innerHTML = '';
  if (activeShipCockpitRef && activeShipType) {
    modelOptionsSecEl.style.display = 'block';
    if (activeXWingRef) {
      const sfoilBtn = document.createElement('button');
      sfoilBtn.className = 'ui-btn';
      sfoilBtn.textContent = 'Toggle S-Foils (Open / Closed)';
      sfoilBtn.addEventListener('click', () => {
        activeXWingRef?.toggleSFoils();
      });
      modelOptionsEl.appendChild(sfoilBtn);
    }
    const themes = getThemesForShip(activeShipType);
    themes.forEach((th) => {
      const btn = document.createElement('button');
      btn.className = 'ui-btn';
      btn.textContent = th.shortLabel;
      btn.addEventListener('click', () => {
        activeShipCockpitRef?.applyTheme(th);
      });
      modelOptionsEl.appendChild(btn);
    });
  } else {
    modelOptionsSecEl.style.display = 'none';
  }

  applyPreset(entry.presets[0], true);
}

// Build scene selector list
for (const s of SCENES) {
  const btn = document.createElement('button');
  btn.className = 'ui-btn';
  btn.setAttribute('data-id', s.id);
  btn.textContent = s.label;
  btn.addEventListener('click', () => loadScene(s.id));
  sceneListEl.appendChild(btn);
}

// Wire viewport toggles
chkGrid.addEventListener('change', () => {
  if (currentGrid) currentGrid.visible = chkGrid.checked;
});
chkGuides.addEventListener('change', () => {
  guidesRoot.visible = chkGuides.checked;
});
chkWireframe.addEventListener('change', () => {
  setWireframeOnTree(contentRoot, chkWireframe.checked);
});

function resize(): void {
  const rect = viewportEl.getBoundingClientRect();
  camera.aspect = Math.max(0.1, rect.width / Math.max(1, rect.height));
  camera.updateProjectionMatrix();
  renderer.setSize(rect.width, rect.height);
}
window.addEventListener('resize', resize);
resize();

// Start on Death Star Trench Run overview!
loadScene('death-star');

// --- Animation Loop ---
let lastTime = performance.now();
function animate(now: number): void {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) * 0.001));
  lastTime = now;

  if (chkAutoRotate.checked) {
    orbit.desiredYaw += dt * 0.32;
  }

  // Optional WASD / Q / E camera target movement for flying freely around the Death Star!
  const moveSpeed = orbit.desiredDistance * 0.75 * dt;
  const forwardFlat = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const rightVec = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  if (keys.has('KeyW')) orbit.desiredTarget.addScaledVector(forwardFlat, moveSpeed);
  if (keys.has('KeyS')) orbit.desiredTarget.addScaledVector(forwardFlat, -moveSpeed);
  if (keys.has('KeyD')) orbit.desiredTarget.addScaledVector(rightVec, moveSpeed);
  if (keys.has('KeyA')) orbit.desiredTarget.addScaledVector(rightVec, -moveSpeed);
  if (keys.has('KeyE')) orbit.desiredTarget.y += moveSpeed;
  if (keys.has('KeyQ')) orbit.desiredTarget.y -= moveSpeed;

  const smooth = Math.min(1, dt * 8);
  orbit.target.lerp(orbit.desiredTarget, smooth);
  orbit.yaw = THREE.MathUtils.lerp(orbit.yaw, orbit.desiredYaw, smooth);
  orbit.pitch = THREE.MathUtils.lerp(orbit.pitch, orbit.desiredPitch, smooth);
  orbit.distance = THREE.MathUtils.lerp(orbit.distance, orbit.desiredDistance, smooth);

  const cosP = Math.cos(orbit.pitch);
  camera.position.set(
    orbit.target.x + Math.sin(orbit.yaw) * cosP * orbit.distance,
    orbit.target.y + Math.sin(orbit.pitch) * orbit.distance,
    orbit.target.z + Math.cos(orbit.yaw) * cosP * orbit.distance,
  );
  camera.lookAt(orbit.target);

  // Animate X-Wing S-Foils smoothly in inspector when toggled!
  if (activeShipCockpitRef) {
    activeShipCockpitRef.update(
      dt,
      {
        pitch: 0,
        roll: 0,
        throttle01: 0.5,
        boosting: false,
        firing: false,
        speed: 45,
        score: 0,
        shields01: 1,
        hull01: 1,
        torpedoReady01: 1,
        torpedoCooldownRemaining: 0,
        boostEnergy01: 1,
        boostOverheated: false,
        hyperspaceActive: false,
        objectiveText: 'INSPECTOR MODE',
      },
      [],
    );
  }

  camReadoutEl.textContent =
    `Focus: (${orbit.target.x.toFixed(0)}, ${orbit.target.y.toFixed(0)}, ${orbit.target.z.toFixed(0)}) | ` +
    `Dist: ${orbit.distance.toFixed(1)}m | Scene: ${activeSceneId}`;

  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
