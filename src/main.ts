import * as THREE from 'three';
import { SoundEngine } from './audio/soundEngine.js';
import { WeaponsAndFx } from './combat/weaponsAndFx.js';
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
import { TargetLockHud } from './hud/targetLockHud.js';
import { AWingCockpit } from './ships/awingCockpit.js';
import { TieFighterCockpit } from './ships/tieCockpit.js';
import { XWingCockpit } from './ships/xwingCockpit.js';
import { HyperspaceFx } from './world/hyperspaceFx.js';
import { BrickAsteroid, SpaceWorld, TargetDrone } from './world/spaceWorld.js';

// --- DOM Elements ---
const appEl = document.getElementById('app')!;
const launchPanel = document.getElementById('launch-panel')!;
const flightHint = document.getElementById('flight-hint')!;
const desktopCrosshair = document.getElementById('desktop-crosshair')!;
const btnEnterVR = document.getElementById('btn-enter-vr') as HTMLButtonElement;
const btnPlayDesktop = document.getElementById('btn-play-desktop') as HTMLButtonElement;
const shipCardsEl = document.getElementById('ship-cards')!;
const themeButtonsEl = document.getElementById('theme-buttons')!;
const shipLabelEl = document.getElementById('ship-label')!;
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

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.08, 2200);

// --- Core Game Systems ---
const shipOrder: ShipId[] = ['xwing', 'tie', 'awing'];
const selectedThemeByShip: Record<ShipId, number> = {
  xwing: 0, // Poe Dameron's T-70 X-Wing (Orange / White / Blue)
  tie: 0,
  awing: 0,
};

let activeShipId: ShipId = 'xwing';
let score = 0;
let shields = SHIP_STATS.xwing.maxShields;
let hull = SHIP_STATS.xwing.maxHull;
let shieldsWereDown = false;
let timeSinceLastHit = 99;
let collisionCooldown = 0;
let isDesktopPlaying = false;
let isEnteringVR = false;
let fireCooldown = 0;
let torpedoCooldown = 0;
let torpedoWasCooling = false;
let nextCannonIndex = 0;

const sound = new SoundEngine();
const world = new SpaceWorld();
scene.add(world.root);

const flight = new FlightController();
scene.add(flight.shipRig);

// Seat calibration offset group holds the camera so VR users can recenter effortlessly
const seatOffsetGroup = new THREE.Group();
seatOffsetGroup.add(camera);
flight.shipRig.add(seatOffsetGroup);

// Hyperspace Star-Streak Tunnel attached to the ship rig!
const hyperspaceFx = new HyperspaceFx();
flight.shipRig.add(hyperspaceFx.root);

// 3D Target-Lock Corner Brackets in world space
const targetLockHud = new TargetLockHud();
scene.add(targetLockHud.root);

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

// --- Hangar Ship & Theme Selector UI ---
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

  sfoilsValEl.textContent = stats.hasSFoils
    ? activeCockpit.sFoilsOpen
      ? 'ATTACK'
      : 'CRUISE'
    : shipId === 'tie'
      ? 'TWIN ION'
      : 'INTERCEPT';
  shieldsValEl.textContent = '100%';
  torpValEl.textContent = 'READY';

  buildShipCardsUI();
  rebuildThemeButtonsUI();
  applyShipTheme(selectedThemeByShip[shipId]);
}

// Initialize on Poe Dameron's T-70 X-Wing!
selectShip('xwing');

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
    btnEnterVR.textContent = 'ENTER VR (QUEST 2)';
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

// Desktop Preview Launch
function setDesktopFlightMode(active: boolean): void {
  isDesktopPlaying = active;
  flight.setDesktopActive(active);
  launchPanel.classList.toggle('hidden', active);
  flightHint.classList.toggle('hidden', !active);
  desktopCrosshair.classList.toggle('active', active);
  if (active) {
    sound.unlock();
    sound.setEngineActive(true);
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

// --- Combat & Gameplay Loop State ---
let lastLockedDrone: TargetDrone | null = null;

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
    // Glow electric cyan when strong, amber-orange when shield energy is getting low!
    activeCockpit.triggerShieldFlash(shdRatio < 0.35 ? 0xff9f24 : 0x38e8ff);
    sound.playShieldHit(false);
    flight.pulseHaptics(renderer, 'both', 0.65, 160);
  }

  // Kid-friendly instant auto-repair jump if hull reaches 0!
  if (hull <= 0) {
    shields = stats.maxShields;
    hull = stats.maxHull;
    shieldsWereDown = false;
    flight.shipRig.position.set(0, 0, 0);
    hyperspaceFx.triggerJump(() => world.reshuffleSector(flight.shipRig.position));
    sound.playHyperspaceJump();
  }
}

