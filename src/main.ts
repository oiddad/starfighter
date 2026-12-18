import * as THREE from 'three';
import { AiSquadronManager } from './ai/aiSquadron.js';
import { SoundEngine } from './audio/soundEngine.js';
import { HomingTargetRef, WeaponsAndFx } from './combat/weaponsAndFx.js';
import {
  FLIGHT_CONFIG,
  RadarBlip,
  SHIP_STATS,
  ShipId,
  ShipTheme,
  StarfighterCockpit,
  getThemesForShip,
} from './config/themes.js';
import { FlightController } from './engine/flightController.js';
import { ObjectiveWaypoint, ObjectiveWaypointsHud } from './hud/objectiveWaypoints.js';
import { TargetLockHud } from './hud/targetLockHud.js';
import { ChecklistItem, VrChecklistHud } from './hud/vrChecklistHud.js';
import { VrHyperspaceMenuHud } from './hud/vrHyperspaceMenuHud.js';
import { DeathStarLevel } from './levels/deathStarLevel.js';
import { DIFFICULTIES, DifficultyId, LevelId } from './levels/levelTypes.js';
import { AWingCockpit } from './ships/awingCockpit.js';
import { TieFighterCockpit } from './ships/tieCockpit.js';
import { XWingCockpit } from './ships/xwingCockpit.js';
import { HyperspaceFx } from './world/hyperspaceFx.js';
import { SpaceWorld } from './world/spaceWorld.js';

// --- DOM Elements ---
const appEl = document.getElementById('app')!;
const launchPanel = document.getElementById('launch-panel')!;
const flightHint = document.getElementById('flight-hint')!;
const desktopCrosshair = document.getElementById('desktop-crosshair')!;
const btnEnterVR = document.getElementById('btn-enter-vr') as HTMLButtonElement;
const btnPlayDesktop = document.getElementById('btn-play-desktop') as HTMLButtonElement;
const missionButtonsEl = document.getElementById('mission-buttons')!;
const difficultyButtonsEl = document.getElementById('difficulty-buttons')!;
const shipCardsEl = document.getElementById('ship-cards')!;
const themeButtonsEl = document.getElementById('theme-buttons')!;
const shipLabelEl = document.getElementById('ship-label')!;
const objectiveValEl = document.getElementById('objective-val')!;
const checklistCardEl = document.getElementById('checklist-card')!;
const checklistTitleEl = document.getElementById('checklist-title')!;
const checklistTimerEl = document.getElementById('checklist-timer')!;
const checklistItemsEl = document.getElementById('checklist-items')!;
const hyperspaceMenuEl = document.getElementById('hyperspace-menu')!;
const hsScoreValEl = document.getElementById('hs-score-val')!;
const btnHsReplay = document.getElementById('btn-hs-replay') as HTMLButtonElement;
const btnHsAsteroids = document.getElementById('btn-hs-asteroids') as HTMLButtonElement;
const btnHsHangar = document.getElementById('btn-hs-hangar') as HTMLButtonElement;
const scoreValEl = document.getElementById('score-val')!;
const shieldsValEl = document.getElementById('shields-val')!;
const speedValEl = document.getElementById('speed-val')!;
const boostValEl = document.getElementById('boost-val')!;
const sfoilsValEl = document.getElementById('sfoils-val')!;
const torpValEl = document.getElementById('torp-val')!;

// --- Renderer & Scene (Quest 2 Performance-First!) ---
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local');
appEl.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x03050c);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.08, 6800);

// --- Core Game Systems ---
const shipOrder: ShipId[] = ['xwing', 'tie', 'awing'];
const selectedThemeByShip: Record<ShipId, number> = {
  xwing: 0, // Poe Dameron's T-70 X-Wing (Orange / White / Blue)
  tie: 0,
  awing: 0,
};

let activeLevelId: LevelId = 'death-star-trench';
let activeDifficultyId: DifficultyId = 'padawan';
let activeShipId: ShipId = 'xwing';
let score = 0;
let shields = SHIP_STATS.xwing.maxShields;
let hull = SHIP_STATS.xwing.maxHull;
let shieldsWereDown = false;
let timeSinceLastHit = 99;
let collisionCooldown = 0;
let isDesktopPlaying = false;
let isEnteringVR = false;
let isInHyperspaceMenu = false;
let victoryReturnTimer = 0;
let pendingEnemyExplosions: Array<{ pos: THREE.Vector3; delay: number }> = [];
let prevMenuTriggerDown = false;
let fireCooldown = 0;
let torpedoCooldown = 0;
let torpedoWasCooling = false;
let nextCannonIndex = 0;
let alertBannerText = '';
let alertBannerTimer = 0;

function showAlertBanner(text: string, duration = 2.8): void {
  alertBannerText = text;
  alertBannerTimer = duration;
}

const sound = new SoundEngine();

// Both playable levels loaded cleanly (toggled by visibility for instant switching!)
const asteroidWorld = new SpaceWorld();
scene.add(asteroidWorld.root);

const deathStarLevel = new DeathStarLevel();
scene.add(deathStarLevel.root);

const aiSquadron = new AiSquadronManager();
scene.add(aiSquadron.root);

const flight = new FlightController();
scene.add(flight.shipRig);

const seatOffsetGroup = new THREE.Group();
seatOffsetGroup.add(camera);
flight.shipRig.add(seatOffsetGroup);

const hyperspaceFx = new HyperspaceFx();
flight.shipRig.add(hyperspaceFx.root);

const targetLockHud = new TargetLockHud();
scene.add(targetLockHud.root);

const objectiveWaypointsHud = new ObjectiveWaypointsHud();
scene.add(objectiveWaypointsHud.root);

const vrChecklistHud = new VrChecklistHud();
flight.shipRig.add(vrChecklistHud.mesh);

const vrHyperspaceMenuHud = new VrHyperspaceMenuHud();
flight.shipRig.add(vrHyperspaceMenuHud.root);
scene.add(vrHyperspaceMenuHud.pointerGroup);

// Build all 3 iconic LEGO Brick Cockpits upfront so ship switching is instant!
const cockpits: Record<ShipId, StarfighterCockpit> = {
  xwing: new XWingCockpit(getThemesForShip('xwing')[0]),
  tie: new TieFighterCockpit(getThemesForShip('tie')[0]),
  awing: new AWingCockpit(getThemesForShip('awing')[0]),
};

for (const id of shipOrder) {
  cockpits[id].root.visible = id === activeShipId;
  flight.shipRig.add(cockpits[id].root);
}

let activeCockpit: StarfighterCockpit = cockpits[activeShipId];
const weapons = new WeaponsAndFx(getThemesForShip(activeShipId)[0].laserColor);
scene.add(weapons.root);

function openHyperspaceMenu(): void {
  isInHyperspaceMenu = true;
  victoryReturnTimer = 0;
  prevMenuTriggerDown = true; // Prevent accidental instant click if trigger was held at jump
  hyperspaceFx.active = false;
  hyperspaceFx.sustainedCruise = true;
  hsScoreValEl.textContent = String(score);
  checklistCardEl.classList.add('hidden');
  desktopCrosshair.classList.remove('active');
  flightHint.classList.add('hidden');
  vrChecklistHud.update('', '', [], false);

  if (renderer.xr.isPresenting) {
    vrHyperspaceMenuHud.setVisible(true, score);
    hyperspaceMenuEl.classList.add('hidden');
  } else {
    vrHyperspaceMenuHud.setVisible(false, score);
    hyperspaceMenuEl.classList.remove('hidden');
  }
}