function findAimLockPoint(): {
  point: THREE.Vector3;
  locked: boolean;
  drone: TargetDrone | null;
  asteroid: BrickAsteroid | null;
} {
  const shipPos = flight.shipRig.position;
  tmpShipForward.set(0, 0, -1).applyQuaternion(flight.shipRig.quaternion).normalize();

  let bestScore = Infinity;
  let bestDrone: TargetDrone | null = null;
  let bestAsteroid: BrickAsteroid | null = null;
  const maxDist = 270;
  const minDot = Math.cos(THREE.MathUtils.degToRad(7.5));

  for (const drone of world.drones) {
    if (!drone.alive) continue;
    tmpToTarget.subVectors(drone.mesh.position, shipPos);
    const dist = tmpToTarget.length();
    if (dist > maxDist || dist < 10) continue;
    const dot = tmpToTarget.dot(tmpShipForward) / dist;
    if (dot >= minDot) {
      const rank = dist * (1.05 - dot);
      if (rank < bestScore) {
        bestScore = rank;
        bestDrone = drone;
      }
    }
  }

  if (!bestDrone) {
    for (const ast of world.asteroids) {
      if (!ast.alive) continue;
      tmpToTarget.subVectors(ast.mesh.position, shipPos);
      const dist = tmpToTarget.length();
      if (dist > maxDist || dist < 12) continue;
      const dot = tmpToTarget.dot(tmpShipForward) / dist;
      if (dot >= minDot) {
        const rank = dist * (1.05 - dot);
        if (rank < bestScore) {
          bestScore = rank;
          bestAsteroid = ast;
        }
      }
    }
  }

  if (bestDrone) {
    tmpAimPoint.copy(bestDrone.mesh.position);
    return { point: tmpAimPoint, locked: true, drone: bestDrone, asteroid: null };
  }
  if (bestAsteroid) {
    tmpAimPoint.copy(bestAsteroid.mesh.position);
    return { point: tmpAimPoint, locked: true, drone: null, asteroid: bestAsteroid };
  }

  tmpAimPoint.copy(shipPos).addScaledVector(tmpShipForward, 175);
  return { point: tmpAimPoint, locked: false, drone: null, asteroid: null };
}

function collectRadarBlips(): RadarBlip[] {
  radarBlips.length = 0;
  const shipPos = flight.shipRig.position;
  tmpInvShipQuat.copy(flight.shipRig.quaternion).invert();
  const radarRange = 260;

  for (const drone of world.drones) {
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

  for (const ring of world.speedRings) {
    tmpRel.subVectors(ring.mesh.position, shipPos).applyQuaternion(tmpInvShipQuat);
    if (tmpRel.lengthSq() <= radarRange * radarRange) {
      radarBlips.push({
        dx: tmpRel.x / radarRange,
        dz: -tmpRel.z / radarRange,
        kind: 'ring',
      });
    }
  }

  for (const ast of world.asteroids) {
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

  return radarBlips;
}

// --- Main XR-Compatible Animation Loop ---
let lastTime = performance.now();

renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) * 0.001));
  lastTime = now;

  const stats = SHIP_STATS[activeShipId];
  const inVR = renderer.xr.isPresenting;
  const active = inVR || isDesktopPlaying;

  if (active) {
    const input = flight.readInputs(renderer);

    // 1. S-Foils Toggle (X-Wing!)
    if (input.toggleSFoilsPressed && stats.hasSFoils) {
      const opened = activeCockpit.toggleSFoils();
      sound.playSFoilToggle(opened);
      flight.pulseHaptics(renderer, 'both', 0.35, 90);
      sfoilsValEl.textContent = opened ? 'ATTACK' : 'CRUISE';
    }

    // 2. Seated VR Recenter
    if (input.recenterPressed) {
      recenterVRSeat();
    }

    // 3. Hyperspace Jump!
    if (input.hyperspacePressed && !hyperspaceFx.active) {
      const started = hyperspaceFx.triggerJump(() => {
        flight.shipRig.position.set(0, 0, 0);
        world.reshuffleSector(flight.shipRig.position);
      });
      if (started) {
        sound.playHyperspaceJump();
        activeCockpit.triggerDroidExcitement();
        flight.pulseHaptics(renderer, 'both', 0.65, 320);
      }
    }

    // Auto-open X-Wing S-foils when pulling the laser trigger
    if (input.firing && stats.hasSFoils && !activeCockpit.sFoilsOpen) {
      activeCockpit.toggleSFoils();
      sound.playSFoilToggle(true);
      sfoilsValEl.textContent = 'ATTACK';
    }

    const phys = flight.updatePhysics(dt, input, activeCockpit.sFoilsOpen);
    sound.updateEngine(phys.throttle01, phys.boosting || hyperspaceFx.active);

    if (phys.boostJustStarted) {
      sound.playBoostIgnite();
      flight.pulseHaptics(renderer, 'left', 0.45, 90);
    }
    if (phys.boostJustOverheated) {
      sound.playBoostOverheat();
      flight.pulseHaptics(renderer, 'left', 0.55, 160);
    }

    // 4. Shield auto-regeneration after brief calm period (with shimmer + chime when back online!)
    timeSinceLastHit += dt;
    if (timeSinceLastHit >= FLIGHT_CONFIG.shieldRegenDelay && shields < stats.maxShields) {
      shields = Math.min(stats.maxShields, shields + FLIGHT_CONFIG.shieldRegenRate * dt);
      if (shieldsWereDown && shields >= stats.maxShields * 0.25) {
        shieldsWereDown = false;
        activeCockpit.triggerShieldOnline();
        sound.playShieldOnline();
      }
    }

    // 5. Asteroid bump / collision feedback!
    collisionCooldown = Math.max(0, collisionCooldown - dt);
    if (!hyperspaceFx.active && collisionCooldown <= 0) {
      const hitAst = world.findCollidingAsteroid(flight.shipRig.position, 2.8);
      if (hitAst) {
        collisionCooldown = 0.75;
        // Gently push ship away from asteroid center so you never get stuck inside it
        const pushDir = new THREE.Vector3()
          .subVectors(flight.shipRig.position, hitAst.mesh.position)
          .normalize();
        flight.shipRig.position.addScaledVector(pushDir, 4.5);

        // Shatter the brick asteroid on impact for awesome feedback!
        world.damageAsteroid(hitAst, 10);
        weapons.spawnBrickExplosion(hitAst.mesh.position, 40, 32, true);
        applyShipDamage(26);
      }
    }

    // 6. Aim Lock-On & 3D Floating Target Brackets
    const aim = findAimLockPoint();
    activeCockpit.setReticleLocked(aim.locked);
    if (aim.drone && aim.drone !== lastLockedDrone) {
      sound.playTargetLock();
    }
    lastLockedDrone = aim.drone;

    const lockedTargetPos = aim.drone
      ? aim.drone.mesh.position
      : aim.asteroid
        ? aim.asteroid.mesh.position
        : null;
    const lockedRadius = aim.drone ? aim.drone.radius : aim.asteroid ? aim.asteroid.radius : 1;
    targetLockHud.update(dt, flight.shipRig.position, lockedTargetPos, lockedRadius, Boolean(aim.drone));

    // 7. Proton Torpedo Cooldown
    if (torpedoCooldown > 0) {
      torpedoCooldown = Math.max(0, torpedoCooldown - dt);
      if (torpedoCooldown === 0 && torpedoWasCooling) {
        torpedoWasCooling = false;
        sound.playTorpedoReady();
      }
    }

    // 8. Firing Laser Cannons (supports alternating quad X-Wing, linked twin TIE, rapid twin A-Wing!)
    fireCooldown = Math.max(0, fireCooldown - dt);
    if (input.firing && fireCooldown <= 0 && !hyperspaceFx.active) {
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
    if (input.fireTorpedoPressed && torpedoCooldown <= 0 && !hyperspaceFx.active) {
      activeCockpit.getTorpedoMuzzleWorldPosition(tmpTorpPos);
      tmpShipForward.set(0, 0, -1).applyQuaternion(flight.shipRig.quaternion).normalize();
      if (weapons.fireProtonTorpedo(tmpTorpPos, tmpShipForward, phys.speed, aim.drone, aim.asteroid)) {
        torpedoCooldown = stats.torpedoCooldown;
        torpedoWasCooling = true;
        sound.playTorpedoLaunch();
        activeCockpit.triggerDroidExcitement();
        flight.pulseHaptics(renderer, 'both', 0.72, 140);
      }
    }

    // 10. Speed Ring Gates
    const shipPos = flight.shipRig.position;
    for (const ring of world.speedRings) {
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

    // 11. Update world, weapons, hyperspace tunnel, and active cockpit!
    world.update(dt, shipPos, flight.shipRig.quaternion, phys.speed);
    hyperspaceFx.update(dt, phys.boosting);
    weapons.update(dt, world, {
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
      onTorpedoDetonated: (_pos, kills) => {
        sound.playBrickExplosion(true, true);
        activeCockpit.triggerDroidExcitement();
        if (kills > 0) sound.playDroidChirp();
        flight.pulseHaptics(renderer, 'both', 0.9, 240);
      },
    });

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
        firing: input.firing,
        speed: phys.speed,
        score,
        shields01,
        hull01,
        torpedoReady01,
        torpedoCooldownRemaining: torpedoCooldown,
        boostEnergy01: phys.boostEnergy01,
        boostOverheated: phys.boostOverheated,
        hyperspaceActive: hyperspaceFx.active,
      },
      collectRadarBlips(),
    );

    speedValEl.textContent = String(Math.round(phys.speed));
    shieldsValEl.textContent = `${Math.round(shields01 * 100)}%`;
    boostValEl.textContent = phys.boostOverheated
      ? `COOL ${Math.round(phys.boostEnergy01 * 100)}%`
      : `${Math.round(phys.boostEnergy01 * 100)}%`;
    torpValEl.textContent = torpedoCooldown <= 0 ? 'READY' : `${Math.ceil(torpedoCooldown)}s`;
  } else {
    targetLockHud.update(dt, flight.shipRig.position, null, 1, false);
    hyperspaceFx.update(dt, false);
    world.update(dt, flight.shipRig.position, flight.shipRig.quaternion, 12);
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
      },
      collectRadarBlips(),
    );
  }

  renderer.render(scene, camera);
});