function closeHyperspaceMenu(): void {
  isInHyperspaceMenu = false;
  hyperspaceFx.sustainedCruise = false;
  hyperspaceMenuEl.classList.add('hidden');
  vrHyperspaceMenuHud.setVisible(false, score);
}

function launchMissionFromHyperspaceMenu(levelId: LevelId): void {
  closeHyperspaceMenu();
  activeLevelId = levelId;
  buildMissionAndDifficultyUI();
  configureActiveLevel(levelId === 'death-star-trench');
  if (!renderer.xr.isPresenting) {
    isDesktopPlaying = true;
    flight.setDesktopActive(true);
    desktopCrosshair.classList.add('active');
    flightHint.classList.remove('hidden');
  }
  sound.unlock();
  sound.setEngineActive(true);
  sound.playDroidChirp();
}

function returnToHangarFromHyperspaceMenu(): void {
  closeHyperspaceMenu();
  const session = renderer.xr.getSession();
  if (session) {
    void session.end();
  } else {
    setDesktopFlightMode(false);
  }
}

btnHsReplay.addEventListener('click', () => launchMissionFromHyperspaceMenu('death-star-trench'));
btnHsAsteroids.addEventListener('click', () => launchMissionFromHyperspaceMenu('asteroid-field'));
btnHsHangar.addEventListener('click', () => returnToHangarFromHyperspaceMenu());

// --- Level Activation & Reset (Multiplayer-ready mission lifecycle!) ---
function configureActiveLevel(triggerArrivalHyperspace: boolean): void {
  closeHyperspaceMenu();
  victoryReturnTimer = 0;
  pendingEnemyExplosions = [];
  const isDeathStar = activeLevelId === 'death-star-trench';
  asteroidWorld.root.visible = !isDeathStar;
  deathStarLevel.root.visible = isDeathStar;
  aiSquadron.root.visible = isDeathStar;
  weapons.clearProjectiles();

  const stats = SHIP_STATS[activeShipId];
  shields = stats.maxShields;
  hull = stats.maxHull;
  shieldsWereDown = false;
  timeSinceLastHit = 99;
  torpedoCooldown = 0;
  torpedoWasCooling = false;

  // Ensure X-Wing always begins a fresh mission with S-Foils CLOSED (Cruise)!
  if (activeShipId === 'xwing' && activeCockpit.sFoilsOpen) {
    activeCockpit.sFoilsOpen = false;
  }
  updateModeLabel();

  if (isDeathStar) {
    deathStarLevel.reset();
    aiSquadron.onHangarLaunch = (bay) => deathStarLevel.triggerHangarLaunchFlash(bay);
    aiSquadron.spawnDeathStarBattle(
      deathStarLevel.center,
      deathStarLevel.outerRadius,
      deathStarLevel.hangarBays,
    );
    flight.setArenaBounds(deathStarLevel.center, 2250);
    flight.shipRig.position.copy(deathStarLevel.spawnPosition);
    flight.shipRig.quaternion.identity();
    if (triggerArrivalHyperspace) {
      hyperspaceFx.triggerArrivalDropIn();
      sound.playHyperspaceJump();
    }
  } else {
    aiSquadron.clear();
    flight.setArenaBounds(new THREE.Vector3(0, 0, 0), FLIGHT_CONFIG.arenaRadius);
    flight.shipRig.position.set(0, 0, 0);
    flight.shipRig.quaternion.identity();
  }
}

function updateModeLabel(): void {
  const stats = SHIP_STATS[activeShipId];
  sfoilsValEl.textContent = stats.hasSFoils
    ? activeCockpit.sFoilsOpen
      ? 'ATTACK'
      : 'CRUISE'
    : activeShipId === 'tie'
      ? 'TWIN ION'
      : 'INTERCEPT';
}

// --- Hangar Mission, Difficulty, Ship & Paint UI ---
const MISSIONS: Array<{ id: LevelId; label: string }> = [
  { id: 'death-star-trench', label: 'Death Star Trench Run' },
  { id: 'asteroid-field', label: 'Asteroid Playground' },
];

const DIFF_ORDER: DifficultyId[] = ['padawan', 'pilot', 'ace'];

function buildMissionAndDifficultyUI(): void {
  missionButtonsEl.innerHTML = '';
  for (const m of MISSIONS) {
    const btn = document.createElement('button');
    btn.className = 'pill-btn' + (m.id === activeLevelId ? ' selected' : '');
    btn.textContent = m.label;
    btn.addEventListener('click', () => {
      sound.unlock();
      activeLevelId = m.id;
      configureActiveLevel(false);
      buildMissionAndDifficultyUI();
      sound.playDroidChirp();
    });
    missionButtonsEl.appendChild(btn);
  }

  difficultyButtonsEl.innerHTML = '';
  for (const dId of DIFF_ORDER) {
    const cfg = DIFFICULTIES[dId];
    const btn = document.createElement('button');
    btn.className = 'pill-btn' + (dId === activeDifficultyId ? ' selected' : '');
    btn.textContent = dId.charAt(0).toUpperCase() + dId.slice(1);
    btn.title = cfg.label;
    btn.addEventListener('click', () => {
      sound.unlock();
      activeDifficultyId = dId;
      buildMissionAndDifficultyUI();
      sound.playTargetLock();
    });
    difficultyButtonsEl.appendChild(btn);
  }
}

function renderPips(count: number): string {
  let html = '<span class="pips">';
  for (let i = 1; i <= 5; i++) {
    html += `<span class="pip${i <= count ? ' on' : ''}"></span>`;
  }
  html += '</span>';
  return html;
}

function buildShipCardsUI(): void {
  shipCardsEl.innerHTML = '';
  for (const id of shipOrder) {
    const st = SHIP_STATS[id];
    const card = document.createElement('button');
    card.className = 'ship-card' + (id === activeShipId ? ' selected' : '');
    card.innerHTML = `
      <div class="ship-card-title">${st.displayName}</div>
      <div class="ship-card-role">${st.role}</div>
      <div class="ship-stat-row"><span>SPD</span>${renderPips(st.uiSpeed)}</div>
      <div class="ship-stat-row"><span>AGI</span>${renderPips(st.uiAgility)}</div>
      <div class="ship-stat-row"><span>SHD</span>${renderPips(st.uiShields)}</div>
    `;
    card.addEventListener('click', () => {
      sound.unlock();
      selectShip(id);
      sound.playDroidChirp();
    });
    shipCardsEl.appendChild(card);
  }
}

function rebuildThemeButtonsUI(): void {
  themeButtonsEl.innerHTML = '';
  const themes = getThemesForShip(activeShipId);
  const currentIdx = selectedThemeByShip[activeShipId] % themes.length;

  themes.forEach((theme, idx) => {
    const btn = document.createElement('button');
    btn.className = 'theme-btn' + (idx === currentIdx ? ' selected' : '');
    btn.innerHTML = `<span class="swatch" style="background:${theme.swatchHex}"></span>${theme.shortLabel}`;
    btn.addEventListener('click', () => {
      sound.unlock();
      applyShipTheme(idx);
      sound.playDroidChirp();
    });
    themeButtonsEl.appendChild(btn);
  });
}

function applyShipTheme(index: number): void {
  const themes = getThemesForShip(activeShipId);
  const safeIdx = ((index % themes.length) + themes.length) % themes.length;
  selectedThemeByShip[activeShipId] = safeIdx;
  const theme: ShipTheme = themes[safeIdx];

  activeCockpit.applyTheme(theme);
  weapons.setLaserColor(theme.laserColor);
  shipLabelEl.textContent = theme.name.toUpperCase();

  const dot = document.querySelector('.badge-dot') as HTMLElement | null;
  if (dot) {
    dot.style.background = theme.swatchHex;
    dot.style.boxShadow = `0 0 10px ${theme.swatchHex}`;
  }

  themeButtonsEl.querySelectorAll('.theme-btn').forEach((btn, idx) => {
    btn.classList.toggle('selected', idx === safeIdx);
  });
}

function selectShip(shipId: ShipId): void {
  activeShipId = shipId;
  for (const id of shipOrder) {
    cockpits[id].root.visible = id === shipId;
  }
  activeCockpit = cockpits[shipId];

  const stats = SHIP_STATS[shipId];
  flight.setShipStats(stats);
  sound.setShipProfile(shipId);

  shields = stats.maxShields;
  hull = stats.maxHull;
  shieldsWereDown = false;
  timeSinceLastHit = 99;
  torpedoCooldown = 0;
  torpedoWasCooling = false;

  updateModeLabel();
  shieldsValEl.textContent = '100%';
  torpValEl.textContent = 'READY';

  buildShipCardsUI();
  rebuildThemeButtonsUI();
  applyShipTheme(selectedThemeByShip[shipId]);
}

// Initialize defaults (Death Star Trench Run + Padawan + Poe's T-70 X-Wing with S-Foils closed!)
buildMissionAndDifficultyUI();
selectShip('xwing');
configureActiveLevel(false);

// --- WebXR Support Check & Launch Buttons ---
async function setupWebXRButton(): Promise<void> {
  if (!('xr' in navigator) || !navigator.xr) {
    btnEnterVR.disabled = true;
    btnEnterVR.textContent = 'VR HEADSET NOT DETECTED (USE QUEST 2)';
    return;
  }

  try {
    const supported = await navigator.xr.isSessionSupported('immersive-vr');
    if (!supported) {
      btnEnterVR.disabled = true;
      btnEnterVR.textContent = 'OPEN ON META QUEST 2 FOR VR';
      return;
    }

    btnEnterVR.disabled = false;
    btnEnterVR.textContent = 'LAUNCH IN VR (QUEST 2)';
    btnEnterVR.addEventListener('click', async () => {
      isEnteringVR = true;
      sound.unlock();
      try {
        const session = await navigator.xr!.requestSession('immersive-vr', {
          optionalFeatures: ['local-floor', 'local'],
        });
        await renderer.xr.setSession(session);
        isEnteringVR = false;
        launchPanel.classList.add('hidden');
        flightHint.classList.add('hidden');
        desktopCrosshair.classList.remove('active');
        flight.setDesktopActive(false);
        isDesktopPlaying = false;

        sound.unlock();
        sound.setEngineActive(true);
        configureActiveLevel(activeLevelId === 'death-star-trench');
        sound.playDroidChirp();

        session.addEventListener('visibilitychange', () => {
          if (session.visibilityState === 'visible') {
            sound.unlock();
            sound.setEngineActive(true);
          } else {
            sound.setEngineActive(false);
            sound.suspend();
          }
        });

        session.addEventListener('end', () => {
          sound.setEngineActive(false);
          sound.suspend();
          launchPanel.classList.remove('hidden');
          seatOffsetGroup.position.set(0, 0, 0);
        });
      } catch (err) {
        isEnteringVR = false;
        console.error('Failed to enter WebXR session:', err);
        btnEnterVR.textContent = 'VR LAUNCH FAILED — TRY AGAIN';
      }
    });
  } catch {
    btnEnterVR.disabled = true;
    btnEnterVR.textContent = 'OPEN ON META QUEST 2 FOR VR';
  }
}

void setupWebXRButton();

function setDesktopFlightMode(active: boolean): void {
  isDesktopPlaying = active;
  flight.setDesktopActive(active);
  launchPanel.classList.toggle('hidden', active);
  flightHint.classList.toggle('hidden', !active);
  desktopCrosshair.classList.toggle('active', active);
  if (active) {
    sound.unlock();
    sound.setEngineActive(true);
    configureActiveLevel(activeLevelId === 'death-star-trench');
    sound.playDroidChirp();
  } else {
    sound.setEngineActive(false);
    sound.suspend();
  }
}

window.addEventListener('pagehide', () => sound.dispose());
window.addEventListener('beforeunload', () => sound.dispose());
window.addEventListener('blur', () => {
  if (!renderer.xr.isPresenting && !isEnteringVR) {
    sound.setEngineActive(false);
    sound.suspend();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && !renderer.xr.isPresenting && !isEnteringVR) {
    sound.setEngineActive(false);
    sound.suspend();
  }
});

btnPlayDesktop.addEventListener('click', () => setDesktopFlightMode(true));

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && isDesktopPlaying) {
    setDesktopFlightMode(false);
  } else if (e.code === 'KeyC' && !e.repeat) {
    sound.unlock();
    applyShipTheme(selectedThemeByShip[activeShipId] + 1);
    sound.playDroidChirp();
  } else if (e.code === 'Digit1' && !e.repeat) {
    sound.unlock();
    selectShip('xwing');
    sound.playDroidChirp();
  } else if (e.code === 'Digit2' && !e.repeat) {
    sound.unlock();
    selectShip('tie');
    sound.playLaser();
  } else if (e.code === 'Digit3' && !e.repeat) {
    sound.unlock();
    selectShip('awing');
    sound.playSpeedRingChime();
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Seated VR Recentering Helper ---
function recenterVRSeat(): void {
  if (!renderer.xr.isPresenting) return;
  const frame = renderer.xr.getFrame();
  const refSpace = renderer.xr.getReferenceSpace();
  if (frame && refSpace) {
    const pose = frame.getViewerPose(refSpace);
    if (pose) {
      const p = pose.transform.position;
      seatOffsetGroup.position.set(
        THREE.MathUtils.clamp(-p.x, -2.5, 2.5),
        THREE.MathUtils.clamp(-p.y, -2.5, 2.5),
        THREE.MathUtils.clamp(-p.z, -2.5, 2.5),
      );
      sound.playDroidChirp();
      return;
    }
  }
  seatOffsetGroup.position.set(0, 0, 0);
}

// --- Mission Objective Checklist & 3D In-View Waypoints Builder ---
let lastDesktopChecklistSig = '';

function updateMissionChecklistAndWaypoints(dt: number, inVR: boolean, active: boolean): void {
  const shipPos = flight.shipRig.position;
  const isDeathStar = activeLevelId === 'death-star-trench';

  if (!active || !isDeathStar || hyperspaceFx.active) {
    objectiveWaypointsHud.update(dt, shipPos, []);
    vrChecklistHud.update('', '', [], false);
    checklistCardEl.classList.add('hidden');
    return;
  }

  const stage = deathStarLevel.stage;
  const ctrlsLeft = deathStarLevel.getRemainingHangarControllersCount();
  const gensLeft = deathStarLevel.getRemainingGeneratorsCount();
  const s0Done = stage !== 'hangars';
  const sBatDone = stage === 'shields' || stage === 'trench' || stage === 'escaping' || stage === 'destroyed';
  const s1Done = stage === 'trench' || stage === 'escaping' || stage === 'destroyed';
  const s2Done = stage === 'escaping' || stage === 'destroyed';
  const s3Done = stage === 'destroyed';

  const items: ChecklistItem[] = [
    {
      text: s0Done ? '1. Hangar Doors Sealed!' : `1. Hangar Controllers (${ctrlsLeft} left)`,
      status: s0Done ? 'done' : 'active',
    },
    {
      text: sBatDone ? '2. Cannon Battery Destroyed!' : '2. Destroy Cannon Battery',
      status: sBatDone ? 'done' : s0Done ? 'active' : 'pending',
    },
    {
      text: s1Done ? '3. Shield Generators Down!' : `3. Destroy Shield Gens (${gensLeft} left)`,
      status: s1Done ? 'done' : sBatDone ? 'active' : 'pending',
    },
    {
      text: s2Done ? '4. Exhaust Port Destroyed!' : '4. Torpedo Trench Exhaust Port',
      status: s2Done ? 'done' : s1Done ? 'active' : 'pending',
    },
    {
      text: s3Done ? '5. Death Star Destroyed!' : '5. Pull Up & Escape Blast!',
      status: s3Done ? 'done' : stage === 'escaping' ? 'active' : 'pending',
    },
  ];

  const timerText =
    stage === 'destroyed'
      ? 'VICTORY!'
      : stage === 'escaping'
        ? `${deathStarLevel.escapeTimer.toFixed(1)}s`
        : deathStarLevel.formatTime(deathStarLevel.stageTimeRemaining);

  // Update VR holographic canopy checklist (inside headset) & Desktop HTML checklist card
  vrChecklistHud.update('MISSION OBJECTIVES', timerText, items, inVR);

  if (!inVR) {
    checklistCardEl.classList.remove('hidden');
    const sig = `${timerText}|${items.map((i) => i.status + i.text).join('|')}`;
    if (sig !== lastDesktopChecklistSig) {
      lastDesktopChecklistSig = sig;
      checklistTitleEl.textContent = 'DEATH STAR OBJECTIVES';
      checklistTimerEl.textContent = timerText;
      checklistItemsEl.innerHTML = items
        .map((item) => {
          const icon = item.status === 'done' ? '✓' : item.status === 'active' ? '►' : '○';
          return `<li class="${item.status}">${icon} ${item.text}</li>`;
        })
        .join('');
    }
  } else {
    checklistCardEl.classList.add('hidden');
  }

  // Build 3D in-view world-space translucent diamond outlines pointing to active objectives!
  const waypoints: ObjectiveWaypoint[] = [];
  if (stage === 'hangars') {
    for (const ctrl of deathStarLevel.hangarControllers) {
      if (!ctrl.alive) continue;
      waypoints.push({
        id: ctrl.id,
        label: 'HANGAR CTRL',
        position: ctrl.position,
        colorHex: 0xff8c24,
        pulse: true,
      });
    }
  } else if (stage === 'cannon-battery') {
    if (deathStarLevel.cannonBattery && deathStarLevel.cannonBattery.alive) {
      waypoints.push({
        id: deathStarLevel.cannonBattery.id,
        label: 'CANNON BATTERY',
        position: deathStarLevel.cannonBattery.position,
        colorHex: 0xb6ff2e,
        pulse: true,
      });
    }
  } else if (stage === 'shields') {
    for (const gen of deathStarLevel.shieldGenerators) {
      if (!gen.alive) continue;
      waypoints.push({
        id: gen.id,
        label: 'SHIELD GEN',
        position: gen.position,
        colorHex: 0x38e8ff,
        pulse: true,
      });
    }
  } else if (stage === 'trench') {
    const inTrench = deathStarLevel.isPlayerInTrench(shipPos);
    if (!inTrench) {
      waypoints.push({
        id: 'trench-entry',
        label: 'TRENCH ENTRY',
        position: deathStarLevel.trenchEntryPos,
        colorHex: 0x38e8ff,
        pulse: true,
      });
    } else {
      // Subtle cyan "NEXT GATE" guide chevron ~260m ahead along the curving 180-deg equator!
      const rel = new THREE.Vector3().subVectors(shipPos, deathStarLevel.center);
      let playerAngle = Math.atan2(rel.x, rel.z);
      if (playerAngle < 0) playerAngle = 0;
      const aheadAngle = Math.min(deathStarLevel.trenchRunEndAngle - 0.08, playerAngle + 0.24);
      if (aheadAngle < deathStarLevel.trenchRunEndAngle - 0.14) {
        waypoints.push({
          id: 'trench-curve-guide',
          label: 'TRENCH PATH',
          position: deathStarLevel.equatorPoint(aheadAngle, deathStarLevel.trenchFloorRadius + 24, 0),
          colorHex: 0x38e8ff,
          pulse: false,
        });
      }
    }

    if (deathStarLevel.exhaustPortAlive) {
      waypoints.push({
        id: 'exhaust-port',
        label: 'EXHAUST PORT',
        position: deathStarLevel.exhaustPortPos,
        colorHex: 0xffe038,
        pulse: true,
      });
    }
  } else if (stage === 'escaping') {
    // Bright green PULL UP escape waypoint high above the Death Star!
    const escapePos = deathStarLevel.equatorPoint(
      deathStarLevel.trenchRunEndAngle,
      deathStarLevel.outerRadius + 380,
      220,
    );
    waypoints.push({
      id: 'escape',
      label: 'PULL UP! ESCAPE',
      position: escapePos,
      colorHex: 0x48ff84,
      pulse: true,
    });
  }

  objectiveWaypointsHud.update(dt, shipPos, waypoints);
}

// --- Combat & Targeting Helpers ---
let lastLockedId = '';
const tmpMuzzlePos = new THREE.Vector3();
const tmpTorpPos = new THREE.Vector3();
const tmpShipForward = new THREE.Vector3();
const tmpAimPoint = new THREE.Vector3();
const tmpToTarget = new THREE.Vector3();
const tmpInvShipQuat = new THREE.Quaternion();
const tmpRel = new THREE.Vector3();
const radarBlips: RadarBlip[] = [];

function addScore(points: number): void {
  score += points;
  scoreValEl.textContent = String(score);
}

function applyShipDamage(amount: number): void {
  if (hyperspaceFx.active) return;
  const stats = SHIP_STATS[activeShipId];
  timeSinceLastHit = 0;

  const hadShields = shields > 0;
  let remaining = amount;
  if (shields > 0) {
    const absorbed = Math.min(shields, remaining);
    shields -= absorbed;
    remaining -= absorbed;
  }

  const shieldJustBroke = hadShields && shields <= 0;
  const hullHit = remaining > 0;
  if (hullHit) {
    hull = Math.max(0, hull - remaining);
  }

  if (shieldJustBroke) {
    shieldsWereDown = true;
    activeCockpit.triggerShieldBreach();
    sound.playShieldBreach();
    flight.pulseHaptics(renderer, 'both', 0.95, 280);
  } else if (hullHit) {
    activeCockpit.triggerShieldFlash(0xff3830);
    sound.playShieldHit(true);
    flight.pulseHaptics(renderer, 'both', 0.85, 210);
  } else {
    const shdRatio = stats.maxShields > 0 ? shields / stats.maxShields : 0;
    activeCockpit.triggerShieldFlash(shdRatio < 0.35 ? 0xff9f24 : 0x38e8ff);
    sound.playShieldHit(false);
    flight.pulseHaptics(renderer, 'both', 0.65, 160);
  }

  // Kid-friendly instant auto-repair hyperspace reset if hull reaches 0!
  if (hull <= 0) {
    hyperspaceFx.triggerJump(() => configureActiveLevel(false));
    sound.playHyperspaceJump();
  }
}

function findAimLockTarget(): {
  point: THREE.Vector3;
  locked: boolean;
  lockId: string;
  lockRadius: number;
  highPriority: boolean;
  homingRef: HomingTargetRef | null;
} {
  const shipPos = flight.shipRig.position;
  tmpShipForward.set(0, 0, -1).applyQuaternion(flight.shipRig.quaternion).normalize();

  const maxDist = 310;
  const minDot = Math.cos(THREE.MathUtils.degToRad(8.5));

  let bestRank = Infinity;
  let bestPos: THREE.Vector3 | null = null;
  let bestRadius = 4;
  let bestId = '';
  let highPriority = false;
  let homingRef: HomingTargetRef | null = null;

  const evaluate = (
    id: string,
    pos: THREE.Vector3,
    radius: number,
    weight: number,
    isPriority: boolean,
    ref: HomingTargetRef,
  ) => {
    tmpToTarget.subVectors(pos, shipPos);
    const dist = tmpToTarget.length();
    if (dist > maxDist || dist < 10) return;
    const dot = tmpToTarget.dot(tmpShipForward) / dist;
    if (dot >= minDot) {
      const rank = dist * (1.06 - dot) * weight;
      if (rank < bestRank) {
        bestRank = rank;
        bestPos = pos;
        bestRadius = radius;
        bestId = id;
        highPriority = isPriority;
        homingRef = ref;
      }
    }
  };

  if (activeLevelId === 'death-star-trench') {
    // 1. Stage 1: Prioritize Hangar Door Controllers!
    if (deathStarLevel.stage === 'hangars') {
      for (const ctrl of deathStarLevel.hangarControllers) {
        if (!ctrl.alive) continue;
        evaluate(ctrl.id, ctrl.position, ctrl.radius, 0.5, true, {
          kind: 'hangar-ctrl',
          position: ctrl.position,
          isAlive: () => ctrl.alive,
        });
      }
    }

    // 2. Stage 2: Prioritize Giant Cannon Battery!
    if (
      deathStarLevel.stage === 'cannon-battery' &&
      deathStarLevel.cannonBattery &&
      deathStarLevel.cannonBattery.alive
    ) {
      const bat = deathStarLevel.cannonBattery;
      evaluate(bat.id, bat.position, bat.radius, 0.48, true, {
        kind: 'cannon-battery',
        position: bat.position,
        isAlive: () => bat.alive,
      });
    }

    // 3. Stage 3: Prioritize the 4 giant Shield Generators!
    if (deathStarLevel.stage === 'shields') {
      for (const gen of deathStarLevel.shieldGenerators) {
        if (!gen.alive) continue;
        evaluate(gen.id, gen.position, gen.radius, 0.55, true, {
          kind: 'shield-gen',
          position: gen.position,
          isAlive: () => gen.alive,
        });
      }
    }

    // 2. Stage 2: Prioritize Thermal Exhaust Port!
    if (deathStarLevel.stage === 'trench' && deathStarLevel.exhaustPortAlive) {
      evaluate(
        'exhaust-port',
        deathStarLevel.exhaustPortPos,
        deathStarLevel.exhaustPortRadius,
        0.5,
        true,
        {
          kind: 'exhaust-port',
          position: deathStarLevel.exhaustPortPos,
          isAlive: () => deathStarLevel.exhaustPortAlive,
        },
      );
    }

    // 3. Enemy AI TIE Fighters
    for (const f of aiSquadron.fighters) {
      if (!f.alive || f.team !== 'imperial') continue;
      evaluate(f.id, f.position, f.radius, 0.82, true, {
        kind: 'tie',
        position: f.position,
        isAlive: () => f.alive,
      });
    }

    // 4. Tall Death Star Turbolaser Towers
    if (deathStarLevel.stage !== 'destroyed') {
      for (const turret of deathStarLevel.turrets) {
        if (!turret.alive) continue;
        if (turret.inTrench && deathStarLevel.stage !== 'trench') continue;
        evaluate(turret.id, turret.position, turret.radius, 0.95, true, {
          kind: 'turret',
          position: turret.position,
          isAlive: () => turret.alive,
        });
      }
    }
  } else {
    // Asteroid Playground targets
    for (let i = 0; i < asteroidWorld.drones.length; i++) {
      const drone = asteroidWorld.drones[i];
      if (!drone.alive) continue;
      evaluate(`drone-${i}`, drone.mesh.position, drone.radius, 0.8, true, {
        kind: 'drone',
        position: drone.mesh.position,
        isAlive: () => drone.alive,
      });
    }
    if (!bestPos) {
      for (let i = 0; i < asteroidWorld.asteroids.length; i++) {
        const ast = asteroidWorld.asteroids[i];
        if (!ast.alive) continue;
        evaluate(`ast-${i}`, ast.mesh.position, ast.radius, 1.3, false, {
          kind: 'asteroid',
          position: ast.mesh.position,
          isAlive: () => ast.alive,
        });
      }
    }
  }

  if (bestPos) {
    tmpAimPoint.copy(bestPos);
    return {
      point: tmpAimPoint,
      locked: true,
      lockId: bestId,
      lockRadius: bestRadius,
      highPriority,
      homingRef,
    };
  }

  tmpAimPoint.copy(shipPos).addScaledVector(tmpShipForward, 175);
  return {
    point: tmpAimPoint,
    locked: false,
    lockId: '',
    lockRadius: 1,
    highPriority: false,
    homingRef: null,
  };
}

function collectRadarBlips(): RadarBlip[] {
  radarBlips.length = 0;
  const shipPos = flight.shipRig.position;
  tmpInvShipQuat.copy(flight.shipRig.quaternion).invert();
  const radarRange = activeLevelId === 'death-star-trench' ? 920 : 260;

  if (activeLevelId === 'death-star-trench') {
    if (deathStarLevel.stage === 'hangars') {
      // Stage 1: Show live Hangar Door Controllers as pulsing gold objective diamonds!
      for (const ctrl of deathStarLevel.hangarControllers) {
        if (!ctrl.alive) continue;
        tmpRel.subVectors(ctrl.position, shipPos).applyQuaternion(tmpInvShipQuat);
        radarBlips.push({
          dx: tmpRel.x / radarRange,
          dz: -tmpRel.z / radarRange,
          kind: 'objective',
        });
      }
    } else if (deathStarLevel.stage === 'cannon-battery') {
      if (deathStarLevel.cannonBattery && deathStarLevel.cannonBattery.alive) {
        tmpRel.subVectors(deathStarLevel.cannonBattery.position, shipPos).applyQuaternion(tmpInvShipQuat);
        radarBlips.push({
          dx: tmpRel.x / radarRange,
          dz: -tmpRel.z / radarRange,
          kind: 'objective',
        });
      }
    } else if (deathStarLevel.stage === 'shields') {
      // Stage 1: Show all remaining Shield Generators as pulsing gold objective diamonds!
      for (const gen of deathStarLevel.shieldGenerators) {
        if (!gen.alive) continue;
        tmpRel.subVectors(gen.position, shipPos).applyQuaternion(tmpInvShipQuat);
        radarBlips.push({
          dx: tmpRel.x / radarRange,
          dz: -tmpRel.z / radarRange,
          kind: 'objective',
        });
      }
    } else if (deathStarLevel.stage === 'trench') {
      if (!deathStarLevel.isPlayerInTrench(shipPos)) {
        tmpRel.subVectors(deathStarLevel.trenchEntryPos, shipPos).applyQuaternion(tmpInvShipQuat);
        radarBlips.push({
          dx: tmpRel.x / radarRange,
          dz: -tmpRel.z / radarRange,
          kind: 'ring',
        });
      }
      if (deathStarLevel.exhaustPortAlive) {
        tmpRel.subVectors(deathStarLevel.exhaustPortPos, shipPos).applyQuaternion(tmpInvShipQuat);
        radarBlips.push({
          dx: tmpRel.x / radarRange,
          dz: -tmpRel.z / radarRange,
          kind: 'objective',
        });
      }
    }

    for (const f of aiSquadron.fighters) {
      if (!f.alive) continue;
      tmpRel.subVectors(f.position, shipPos).applyQuaternion(tmpInvShipQuat);
      if (tmpRel.lengthSq() <= radarRange * radarRange) {
        radarBlips.push({
          dx: tmpRel.x / radarRange,
          dz: -tmpRel.z / radarRange,
          kind: f.team === 'imperial' ? 'enemy' : 'ally',
        });
      }
    }

    if (deathStarLevel.stage !== 'destroyed') {
      for (const turret of deathStarLevel.turrets) {
        if (!turret.alive) continue;
        if (turret.inTrench && deathStarLevel.stage !== 'trench') continue;
        tmpRel.subVectors(turret.position, shipPos).applyQuaternion(tmpInvShipQuat);
        if (tmpRel.lengthSq() <= (radarRange * 0.72) ** 2) {
          radarBlips.push({
            dx: tmpRel.x / radarRange,
            dz: -tmpRel.z / radarRange,
            kind: 'turret',
          });
        }
      }
    }
  } else {
    for (const drone of asteroidWorld.drones) {
      if (!drone.alive) continue;
      tmpRel.subVectors(drone.mesh.position, shipPos).applyQuaternion(tmpInvShipQuat);
      if (tmpRel.lengthSq() <= radarRange * radarRange) {
        radarBlips.push({
          dx: tmpRel.x / radarRange,
          dz: -tmpRel.z / radarRange,
          kind: 'drone',
        });
      }
    }
    for (const ring of asteroidWorld.speedRings) {
      tmpRel.subVectors(ring.mesh.position, shipPos).applyQuaternion(tmpInvShipQuat);
      if (tmpRel.lengthSq() <= radarRange * radarRange) {
        radarBlips.push({
          dx: tmpRel.x / radarRange,
          dz: -tmpRel.z / radarRange,
          kind: 'ring',
        });
      }
    }
    for (const ast of asteroidWorld.asteroids) {
      if (!ast.alive) continue;
      tmpRel.subVectors(ast.mesh.position, shipPos).applyQuaternion(tmpInvShipQuat);
      if (tmpRel.lengthSq() <= (radarRange * 0.72) ** 2) {
        radarBlips.push({
          dx: tmpRel.x / radarRange,
          dz: -tmpRel.z / radarRange,
          kind: 'asteroid',
        });
      }
    }
  }

  return radarBlips;
}

// --- Main XR-Compatible Animation Loop ---
let lastTime = performance.now();

renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) * 0.001));
  lastTime = now;

  const stats = SHIP_STATS[activeShipId];
  const difficulty = DIFFICULTIES[activeDifficultyId];
  const isDeathStar = activeLevelId === 'death-star-trench';
  const inVR = renderer.xr.isPresenting;
  const active = inVR || isDesktopPlaying;

  if (alertBannerTimer > 0) {
    alertBannerTimer = Math.max(0, alertBannerTimer - dt);
  }

  // Staggered explosions for remaining enemy TIE fighters after Death Star detonates!
  if (pendingEnemyExplosions.length > 0) {
    for (let i = pendingEnemyExplosions.length - 1; i >= 0; i--) {
      pendingEnemyExplosions[i].delay -= dt;
      if (pendingEnemyExplosions[i].delay <= 0) {
        const exp = pendingEnemyExplosions.splice(i, 1)[0];
        weapons.spawnBrickExplosion(exp.pos, 42, 46, false);
        sound.playBrickExplosion(true);
      }
    }
  }

  // After watching the Death Star & enemy fleet explode (~4s), jump to Hyperspace Menu!
  if (victoryReturnTimer > 0) {
    victoryReturnTimer -= dt;
    if (victoryReturnTimer <= 0) {
      sound.playHyperspaceJump();
      hyperspaceFx.triggerJump(() => {
        openHyperspaceMenu();
      });
    }
  }

  if (active) {
    const input = flight.readInputs(renderer);

    // If parked inside the Hyperspace Menu after victory, stream warp stars & laser-pointer select in VR!
    if (isInHyperspaceMenu) {
      hyperspaceFx.update(dt, true);
      sound.updateEngine(0.35, false);
      if (inVR) {
        const hoverChanged = vrHyperspaceMenuHud.updatePointer(renderer, seatOffsetGroup, score);
        if (hoverChanged) {
          flight.pulseHaptics(renderer, 'right', 0.22, 28);
        }

        const triggerJustClicked = input.firing && !prevMenuTriggerDown;
        prevMenuTriggerDown = input.firing;

        if (triggerJustClicked && vrHyperspaceMenuHud.hoveredAction) {
          flight.pulseHaptics(renderer, 'right', 0.45, 70);
          sound.playTargetLock();
          const action = vrHyperspaceMenuHud.hoveredAction;
          if (action === 'replay') launchMissionFromHyperspaceMenu('death-star-trench');
          else if (action === 'asteroids') launchMissionFromHyperspaceMenu('asteroid-field');
          else if (action === 'hangar') returnToHangarFromHyperspaceMenu();
        }
      }
      renderer.render(scene, camera);
      return;
    }

    // 1. S-Foils Toggle (X-Wing!)
    if (input.toggleSFoilsPressed && stats.hasSFoils) {
      const opened = activeCockpit.toggleSFoils();
      sound.playSFoilToggle(opened);
      flight.pulseHaptics(renderer, 'both', 0.35, 90);
      updateModeLabel();
    }

    // 2. Seated VR Recenter
    if (input.recenterPressed) {
      recenterVRSeat();
    }

    // 3. Hyperspace Jump! (Reshuffles asteroids OR launches a fresh Death Star Trench Run!)
    if (input.hyperspacePressed && !hyperspaceFx.active) {
      const started = hyperspaceFx.triggerJump(() => {
        if (isDeathStar) {
          configureActiveLevel(false);
        } else {
          flight.shipRig.position.set(0, 0, 0);
          asteroidWorld.reshuffleSector(flight.shipRig.position);
        }
      });
      if (started) {
        sound.playHyperspaceJump();
        activeCockpit.triggerDroidExcitement();
        flight.pulseHaptics(renderer, 'both', 0.65, 320);
      }
    }

    // Auto-open X-Wing S-foils smoothly when pulling the laser trigger
    if (input.firing && stats.hasSFoils && !activeCockpit.sFoilsOpen) {
      activeCockpit.toggleSFoils();
      sound.playSFoilToggle(true);
      updateModeLabel();
    }

    // During Hyperspace Tunnel, keep ship flying smoothly level straight ahead
    const effectiveInput = hyperspaceFx.active
      ? { ...input, pitch: 0, yaw: 0, roll: 0, firing: false, fireTorpedoPressed: false }
      : input;

    const phys = flight.updatePhysics(dt, effectiveInput, activeCockpit.sFoilsOpen);
    sound.updateEngine(phys.throttle01, phys.boosting || hyperspaceFx.active);

    if (phys.boostJustStarted) {
      sound.playBoostIgnite();
      flight.pulseHaptics(renderer, 'left', 0.45, 90);
    }
    if (phys.boostJustOverheated) {
      sound.playBoostOverheat();
      flight.pulseHaptics(renderer, 'left', 0.55, 160);
    }

    // 4. Shield auto-regeneration
    timeSinceLastHit += dt;
    if (timeSinceLastHit >= FLIGHT_CONFIG.shieldRegenDelay && shields < stats.maxShields) {
      shields = Math.min(stats.maxShields, shields + FLIGHT_CONFIG.shieldRegenRate * dt);
      if (shieldsWereDown && shields >= stats.maxShields * 0.25) {
        shieldsWereDown = false;
        activeCockpit.triggerShieldOnline();
        sound.playShieldOnline();
      }
    }

    // 5. ROCK-SOLID Environment Collisions with Smooth Animated Bounce!
    // Position clamp runs EVERY SINGLE FRAME (zero phasing!), while FlightController smoothly
    // animates the outward recoil impulse & deflection over ~0.42s (no jarring 1-frame snap!).
    collisionCooldown = Math.max(0, collisionCooldown - dt);
    if (!hyperspaceFx.active) {
      if (isDeathStar) {
        const hit = deathStarLevel.enforceSolidCollision(flight.shipRig.position);
        if (hit.collided && collisionCooldown <= 0) {
          collisionCooldown = 0.7;
          flight.applyBounceImpulse(hit.normal, hit.hitShieldBarrier ? 85 : 68);
          if (hit.hitShieldBarrier) {
            showAlertBanner('TRENCH SHIELDED! HIT GENS!', 2.5);
            activeCockpit.triggerShieldFlash(0x38e8ff);
            sound.playShieldHit(false);
            flight.pulseHaptics(renderer, 'both', 0.75, 180);
          } else {
            applyShipDamage(18);
          }
        }
      } else if (collisionCooldown <= 0) {
        const hitAst = asteroidWorld.findCollidingAsteroid(flight.shipRig.position, 2.8);
        if (hitAst) {
          collisionCooldown = 0.75;
          const pushDir = new THREE.Vector3()
            .subVectors(flight.shipRig.position, hitAst.mesh.position)
            .normalize();
          flight.shipRig.position.addScaledVector(pushDir, 4.5);
          flight.applyBounceImpulse(pushDir, 48);
          asteroidWorld.damageAsteroid(hitAst, 10);
          weapons.spawnBrickExplosion(hitAst.mesh.position, 40, 32, true);
          applyShipDamage(26);
        }
      }
    }

    // 6. Aim Lock-On & 3D Floating Target Brackets
    const aim = findAimLockTarget();
    activeCockpit.setReticleLocked(aim.locked);
    if (aim.locked && aim.highPriority && aim.lockId !== lastLockedId) {
      sound.playTargetLock();
    }
    lastLockedId = aim.lockId;

    targetLockHud.update(
      dt,
      flight.shipRig.position,
      aim.locked ? aim.point : null,
      aim.lockRadius,
      aim.highPriority,
    );

    // 7. Proton Torpedo Cooldown
    if (torpedoCooldown > 0) {
      torpedoCooldown = Math.max(0, torpedoCooldown - dt);
      if (torpedoCooldown === 0 && torpedoWasCooling) {
        torpedoWasCooling = false;
        sound.playTorpedoReady();
      }
    }

    // 8. Firing Player Lasers
    fireCooldown = Math.max(0, fireCooldown - dt);
    if (effectiveInput.firing && fireCooldown <= 0 && !hyperspaceFx.active) {
      fireCooldown = stats.laserFireInterval;
      for (let shot = 0; shot < stats.lasersPerShot; shot++) {
        const idx = (nextCannonIndex + shot) % activeCockpit.cannonCount;
        activeCockpit.getLaserMuzzleWorldPosition(idx, tmpMuzzlePos);
        weapons.fireBolt(tmpMuzzlePos, aim.point, phys.speed);
        activeCockpit.flashMuzzle(idx);
      }
      nextCannonIndex = (nextCannonIndex + stats.lasersPerShot) % activeCockpit.cannonCount;
      sound.playLaser();
      flight.pulseHaptics(renderer, 'right', 0.3, 38);
    }

    // 9. Firing Homing Proton Torpedo (VR Side Grip / Desktop E or Right-Click)
    if (effectiveInput.fireTorpedoPressed && torpedoCooldown <= 0 && !hyperspaceFx.active) {
      activeCockpit.getTorpedoMuzzleWorldPosition(tmpTorpPos);
      tmpShipForward.set(0, 0, -1).applyQuaternion(flight.shipRig.quaternion).normalize();
      if (weapons.fireProtonTorpedo(tmpTorpPos, tmpShipForward, phys.speed, aim.homingRef)) {
        torpedoCooldown = stats.torpedoCooldown;
        torpedoWasCooling = true;
        sound.playTorpedoLaunch();
        activeCockpit.triggerDroidExcitement();
        flight.pulseHaptics(renderer, 'both', 0.72, 140);
      }
    }

    // 10. Level Updates (Death Star + AI Squadrons OR Asteroid Playground)
    const shipPos = flight.shipRig.position;
    if (isDeathStar) {
      deathStarLevel.update(dt, shipPos, !hyperspaceFx.active, difficulty, {
        onTurretFire: (ev) => {
          aiSquadron.fireHostileBolt(ev.origin, ev.direction, ev.color, ev.damage, ev.speed);
        },
        onChainExplosion: (pos) => {
          weapons.spawnBrickExplosion(pos, 50, 55, false, true, 1.4);
          sound.playBrickExplosion(true);
        },
        onDeathStarDestroyed: (center) => {
          const enemyPositions = aiSquadron.destroyAllEnemies();
          addScore(1500 + enemyPositions.length * 100);
          weapons.spawnBrickExplosion(center, 260, 185, false, true, 3.8);
          // Stagger every remaining enemy TIE fighter exploding right after the Death Star!
          enemyPositions.forEach((p, idx) => {
            pendingEnemyExplosions.push({ pos: p, delay: 0.12 + idx * 0.08 });
          });
          showAlertBanner('VICTORY! ENEMY FLEET DESTROYED!', 3.8);
          sound.playDeathStarExplosion();
          activeCockpit.triggerDroidExcitement();
          flight.pulseHaptics(renderer, 'both', 1.0, 500);
          victoryReturnTimer = 4.2;
        },
        onStageExpired: () => {
          showAlertBanner('TIME UP! REGROUPING...', 3.0);
          hyperspaceFx.triggerJump(() => configureActiveLevel(false));
          sound.playHyperspaceJump();
        },
      });

      const trenchOpen = deathStarLevel.stage === 'trench';
      const playerInTrench = deathStarLevel.isPlayerInTrench(shipPos);

      aiSquadron.update(
        dt,
        shipPos,
        !hyperspaceFx.active,
        difficulty,
        {
          onPlayerHitByEnemyLaser: (dmg) => applyShipDamage(dmg),
          onAiShipDestroyed: (fighter) => {
            weapons.spawnBrickExplosion(fighter.position, 36, 38, false);
            sound.playBrickExplosion(true);
          },
          onTieFlyby: () => sound.playTieFlyby(),
        },
        trenchOpen,
        playerInTrench,
      );
    } else {
      // Speed Ring Gates in Asteroid Playground
      for (const ring of asteroidWorld.speedRings) {
        if (ring.cooldown > 0) continue;
        if (shipPos.distanceTo(ring.mesh.position) < ring.radius + 1.5) {
          ring.cooldown = 5.0;
          addScore(150);
          flight.triggerRingBoost();
          sound.playSpeedRingChime();
          activeCockpit.triggerDroidExcitement();
          flight.pulseHaptics(renderer, 'both', 0.55, 160);
        }
      }
      asteroidWorld.update(dt, shipPos, flight.shipRig.quaternion, phys.speed);
    }

    hyperspaceFx.update(dt, phys.boosting);

    // 11. Combat & Explosions Update
    weapons.update(
      dt,
      {
        asteroidWorld: isDeathStar ? null : asteroidWorld,
        deathStar: isDeathStar ? deathStarLevel : null,
        aiSquadron: isDeathStar ? aiSquadron : null,
      },
      {
        onDroneDestroyed: () => {
          addScore(100);
          sound.playBrickExplosion(true);
          activeCockpit.triggerDroidExcitement();
          if (Math.random() < 0.65) sound.playDroidChirp();
          flight.pulseHaptics(renderer, 'both', 0.6, 130);
        },
        onAsteroidDestroyed: () => {
          addScore(25);
          sound.playBrickExplosion(true);
          flight.pulseHaptics(renderer, 'both', 0.45, 95);
        },
        onAsteroidHit: () => {
          sound.playBrickExplosion(false);
          flight.pulseHaptics(renderer, 'right', 0.2, 35);
        },
        onEnemyTieDestroyed: () => {
          addScore(150);
          sound.playBrickExplosion(true);
          activeCockpit.triggerDroidExcitement();
          sound.playDroidChirp();
          flight.pulseHaptics(renderer, 'both', 0.65, 140);
        },
        onTurretDestroyed: () => {
          addScore(75);
          sound.playBrickExplosion(true);
          flight.pulseHaptics(renderer, 'both', 0.5, 100);
        },
        onHangarControllerDestroyed: (_ctrl, allSealed) => {
          addScore(200);
          sound.playBrickExplosion(true, true);
          sound.playHangarDoorSlam();
          activeCockpit.triggerDroidExcitement();
          sound.playDroidChirp();
          if (allSealed) {
            showAlertBanner('HANGARS SEALED! HIT BATTERY!', 3.8);
            flight.pulseHaptics(renderer, 'both', 0.9, 320);
          } else {
            showAlertBanner('HANGAR DOOR SEALED SHUT!', 2.6);
            flight.pulseHaptics(renderer, 'both', 0.75, 200);
          }
        },
        onCannonBatteryLocked: () => {
          showAlertBanner('SEAL HANGARS FIRST!', 2.2);
          sound.playShieldHit(false);
        },
        onCannonBatteryDestroyed: () => {
          addScore(400);
          sound.playBrickExplosion(true, true);
          sound.playShieldBreach();
          activeCockpit.triggerDroidExcitement();
          sound.playDroidChirp();
          showAlertBanner('CANNON OFFLINE! HIT SHIELD GENS!', 3.8);
          flight.pulseHaptics(renderer, 'both', 0.95, 340);
        },
        onShieldGeneratorLocked: () => {
          showAlertBanner(
            deathStarLevel.stage === 'hangars' ? 'SEAL HANGARS FIRST!' : 'BLOW UP CANNON BATTERY FIRST!',
            2.2,
          );
          sound.playShieldHit(false);
        },
        onShieldGeneratorDestroyed: (_gen, allDown) => {
          addScore(250);
          sound.playBrickExplosion(true, true);
          activeCockpit.triggerDroidExcitement();
          sound.playDroidChirp();
          if (allDown) {
            sound.playShieldBreach();
            sound.playSpeedRingChime();
            showAlertBanner('TRENCH SHIELD DOWN! DIVE!', 4.0);
            flight.pulseHaptics(renderer, 'both', 0.95, 340);
          } else {
            showAlertBanner(
              `GEN DOWN! ${deathStarLevel.getRemainingGeneratorsCount()} LEFT!`,
              2.2,
            );
            flight.pulseHaptics(renderer, 'both', 0.75, 180);
          }
        },
        onExhaustPortDeflected: () => {
          showAlertBanner('USE TORPEDO (GRIP)!', 2.6);
          sound.playShieldHit(false);
        },
        onExhaustPortHit: () => {
          addScore(500);
          sound.playBrickExplosion(true, true);
          sound.playDroidChirp();
          activeCockpit.triggerDroidExcitement();
          flight.pulseHaptics(renderer, 'both', 0.95, 320);
        },
        onTorpedoDetonated: (_pos, kills) => {
          sound.playBrickExplosion(true, true);
          activeCockpit.triggerDroidExcitement();
          if (kills > 0) sound.playDroidChirp();
          flight.pulseHaptics(renderer, 'both', 0.9, 240);
        },
      },
    );

    // 12. Mission Checklist, 3D In-View Objective Waypoints & HUD Updates
    updateMissionChecklistAndWaypoints(dt, inVR, true);

    const objectiveText =
      alertBannerTimer > 0
        ? alertBannerText
        : isDeathStar
          ? deathStarLevel.getObjectiveText(activeCockpit.sFoilsOpen, activeShipId === 'xwing')
          : 'ASTEROID PLAYGROUND';

    const shields01 = stats.maxShields > 0 ? shields / stats.maxShields : 0;
    const hull01 = hull / stats.maxHull;
    const torpedoReady01 = 1 - torpedoCooldown / stats.torpedoCooldown;

    activeCockpit.update(
      dt,
      {
        pitch: input.pitch,
        roll: input.roll,
        throttle01: phys.throttle01,
        boosting: phys.boosting,
        firing: effectiveInput.firing,
        speed: phys.speed,
        score,
        shields01,
        hull01,
        torpedoReady01,
        torpedoCooldownRemaining: torpedoCooldown,
        boostEnergy01: phys.boostEnergy01,
        boostOverheated: phys.boostOverheated,
        hyperspaceActive: hyperspaceFx.active,
        objectiveText,
      },
      collectRadarBlips(),
    );

    objectiveValEl.textContent = objectiveText;
    speedValEl.textContent = String(Math.round(phys.speed));
    shieldsValEl.textContent = `${Math.round(shields01 * 100)}%`;
    boostValEl.textContent = phys.boostOverheated
      ? `COOL ${Math.round(phys.boostEnergy01 * 100)}%`
      : `${Math.round(phys.boostEnergy01 * 100)}%`;
    torpValEl.textContent = torpedoCooldown <= 0 ? 'READY' : `${Math.ceil(torpedoCooldown)}s`;
  } else {
    targetLockHud.update(dt, flight.shipRig.position, null, 1, false);
    updateMissionChecklistAndWaypoints(dt, inVR, false);
    hyperspaceFx.update(dt, false);
    if (isDeathStar) {
      aiSquadron.update(dt, flight.shipRig.position, false, difficulty, {
        onPlayerHitByEnemyLaser: () => {},
        onAiShipDestroyed: (f) => weapons.spawnBrickExplosion(f.position, 32, 34, false),
        onTieFlyby: () => {},
      });
      deathStarLevel.update(dt, flight.shipRig.position, false, difficulty, {
        onTurretFire: () => {},
        onChainExplosion: () => {},
        onDeathStarDestroyed: () => {},
        onStageExpired: () => {},
      });
    } else {
      asteroidWorld.update(dt, flight.shipRig.position, flight.shipRig.quaternion, 12);
    }

    const previewObj = isDeathStar ? 'DEATH STAR TRENCH RUN' : 'ASTEROID PLAYGROUND';
    objectiveValEl.textContent = previewObj;

    activeCockpit.update(
      dt,
      {
        pitch: 0,
        roll: Math.sin(now * 0.0008) * 0.12,
        throttle01: 0.3,
        boosting: false,
        firing: false,
        speed: stats.cruiseSpeed,
        score,
        shields01: 1,
        hull01: 1,
        torpedoReady01: 1,
        torpedoCooldownRemaining: 0,
        boostEnergy01: 1,
        boostOverheated: false,
        hyperspaceActive: false,
        objectiveText: previewObj,
      },
      collectRadarBlips(),
    );
  }

  renderer.render(scene, camera);
});
