import * as THREE from 'three';
import {
  StudBatcher,
  addBrick,
  createPlasticMaterial,
  createTranslucentGlowMaterial,
} from '../brick/brickBuilder.js';
import { DifficultyConfig, HostileFireEvent } from './levelTypes.js';

export interface DefenseTurret {
  id: string;
  baseGroup: THREE.Group;
  headPivot: THREE.Group;
  position: THREE.Vector3;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  fireCooldown: number;
  inTrench: boolean;
}

export interface ShieldGenerator {
  id: string;
  group: THREE.Group;
  position: THREE.Vector3;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  beaconRing: THREE.Mesh;
}

export interface HangarBay {
  id: string;
  group: THREE.Group;
  spawnPos: THREE.Vector3;
  launchDir: THREE.Vector3;
  fieldMesh: THREE.Mesh;
  fieldMat: THREE.MeshBasicMaterial;
  leftDoor: THREE.Mesh;
  rightDoor: THREE.Mesh;
  bayW: number;
  doorClosedProgress: number; // 0 = wide open, 1 = sealed shut!
  sealed: boolean;
  flashTimer: number;
  inTrench: boolean;
}

export interface HangarController {
  id: string;
  bayId: string;
  group: THREE.Group;
  position: THREE.Vector3;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  beaconRing: THREE.Mesh;
}

export interface CannonBattery {
  id: string;
  group: THREE.Group;
  position: THREE.Vector3;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  beaconRing: THREE.Mesh;
}

export type DeathStarStage = 'hangars' | 'cannon-battery' | 'shields' | 'trench' | 'escaping' | 'destroyed';

export interface SurfaceCollisionResult {
  collided: boolean;
  hitShieldBarrier: boolean;
  normal: THREE.Vector3;
}

export interface DeathStarCallbacks {
  onTurretFire: (ev: HostileFireEvent) => void;
  onChainExplosion: (pos: THREE.Vector3, huge: boolean) => void;
  onDeathStarDestroyed: (center: THREE.Vector3) => void;
  onStageExpired: (stage: DeathStarStage) => void;
}

/**
 * Multi-Stage 2.3km LEGO Brick-Built Death Star Trench Run!
 *
 * STAGE 1 ('shields', 120s):
 *   A glowing cyan Hex-Energy Barrier seals the entire Equatorial Trench!
 *   Fight past AI TIEs & 18 tall surface turret towers to destroy 4 giant LEGO Shield Generators.
 *
 * STAGE 2 ('trench', 150s):
 *   Trench Shield shatters! Enter the front Equatorial Trench (theta = 0 deg) and fly a full
 *   180-DEGREE (~3,540m!) curved canyon run dodging trench TIE pursuers & 10 tall trench towers
 *   to fire a Proton Torpedo into the Thermal Exhaust Port on the far side (theta = 180 deg)!
 *
 * STAGE 3 ('escaping', 5.0s -> 'destroyed'):
 *   Chain reaction erupts through the trench -> pull up & watch the 2.3km Death Star explode!
 */
export class DeathStarLevel {
  public readonly root = new THREE.Group();
  public readonly center = new THREE.Vector3(0, 0, -1350);
  public readonly outerRadius = 1150;
  public readonly trenchDepth = 76;
  public readonly trenchFloorRadius = 1074;
  public readonly trenchHalfHeight = 38; // 76m tall equatorial canyon opening!

  /** Spawn 620m in front of the colossal 2.3km Death Star front face (z = -200)! */
  public readonly spawnPosition = new THREE.Vector3(0, 52, 420);
  public readonly trenchEntryPos: THREE.Vector3;
  public readonly exhaustPortPos: THREE.Vector3;
  public readonly exhaustPortRadius = 15.5;

  /** Full 180-degree equatorial run (~3,540m long!) from front equator to exact opposite side! */
  public readonly trenchRunEndAngle = Math.PI; // 180 deg!

  public readonly turrets: DefenseTurret[] = [];
  public readonly shieldGenerators: ShieldGenerator[] = [];
  public readonly hangarBays: HangarBay[] = [];
  public readonly hangarControllers: HangarController[] = [];
  public cannonBattery: CannonBattery | null = null;

  public exhaustPortAlive = true;
  public stage: DeathStarStage = 'hangars';
  public stageTimeRemaining = 120;
  public escapeTimer = 0;
  private chainSparkTimer = 0;

  // Stage time limits (seconds)
  public readonly stage0HangarsTimeLimit = 120;
  public readonly stageCannonTimeLimit = 90;
  public readonly stage1TimeLimit = 120;
  public readonly stage2TimeLimit = 150;

  private stationGroup = new THREE.Group();
  private trenchShieldMesh!: THREE.Mesh;
  private trenchShieldMat!: THREE.MeshBasicMaterial;
  private trenchShieldTex!: THREE.CanvasTexture;
  private exhaustBeaconRing!: THREE.Mesh;
  private exhaustCoreMat!: THREE.MeshStandardMaterial;

  private victoryRingMesh!: THREE.Mesh;
  private victoryRingMat!: THREE.MeshBasicMaterial;
  private victorySphereMesh!: THREE.Mesh;
  private victorySphereMat!: THREE.MeshBasicMaterial;
  private victoryFxTimer = 0;
  private giantCannonPlasmaMat: THREE.MeshStandardMaterial | null = null;
  private giantCannonMuzzleMat: THREE.MeshStandardMaterial | null = null;
  private giantCannonTurretPivot: THREE.Group | null = null;
  private giantCannonMuzzleLeft: THREE.Object3D | null = null;
  private giantCannonMuzzleRight: THREE.Object3D | null = null;
  private giantCannonBasePos = new THREE.Vector3();
  private giantCannonOutward = new THREE.Vector3(0, 0, 1);
  private giantCannonFireCooldown = 1.6;

  private matHullDark = createPlasticMaterial(0x4b5362, { roughness: 0.34, metalness: 0.14 });
  private matHullMid = createPlasticMaterial(0x6e788a, { roughness: 0.3, metalness: 0.12 });
  private matHullLight = createPlasticMaterial(0x94a0b5, { roughness: 0.28, metalness: 0.1 });
  private matTurretHead = createPlasticMaterial(0x2a3140, { roughness: 0.24, metalness: 0.18 });

  constructor() {
    this.trenchEntryPos = this.equatorPoint(0, this.outerRadius - 14, 0);
    this.exhaustPortPos = this.equatorPoint(this.trenchRunEndAngle, this.trenchFloorRadius + 3.0, 0);

    this.buildLightingAndStars();
    this.root.add(this.stationGroup);

    this.buildSphericalDeathStarWithEquatorialTrench();
    this.buildTrenchShieldBarrier();
    this.buildSuperlaserDish();
    this.buildGiantCannon();
    this.buildShieldGenerators();
    this.buildImperialHangarBays();
    this.buildEquatorialTrenchDetails();
    this.buildSurfaceAndTrenchTurrets();
    this.buildThermalExhaustPort();
    this.buildVictorySupernovaFx();
  }

  public equatorPoint(angleRad: number, radius: number, yOffset = 0): THREE.Vector3 {
    return new THREE.Vector3(
      this.center.x + Math.sin(angleRad) * radius,
      this.center.y + yOffset,
      this.center.z + Math.cos(angleRad) * radius,
    );
  }

  public spherePoint(latRad: number, lonRad: number, radius: number): THREE.Vector3 {
    const cosLat = Math.cos(latRad);
    return new THREE.Vector3(
      this.center.x + Math.sin(lonRad) * cosLat * radius,
      this.center.y + Math.sin(latRad) * radius,
      this.center.z + Math.cos(lonRad) * cosLat * radius,
    );
  }

  public reset(): void {
    this.stage = 'hangars';
    this.stageTimeRemaining = this.stage0HangarsTimeLimit;
    this.exhaustPortAlive = true;
    this.escapeTimer = 0;
    this.victoryFxTimer = 0;
    this.stationGroup.visible = true;
    this.trenchShieldMesh.visible = true;
    this.victoryRingMesh.visible = false;
    this.victorySphereMesh.visible = false;
    this.exhaustCoreMat.emissive.setHex(0x38e8ff);
    this.exhaustCoreMat.emissiveIntensity = 2.4;

    for (const bay of this.hangarBays) {
      bay.sealed = false;
      bay.doorClosedProgress = 0;
      bay.fieldMesh.visible = true;
      bay.leftDoor.position.x = -(bay.bayW * 0.78);
      bay.rightDoor.position.x = bay.bayW * 0.78;
    }

    for (const ctrl of this.hangarControllers) {
      ctrl.alive = true;
      ctrl.hp = ctrl.maxHp;
      ctrl.group.visible = true;
    }

    if (this.cannonBattery) {
      this.cannonBattery.alive = true;
      this.cannonBattery.hp = this.cannonBattery.maxHp;
      this.cannonBattery.group.visible = true;
    }
    this.giantCannonFireCooldown = 1.6;
    if (this.giantCannonPlasmaMat) {
      this.giantCannonPlasmaMat.color.setHex(0x38ff68);
      this.giantCannonPlasmaMat.emissive.setHex(0x38ff68);
      this.giantCannonPlasmaMat.emissiveIntensity = 1.9;
    }
    if (this.giantCannonMuzzleMat) {
      this.giantCannonMuzzleMat.color.setHex(0x9effae);
      this.giantCannonMuzzleMat.emissive.setHex(0x9effae);
      this.giantCannonMuzzleMat.emissiveIntensity = 2.5;
    }

    for (const g of this.shieldGenerators) {
      g.alive = true;
      g.hp = g.maxHp;
      g.group.visible = true;
    }

    for (const t of this.turrets) {
      t.alive = true;
      t.hp = t.maxHp;
      t.baseGroup.visible = true;
      t.fireCooldown = 0.8 + Math.random() * 2.0;
    }
  }

  public getRemainingHangarControllersCount(): number {
    let n = 0;
    for (const c of this.hangarControllers) {
      if (c.alive) n++;
    }
    return n;
  }

  public getRemainingGeneratorsCount(): number {
    let n = 0;
    for (const g of this.shieldGenerators) {
      if (g.alive) n++;
    }
    return n;
  }

  public formatTime(seconds: number): string {
    const s = Math.max(0, Math.ceil(seconds));
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${mins}:${String(rem).padStart(2, '0')}`;
  }

  public getObjectiveText(sFoilsOpen: boolean, isXWing: boolean): string {
    if (this.stage === 'destroyed') return 'VICTORY! DEATH STAR GONE!';
    if (this.stage === 'escaping') return `PULL UP! ESCAPE ${this.escapeTimer.toFixed(1)}s`;
    const clk = this.formatTime(this.stageTimeRemaining);
    if (this.stage === 'hangars') {
      const left = this.getRemainingHangarControllersCount();
      if (isXWing && !sFoilsOpen) return `LOCK S-FOILS! HANGARS:${left} [${clk}]`;
      return `SEAL HANGARS: ${left}/2 [${clk}]`;
    }
    if (this.stage === 'cannon-battery') {
      return `CANNON BATTERY [${clk}]`;
    }
    if (this.stage === 'shields') {
      const left = this.getRemainingGeneratorsCount();
      return `SHIELD GENS: ${left}/4 [${clk}]`;
    }
    return `TRENCH -> EXHAUST [${clk}]`;
  }

  public damageHangarController(ctrl: HangarController, dmg: number): { destroyed: boolean; allSealed: boolean } {
    if (!ctrl.alive) return { destroyed: false, allSealed: false };
    ctrl.hp -= dmg;
    if (ctrl.hp <= 0) {
      ctrl.alive = false;
      ctrl.group.visible = false;

      // Slam the matching Hangar Bay blast doors SHUT so no more TIE fighters can come out!
      const bay = this.hangarBays.find((b) => b.id === ctrl.bayId);
      if (bay) {
        bay.sealed = true;
        bay.fieldMesh.visible = false;
      }

      const allSealed = this.getRemainingHangarControllersCount() === 0;
      if (allSealed && this.stage === 'hangars') {
        this.stage = 'cannon-battery';
        this.stageTimeRemaining = this.stageCannonTimeLimit;
      }
      return { destroyed: true, allSealed };
    }
    return { destroyed: false, allSealed: false };
  }

  public damageCannonBattery(dmg: number): boolean {
    if (this.stage !== 'cannon-battery' || !this.cannonBattery || !this.cannonBattery.alive) {
      return false;
    }
    this.cannonBattery.hp -= dmg;
    if (this.cannonBattery.hp <= 0) {
      this.cannonBattery.alive = false;
      this.cannonBattery.group.visible = false;
      // Power down the Giant Cannon's glowing plasma rings & muzzle cores!
      if (this.giantCannonPlasmaMat) {
        this.giantCannonPlasmaMat.color.setHex(0x283238);
        this.giantCannonPlasmaMat.emissive.setHex(0x000000);
        this.giantCannonPlasmaMat.emissiveIntensity = 0;
      }
      if (this.giantCannonMuzzleMat) {
        this.giantCannonMuzzleMat.color.setHex(0x1f252e);
        this.giantCannonMuzzleMat.emissive.setHex(0x000000);
        this.giantCannonMuzzleMat.emissiveIntensity = 0;
      }
      this.stage = 'shields';
      this.stageTimeRemaining = this.stage1TimeLimit;
      return true;
    }
    return false;
  }

  public damageShieldGenerator(gen: ShieldGenerator, dmg: number): { destroyed: boolean; allDown: boolean } {
    if (this.stage !== 'shields' || !gen.alive) return { destroyed: false, allDown: false };
    gen.hp -= dmg;
    if (gen.hp <= 0) {
      gen.alive = false;
      gen.group.visible = false;
      const allDown = this.getRemainingGeneratorsCount() === 0;
      if (allDown && this.stage === 'shields') {
        this.stage = 'trench';
        this.stageTimeRemaining = this.stage2TimeLimit;
        this.trenchShieldMesh.visible = false;
      }
      return { destroyed: true, allDown };
    }
    return { destroyed: false, allDown: false };
  }

  public triggerExhaustPortHit(): boolean {
    if (this.stage !== 'trench' || !this.exhaustPortAlive) return false;
    this.exhaustPortAlive = false;
    this.stage = 'escaping';
    this.escapeTimer = 5.0;
    this.chainSparkTimer = 0;
    this.exhaustCoreMat.emissive.setHex(0xff5522);
    this.exhaustCoreMat.emissiveIntensity = 5.0;
    return true;
  }

  public damageTurret(turret: DefenseTurret, dmg: number): boolean {
    if (!turret.alive) return false;
    turret.hp -= dmg;
    if (turret.hp <= 0) {
      turret.alive = false;
      turret.baseGroup.visible = false;
      return true;
    }
    return false;
  }

  /**
   * Runs EVERY SINGLE FRAME so the Death Star & Stage 1 Trench Shield Barrier are 100% SOLID.
   * Clamps shipPos cleanly outside the hull and returns the outward surface normal so
   * FlightController can animate a smooth physical recoil bounce (no jarring 1-frame snap!).
   */
  public enforceSolidCollision(shipPos: THREE.Vector3): SurfaceCollisionResult {
    const zeroNormal = new THREE.Vector3(0, 1, 0);
    if (this.stage === 'destroyed') {
      return { collided: false, hitShieldBarrier: false, normal: zeroNormal };
    }

    const rel = new THREE.Vector3().subVectors(shipPos, this.center);
    const r = rel.length();
    const absY = Math.abs(rel.y);
    const shipMargin = 4.5;

    // 1. TRENCH SHIELD BARRIER: seals the entire outer sphere smoothly until hangars, cannon battery & generators are cleared!
    if (this.stage === 'hangars' || this.stage === 'cannon-battery' || this.stage === 'shields') {
      const solidR = this.outerRadius + shipMargin;
      if (r < solidR) {
        const normal = rel.clone().normalize();
        const inTrenchBand = absY < this.trenchHalfHeight + 5;
        shipPos.copy(this.center).addScaledVector(normal, solidR + 0.5);
        return { collided: true, hitShieldBarrier: inTrenchBand, normal };
      }
      return { collided: false, hitShieldBarrier: false, normal: zeroNormal };
    }

    // 2. STAGE 2+ OPEN EQUATORIAL TRENCH: exact solid spherical hull + carved trench canyon!
    const inTrenchSlot = absY < this.trenchHalfHeight - shipMargin;

    if (inTrenchSlot) {
      const minFloorR = this.trenchFloorRadius + shipMargin;
      if (r < minFloorR) {
        const normal = rel.clone().normalize();
        shipPos.copy(this.center).addScaledVector(normal, minFloorR + 0.5);
        return { collided: true, hitShieldBarrier: false, normal };
      }
      return { collided: false, hitShieldBarrier: false, normal: zeroNormal };
    }

    const solidHullR = this.outerRadius + shipMargin;
    if (r < solidHullR) {
      if (r < this.outerRadius - 5.0 && absY < this.trenchHalfHeight + 8.0) {
        const normal = new THREE.Vector3(0, -Math.sign(rel.y), 0);
        shipPos.y = this.center.y + Math.sign(rel.y) * (this.trenchHalfHeight - shipMargin - 0.5);
        return { collided: true, hitShieldBarrier: false, normal };
      } else {
        const normal = rel.clone().normalize();
        shipPos.copy(this.center).addScaledVector(normal, solidHullR + 0.5);
        return { collided: true, hitShieldBarrier: false, normal };
      }
    }

    return { collided: false, hitShieldBarrier: false, normal: zeroNormal };
  }

  public isPlayerInTrench(playerPos: THREE.Vector3): boolean {
    if (this.stage !== 'trench') return false;
    const rel = new THREE.Vector3().subVectors(playerPos, this.center);
    return rel.length() < this.outerRadius + 18 && Math.abs(rel.y) < this.trenchHalfHeight + 14;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    playerActive: boolean,
    difficulty: DifficultyConfig,
    callbacks: DeathStarCallbacks,
  ): void {
    const t = performance.now() * 0.001;

    // 1. Animate Stage 1 Trench Shield Energy Barrier & Shield Generator beacons
    if (this.trenchShieldMesh.visible) {
      this.trenchShieldTex.offset.x += dt * 0.45;
      this.trenchShieldTex.offset.y += dt * 0.2;
      this.trenchShieldMat.opacity = 0.42 + 0.14 * Math.sin(t * 5.0);
    }

    for (const g of this.shieldGenerators) {
      if (!g.alive) continue;
      g.beaconRing.rotation.z += dt * 2.2;
      g.beaconRing.scale.setScalar(1 + Math.sin(t * 4.5) * 0.12);
    }

    for (const ctrl of this.hangarControllers) {
      if (!ctrl.alive) continue;
      ctrl.beaconRing.rotation.z += dt * 2.5;
      ctrl.beaconRing.scale.setScalar(1 + Math.sin(t * 5.2) * 0.14);
    }

    if (this.cannonBattery && this.cannonBattery.alive) {
      this.cannonBattery.beaconRing.rotation.z += dt * 2.8;
      this.cannonBattery.beaconRing.scale.setScalar(1 + Math.sin(t * 6.0) * 0.14);
    }

    // Animate Hangar Bay magnetic containment field shimmer, launch flashes, AND sliding blast doors!
    for (const bay of this.hangarBays) {
      if (bay.sealed && bay.doorClosedProgress < 1) {
        bay.doorClosedProgress = Math.min(1, bay.doorClosedProgress + dt * 0.95);
        // Smooth ease-in-out heavy blast door slam!
        const ease = bay.doorClosedProgress * bay.doorClosedProgress * (3 - 2 * bay.doorClosedProgress);
        const openX = bay.bayW * 0.78;
        const closedX = bay.bayW * 0.255;
        const curX = THREE.MathUtils.lerp(openX, closedX, ease);
        bay.leftDoor.position.x = -curX;
        bay.rightDoor.position.x = curX;
      }

      if (!bay.sealed) {
        if (bay.flashTimer > 0) {
          bay.flashTimer = Math.max(0, bay.flashTimer - dt);
          const boost = bay.flashTimer / 0.45;
          bay.fieldMat.opacity = 0.42 + boost * 0.52;
          bay.fieldMat.color.setHex(boost > 0.35 ? 0xffffff : 0x70f0ff);
        } else {
          bay.fieldMat.opacity = 0.36 + 0.08 * Math.sin(t * 4.0);
          bay.fieldMat.color.setHex(0x64dcff);
        }
      }
    }

    // 2. Tick Stage Countdown Timer (when player is actively flying!)
    if (
      playerActive &&
      (this.stage === 'hangars' ||
        this.stage === 'cannon-battery' ||
        this.stage === 'shields' ||
        this.stage === 'trench')
    ) {
      this.stageTimeRemaining -= dt;
      if (this.stageTimeRemaining <= 0) {
        this.stageTimeRemaining = 0;
        callbacks.onStageExpired(this.stage);
        return;
      }
    }

    // 3. Pulse the Thermal Exhaust Port holo-beacon
    if (this.exhaustBeaconRing) {
      this.exhaustBeaconRing.rotation.z += dt * 2.0;
      this.exhaustBeaconRing.scale.setScalar(1 + Math.sin(t * 5.5) * 0.14);
    }

    // 4. Chain-reaction escape sequence -> GIGANTIC Death Star Supernova!
    if (this.stage === 'escaping') {
      this.escapeTimer -= dt;
      this.chainSparkTimer -= dt;
      if (this.chainSparkTimer <= 0) {
        this.chainSparkTimer = 0.28;
        const randAngle = Math.random() * this.trenchRunEndAngle;
        const p = this.equatorPoint(randAngle, this.trenchFloorRadius + 18, (Math.random() - 0.5) * 28);
        callbacks.onChainExplosion(p, false);
      }

      if (this.escapeTimer <= 0) {
        this.stage = 'destroyed';
        this.stationGroup.visible = false;
        this.victoryFxTimer = 4.0;
        this.victoryRingMesh.position.copy(this.center);
        this.victoryRingMesh.scale.setScalar(1);
        this.victoryRingMesh.visible = true;
        this.victorySphereMesh.position.copy(this.center);
        this.victorySphereMesh.scale.setScalar(1);
        this.victorySphereMesh.visible = true;
        callbacks.onDeathStarDestroyed(this.center.clone());
      }
    }

    // 5. Animate Death Star supernova expanding shockwave ring!
    if (this.victoryFxTimer > 0) {
      this.victoryFxTimer = Math.max(0, this.victoryFxTimer - dt);
      const p = 1 - this.victoryFxTimer / 4.0;
      const eased = 1 - Math.pow(1 - p, 2.2);
      this.victoryRingMesh.scale.setScalar(1 + eased * 1950);
      this.victoryRingMat.opacity = (1 - p) * 0.96;
      this.victorySphereMesh.scale.setScalar(1 + eased * 1150);
      this.victorySphereMat.opacity = Math.max(0, (1 - p * 1.35) * 0.88);
      if (this.victoryFxTimer <= 0) {
        this.victoryRingMesh.visible = false;
        this.victorySphereMesh.visible = false;
      }
    }

    // 6. Swivel live brick turbolaser towers toward the player & fire green bolts!
    if (
      this.stage === 'hangars' ||
      this.stage === 'cannon-battery' ||
      this.stage === 'shields' ||
      this.stage === 'trench'
    ) {
      for (const turret of this.turrets) {
        if (!turret.alive) continue;
        // Trench turrets wait until Stage 3 (once the trench shield drops!)
        if (turret.inTrench && this.stage !== 'trench') continue;

        const dist = turret.position.distanceTo(playerPos);
        if (dist < 460) {
          turret.headPivot.lookAt(playerPos);
        }

        turret.fireCooldown -= dt;
        if (playerActive && turret.fireCooldown <= 0 && dist < 430 && dist > 20) {
          const turretNormal = new THREE.Vector3().subVectors(turret.position, this.center).normalize();
          const toPlayer = new THREE.Vector3().subVectors(playerPos, turret.position).normalize();
          if (turretNormal.dot(toPlayer) > -0.15) {
            turret.fireCooldown = difficulty.turretFireInterval * (0.8 + Math.random() * 0.55);
            const spread = difficulty.enemyAccuracySpread * 1.2;
            toPlayer.x += (Math.random() - 0.5) * spread;
            toPlayer.y += (Math.random() - 0.5) * spread;
            toPlayer.z += (Math.random() - 0.5) * spread;
            toPlayer.normalize();

            callbacks.onTurretFire({
              origin: turret.position.clone().addScaledVector(toPlayer, 6.5),
              direction: toPlayer,
              color: 0x3dff52,
              damage: difficulty.turretDamage,
              speed: 205,
            });
          } else {
            turret.fireCooldown = 1.0;
          }
        }
      }
      // 7. Giant Heavy Turbolaser Cannon tracks & fires twin emerald blasts until its Battery is destroyed!
      if (this.cannonBattery && this.cannonBattery.alive && this.giantCannonTurretPivot) {
        const distToCannon = this.giantCannonBasePos.distanceTo(playerPos);
        const toPlayer = new THREE.Vector3().subVectors(playerPos, this.giantCannonBasePos).normalize();
        const inFrontHemisphere = this.giantCannonOutward.dot(toPlayer) > -0.05;

        if (distToCannon < 1200 && inFrontHemisphere) {
          this.giantCannonTurretPivot.lookAt(playerPos);
        }

        this.giantCannonFireCooldown -= dt;
        // Charge-up glow pulse right before firing!
        if (this.giantCannonPlasmaMat && this.giantCannonMuzzleMat) {
          const charge = this.giantCannonFireCooldown < 0.75
            ? 1 - Math.max(0, this.giantCannonFireCooldown) / 0.75
            : 0;
          this.giantCannonPlasmaMat.emissiveIntensity = 1.9 + charge * 2.8;
          this.giantCannonMuzzleMat.emissiveIntensity = 2.5 + charge * 3.5;
        }

        if (playerActive && inFrontHemisphere && distToCannon < 1100 && distToCannon > 40 && this.giantCannonFireCooldown <= 0) {
          this.giantCannonFireCooldown = Math.max(1.8, difficulty.turretFireInterval * 1.65);

          const muzzles = [this.giantCannonMuzzleLeft, this.giantCannonMuzzleRight];
          for (const muzzle of muzzles) {
            if (!muzzle) continue;
            const origin = new THREE.Vector3();
            muzzle.getWorldPosition(origin);
            const dir = new THREE.Vector3().subVectors(playerPos, origin).normalize();
            const spread = difficulty.enemyAccuracySpread * 0.75;
            dir.x += (Math.random() - 0.5) * spread;
            dir.y += (Math.random() - 0.5) * spread;
            dir.z += (Math.random() - 0.5) * spread;
            dir.normalize();

            callbacks.onTurretFire({
              origin,
              direction: dir,
              color: 0x6bff4d,
              damage: Math.round(difficulty.turretDamage * 1.45),
              speed: 255,
            });
          }
        }
      }
    }
  }

  private buildLightingAndStars(): void {
    const keyLight = new THREE.DirectionalLight(0xfff3de, 2.4);
    keyLight.position.set(280, 340, 420);
    this.root.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x5a9cff, 1.05);
    rimLight.position.set(-360, -140, -520);
    this.root.add(rimLight);

    const hemi = new THREE.HemisphereLight(0x8bb8ff, 0x1a2030, 0.72);
    this.root.add(hemi);

    const starCount = 2600;
    const positions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 3400 + Math.random() * 1400;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.root.add(
      new THREE.Points(
        starGeo,
        new THREE.PointsMaterial({ color: 0xeaf3ff, size: 5.5, transparent: true, opacity: 0.95 }),
      ),
    );

    const yavin = new THREE.Mesh(
      new THREE.SphereGeometry(380, 26, 20),
      new THREE.MeshStandardMaterial({ color: 0xd45b2c, roughness: 0.72, metalness: 0.04 }),
    );
    yavin.position.set(1350, 720, -3400);
    this.root.add(yavin);
  }

  private buildSphericalDeathStarWithEquatorialTrench(): void {
    const R = this.outerRadius;
    const halfH = this.trenchHalfHeight;
    const latAngle = Math.asin(halfH / R);
    const rimRadius = Math.sqrt(R * R - halfH * halfH);

    const dsTex = this.createLegoDeathStarTexture();
    const hullMat = new THREE.MeshStandardMaterial({
      map: dsTex,
      roughness: 0.42,
      metalness: 0.16,
    });

    const dsGroup = new THREE.Group();
    dsGroup.position.copy(this.center);
    this.stationGroup.add(dsGroup);

    const northHem = new THREE.Mesh(
      new THREE.SphereGeometry(R, 80, 28, 0, Math.PI * 2, 0, Math.PI * 0.5 - latAngle),
      hullMat,
    );
    dsGroup.add(northHem);

    const southHem = new THREE.Mesh(
      new THREE.SphereGeometry(R, 80, 28, 0, Math.PI * 2, Math.PI * 0.5 + latAngle, Math.PI * 0.5 - latAngle),
      hullMat,
    );
    dsGroup.add(southHem);

    const floorMat = new THREE.MeshStandardMaterial({
      map: this.createTrenchFloorTexture(),
      roughness: 0.36,
      metalness: 0.18,
    });
    const floorCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(this.trenchFloorRadius, this.trenchFloorRadius, halfH * 2 + 0.5, 128, 1, true),
      floorMat,
    );
    dsGroup.add(floorCyl);

    const wallMat = createPlasticMaterial(0x596274, { roughness: 0.32, metalness: 0.16 });
    const ringGeo = new THREE.RingGeometry(this.trenchFloorRadius, rimRadius, 128);

    const northWall = new THREE.Mesh(ringGeo, wallMat);
    northWall.rotation.x = Math.PI * 0.5;
    northWall.position.y = halfH;
    dsGroup.add(northWall);

    const southWall = new THREE.Mesh(ringGeo, wallMat);
    southWall.rotation.x = -Math.PI * 0.5;
    southWall.position.y = -halfH;
    dsGroup.add(southWall);

    // Raised LEGO armor greebles across the colossal front face
    const greebleSpots: Array<[number, number, number]> = [
      [8, -10, 48], [14, 12, 54], [10, 26, 44], [-9, 14, 50], [-14, -18, 48],
      [-10, 28, 44], [22, 6, 52], [-22, 4, 46], [8, 42, 44], [-8, 44, 48],
      [12, 58, 48], [-12, 60, 44], [8, 92, 46], [-9, 125, 44], [10, 155, 46],
    ];
    for (const [latDeg, lonDeg, size] of greebleSpots) {
      const p = this.spherePoint(
        THREE.MathUtils.degToRad(latDeg),
        THREE.MathUtils.degToRad(lonDeg),
        R - 2,
      );
      const block = new THREE.Mesh(
        new THREE.BoxGeometry(size, size * 0.75, 16),
        Math.random() < 0.5 ? this.matHullLight : this.matHullDark,
      );
      block.position.copy(p);
      block.lookAt(this.center);
      this.stationGroup.add(block);
    }
  }

  /**
   * Glowing cyan translucent Hex-Energy Barrier wrapping the entire 360-degree equatorial trench
   * opening during Stage 1 until all 4 Shield Generators are destroyed!
   */
  private buildTrenchShieldBarrier(): void {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgba(20, 185, 255, 0.25)';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = 'rgba(130, 242, 255, 0.92)';
    ctx.lineWidth = 3;
    for (let x = 0; x < 256; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 16, 64);
      ctx.lineTo(x, 128);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, 64);
    ctx.lineTo(256, 64);
    ctx.stroke();

    this.trenchShieldTex = new THREE.CanvasTexture(canvas);
    this.trenchShieldTex.colorSpace = THREE.SRGBColorSpace;
    this.trenchShieldTex.wrapS = THREE.RepeatWrapping;
    this.trenchShieldTex.wrapT = THREE.RepeatWrapping;
    this.trenchShieldTex.repeat.set(44, 1);

    this.trenchShieldMat = new THREE.MeshBasicMaterial({
      map: this.trenchShieldTex,
      color: 0x45eeff,
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.trenchShieldMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(
        this.outerRadius + 1,
        this.outerRadius + 1,
        this.trenchHalfHeight * 2 + 2,
        128,
        1,
        true,
      ),
      this.trenchShieldMat,
    );
    this.trenchShieldMesh.position.copy(this.center);
    this.stationGroup.add(this.trenchShieldMesh);
  }

  /**
   * 4 Giant Glowing LEGO Shield Generator Domes perched prominently across the front face!
   * Destroy all 4 in Stage 1 to drop the Equatorial Trench Barrier!
   */
  private buildShieldGenerators(): void {
    const genCoordsDeg: Array<[number, number]> = [
      [11, -15],  // Upper-Left guarding approach
      [11, 15],   // Upper-Right guarding approach
      [-11, -13], // Lower-Left guarding approach
      [-11, 17],  // Lower-Right near trench mouth
    ];

    const domeMat = createTranslucentGlowMaterial(0x38e8ff, 2.2);
    const beaconMat = createTranslucentGlowMaterial(0x70f8ff, 2.0);
    const pylonMat = createPlasticMaterial(0xdbe2ee, { roughness: 0.24, metalness: 0.14 });

    genCoordsDeg.forEach(([latDeg, lonDeg], idx) => {
      const basePos = this.spherePoint(
        THREE.MathUtils.degToRad(latDeg),
        THREE.MathUtils.degToRad(lonDeg),
        this.outerRadius - 2,
      );
      const normal = new THREE.Vector3().subVectors(basePos, this.center).normalize();

      const g = new THREE.Group();
      g.position.copy(basePos);
      g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
      this.stationGroup.add(g);

      // Towering chunky LEGO reactor base & twin emitter pylons (34m tall!)
      addBrick(g, null, 0, 6, 0, 22, 12, 22, this.matHullDark);
      addBrick(g, null, 0, 15, 0, 14, 8, 14, pylonMat);

      // Glowing translucent cyan LEGO energy generator sphere!
      const coreDome = new THREE.Mesh(new THREE.SphereGeometry(10.5, 18, 14), domeMat);
      coreDome.position.y = 26;
      g.add(coreDome);

      // Equatorial metallic collar & pulsing holo-beacon ring so you spot them from 600m away!
      const collar = new THREE.Mesh(new THREE.TorusGeometry(11.2, 1.4, 8, 18), this.matHullLight);
      collar.rotation.x = Math.PI * 0.5;
      collar.position.y = 26;
      g.add(collar);

      const beaconRing = new THREE.Mesh(new THREE.TorusGeometry(16, 1.1, 8, 24), beaconMat);
      beaconRing.position.y = 26;
      g.add(beaconRing);

      const worldCorePos = basePos.clone().addScaledVector(normal, 26);
      this.shieldGenerators.push({
        id: `shield-gen-${idx}`,
        group: g,
        position: worldCorePos,
        radius: 14.5,
        hp: 4, // 4 laser hits OR 1 Proton Torpedo!
        maxHp: 4,
        alive: true,
        beaconRing,
      });
    });
  }

  public triggerHangarLaunchFlash(bay: HangarBay): void {
    bay.flashTimer = 0.45;
  }

  /**
   * Builds 3 iconic LEGO Imperial Death Star Hangar Bays (Docking Bay 327 style!)
   * that AI TIE Fighters physically launch straight out of!
   */
  private buildImperialHangarBays(): void {
    const matBayInterior = createPlasticMaterial(0x131722, { roughness: 0.5, metalness: 0.2 });
    const matStripWhite = createTranslucentGlowMaterial(0xeef8ff, 2.2);
    const matRunwayAmber = createTranslucentGlowMaterial(0xff9b24, 1.9);

    const createBay = (
      id: string,
      worldPos: THREE.Vector3,
      outwardNormal: THREE.Vector3,
      bayW: number,
      bayH: number,
      inTrench: boolean,
    ) => {
      const g = new THREE.Group();
      g.position.copy(worldPos);
      // Local +Z faces outward along outwardNormal (direction TIEs launch!)
      g.lookAt(worldPos.clone().add(outwardNormal));
      this.stationGroup.add(g);

      // Heavy armored stepped LEGO docking bay frame (scaled up for monumental 2.3km presence!)
      const frameT = inTrench ? 6.5 : 10.5;
      const depth = inTrench ? 32 : 48;
      addBrick(g, null, 0, bayH * 0.5 + frameT * 0.5, 0, bayW + frameT * 2, frameT, depth, this.matHullLight);
      addBrick(g, null, 0, -(bayH * 0.5 + frameT * 0.5), 0, bayW + frameT * 2, frameT, depth, this.matHullLight);
      addBrick(g, null, -(bayW * 0.5 + frameT * 0.5), 0, 0, frameT, bayH, depth, this.matHullDark);
      addBrick(g, null, bayW * 0.5 + frameT * 0.5, 0, 0, frameT, bayH, depth, this.matHullDark);

      // Dark recessed interior back wall, floor & ceiling so you can look deep INSIDE the hangar!
      addBrick(g, null, 0, 0, -depth * 0.48, bayW, bayH, 4, matBayInterior);
      addBrick(g, null, 0, -bayH * 0.48, -depth * 0.08, bayW, 2.2, depth * 0.88, matBayInterior);
      addBrick(g, null, 0, bayH * 0.48, -depth * 0.08, bayW, 2.2, depth * 0.88, matBayInterior);

      // Iconic bright glowing white overhead hangar ceiling light panels + amber deck guide strips!
      for (const sx of [-bayW * 0.32, -bayW * 0.11, bayW * 0.11, bayW * 0.32]) {
        addBrick(g, null, sx, bayH * 0.42, -4, 5.2, 1.6, depth * 0.72, matStripWhite);
      }
      for (const sx of [-bayW * 0.36, bayW * 0.36]) {
        addBrick(g, null, sx, -bayH * 0.42, 6, 3.6, 1.6, depth * 0.76, matRunwayAmber);
      }
      // Corner amber docking approach beacons outside the bay mouth
      const beaconSz = inTrench ? 4.5 : 7.0;
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const b = new THREE.Mesh(new THREE.BoxGeometry(beaconSz, beaconSz, beaconSz), matRunwayAmber);
          b.position.set(sx * (bayW * 0.5 + frameT * 0.5), sy * (bayH * 0.5 + frameT * 0.5), depth * 0.52);
          g.add(b);
        }
      }

      // Shimmering translucent blue-white magnetic containment forcefield across the bay opening!
      const fieldMat = new THREE.MeshBasicMaterial({
        color: 0x64dcff,
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const fieldMesh = new THREE.Mesh(new THREE.PlaneGeometry(bayW, bayH), fieldMat);
      fieldMesh.position.z = depth * 0.42;
      g.add(fieldMesh);

      // Massive Sliding Armored LEGO Blast Doors (tucked open in pockets, slam shut when Controller is blown up!)
      const doorMat = createPlasticMaterial(0x3b4252, { roughness: 0.3, metalness: 0.22 });
      const stripeMat = createPlasticMaterial(0xf29f24, { roughness: 0.25, metalness: 0.1 });
      const doorW = bayW * 0.52;
      const doorH = bayH * 1.02;

      const buildDoorLeaf = (side: -1 | 1) => {
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, 5.5), doorMat);
        leaf.position.set(side * (bayW * 0.78), 0, depth * 0.34);
        // High-visibility amber hazard edge stripe along the inner meeting seam!
        const edgeStripe = new THREE.Mesh(new THREE.BoxGeometry(3.5, doorH * 0.9, 6.2), stripeMat);
        edgeStripe.position.x = -side * (doorW * 0.46);
        leaf.add(edgeStripe);
        g.add(leaf);
        return leaf;
      };

      const leftDoor = buildDoorLeaf(-1);
      const rightDoor = buildDoorLeaf(1);

      // Build the destructible Hangar Door Controller Tower right beside each front Hangar Bay!
      if (!inTrench) {
        const ctrlGroup = new THREE.Group();
        const sideSign = id === 'docking-bay-327' ? 1 : -1;
        // Perched right beside the hangar mouth so it's unmistakably linked to that bay!
        const localCtrlX = sideSign * (bayW * 0.5 + frameT + 14);
        ctrlGroup.position.set(localCtrlX, 0, depth * 0.35);
        g.add(ctrlGroup);

        // Armored LEGO control tower + pulsing bright orange-red reactor core!
        addBrick(ctrlGroup, null, 0, 0, 0, 18, 22, 18, this.matHullDark);
        addBrick(ctrlGroup, null, 0, 0, 11, 12, 16, 10, this.matHullLight);

        const coreGlow = createTranslucentGlowMaterial(0xff6b1a, 2.5);
        const core = new THREE.Mesh(new THREE.SphereGeometry(8.5, 16, 14), coreGlow);
        core.position.set(0, 0, 18);
        ctrlGroup.add(core);

        const beaconRing = new THREE.Mesh(
          new THREE.TorusGeometry(13.5, 1.2, 8, 24),
          createTranslucentGlowMaterial(0xffaa2b, 2.2),
        );
        beaconRing.position.set(0, 0, 18);
        ctrlGroup.add(beaconRing);

        // Compute world position of the controller core for target lock & collision!
        g.updateMatrixWorld(true);
        const worldCtrlPos = new THREE.Vector3(0, 0, 18);
        ctrlGroup.localToWorld(worldCtrlPos);

        this.hangarControllers.push({
          id: `ctrl-${id}`,
          bayId: id,
          group: ctrlGroup,
          position: worldCtrlPos,
          radius: 14.0,
          hp: 3, // 3 laser hits OR 1 Proton Torpedo!
          maxHp: 3,
          alive: true,
          beaconRing,
        });
      }

      // TIE spawn point sits just inside the glowing hangar bay, launching straight outward along outwardNormal!
      const spawnPos = worldPos.clone().addScaledVector(outwardNormal, 6);
      this.hangarBays.push({
        id,
        group: g,
        spawnPos,
        launchDir: outwardNormal.clone().normalize(),
        fieldMesh,
        fieldMat,
        leftDoor,
        rightDoor,
        bayW,
        doorClosedProgress: 0,
        sealed: false,
        flashTimer: 0,
        inTrench,
      });
    };

    // 1. Main Front Docking Bay 327 (HUGE 115m x 56m glowing Imperial bay — impossible to miss!)
    const bay1Pos = this.spherePoint(
      THREE.MathUtils.degToRad(6.8),
      THREE.MathUtils.degToRad(10.5),
      this.outerRadius - 8,
    );
    createBay('docking-bay-327', bay1Pos, new THREE.Vector3().subVectors(bay1Pos, this.center).normalize(), 115, 56, false);

    // 2. Lower-Left Front Launch Bay (105m x 50m!)
    const bay2Pos = this.spherePoint(
      THREE.MathUtils.degToRad(-6.8),
      THREE.MathUtils.degToRad(-10.5),
      this.outerRadius - 8,
    );
    createBay('launch-bay-west', bay2Pos, new THREE.Vector3().subVectors(bay2Pos, this.center).normalize(), 105, 50, false);

    // 3. Equatorial Trench Launch Bay (huge 72m x 42m bay built right into the 76m trench wall!)
    const bay3Pos = this.equatorPoint(THREE.MathUtils.degToRad(56), this.trenchFloorRadius - 4, 0);
    const bay3Normal = new THREE.Vector3().subVectors(bay3Pos, this.center).setY(0).normalize();
    createBay('trench-hangar-bay', bay3Pos, bay3Normal, 72, 42, true);
  }

  private buildSuperlaserDish(): void {
    const lat = THREE.MathUtils.degToRad(26);
    const lon = THREE.MathUtils.degToRad(-21);
    const pos = this.spherePoint(lat, lon, this.outerRadius - 4);
    const outward = new THREE.Vector3().subVectors(pos, this.center).normalize();

    const dishGroup = new THREE.Group();
    dishGroup.position.copy(pos);
    dishGroup.lookAt(pos.clone().add(outward));
    this.stationGroup.add(dishGroup);

    const outerRim = new THREE.Mesh(new THREE.TorusGeometry(210, 18, 10, 36), this.matHullLight);
    dishGroup.add(outerRim);

    const midRim = new THREE.Mesh(new THREE.TorusGeometry(132, 11, 8, 32), this.matHullMid);
    midRim.position.z = -9;
    dishGroup.add(midRim);

    const bowl = new THREE.Mesh(
      new THREE.CircleGeometry(206, 36),
      createPlasticMaterial(0x373e4c, { roughness: 0.36, metalness: 0.2 }),
    );
    bowl.position.z = -12;
    dishGroup.add(bowl);

    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(9, 182, 8), this.matHullLight);
      rib.position.set(Math.cos(ang) * 105, Math.sin(ang) * 105, -6);
      rib.rotation.z = ang - Math.PI * 0.5;
      dishGroup.add(rib);
    }

    const emitterRing = new THREE.Mesh(
      new THREE.TorusGeometry(48, 5.5, 8, 24),
      createTranslucentGlowMaterial(0x38ff5e, 1.5),
    );
    emitterRing.position.z = 4;
    dishGroup.add(emitterRing);

    const emitterCore = new THREE.Mesh(
      new THREE.CircleGeometry(20, 16),
      createTranslucentGlowMaterial(0xa4ffad, 2.2),
    );
    emitterCore.position.z = 6;
    dishGroup.add(emitterCore);
  }

  /**
   * Giant Heavy Turbolaser Cannon mounted on the upper-right Northern Hemisphere
   * at (379.1, 483.4, -378.9) — imposing LEGO twin-barrel super-cannon, smaller
   * than the colossal 420m Superlaser Dish but dwarfing standard surface turrets!
   */
  private buildGiantCannon(): void {
    const pos = new THREE.Vector3(379.1, 483.4, -378.9);
    const outward = new THREE.Vector3().subVectors(pos, this.center).normalize();
    this.giantCannonBasePos.copy(pos);
    this.giantCannonOutward.copy(outward);

    const baseGroup = new THREE.Group();
    baseGroup.position.copy(pos);
    // Align local +Z along the outward surface normal (flush against the Death Star hull)
    baseGroup.lookAt(pos.clone().add(outward));
    this.stationGroup.add(baseGroup);

    const matBarrel = createPlasticMaterial(0x8894a8, { roughness: 0.24, metalness: 0.22 });
    const matDarkTrim = createPlasticMaterial(0x232936, { roughness: 0.28, metalness: 0.2 });
    const matPlasmaRing = createTranslucentGlowMaterial(0x38ff68, 1.9);
    const matMuzzleCore = createTranslucentGlowMaterial(0x9effae, 2.5);
    const matBeacon = createTranslucentGlowMaterial(0xff4238, 1.8);
    this.giantCannonPlasmaMat = matPlasmaRing;
    this.giantCannonMuzzleMat = matMuzzleCore;

    // 1. Wide stepped armored circular foundation embedded into the sphere curvature
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(58, 68, 22, 16),
      this.matHullDark,
    );
    skirt.rotation.x = Math.PI * 0.5;
    skirt.position.z = -4;
    baseGroup.add(skirt);

    const ringCollar = new THREE.Mesh(
      new THREE.TorusGeometry(54, 6, 10, 24),
      this.matHullLight,
    );
    ringCollar.position.z = 8;
    baseGroup.add(ringCollar);

    // 2. Massive LEGO stepped armored gun-turret housing (swivels to track the player!)
    const turretPivot = new THREE.Group();
    turretPivot.position.z = 22;
    baseGroup.add(turretPivot);
    this.giantCannonTurretPivot = turretPivot;

    // Lower armored block & sloped upper cap
    addBrick(turretPivot, null, 0, 0, 6, 72, 62, 34, this.matTurretHead);
    addBrick(turretPivot, null, 0, 0, 26, 56, 48, 18, this.matHullMid);
    // Side cheek armor plates & rear cooling fins
    for (const side of [-1, 1]) {
      addBrick(turretPivot, null, side * 42, 0, 12, 14, 52, 28, this.matHullLight);
      addBrick(turretPivot, null, side * 24, -34, 10, 12, 14, 24, matDarkTrim);
      // Glowing red status beacon studs on outer shoulders
      const b = new THREE.Mesh(new THREE.SphereGeometry(4.2, 10, 10), matBeacon);
      b.position.set(side * 42, 28, 20);
      turretPivot.add(b);
    }

    // 3. Elevated Giant Twin Cannon Barrels (aimed along local +Z so lookAt(playerPos) points straight at you!)
    const barrelPivot = new THREE.Group();
    barrelPivot.position.set(0, 6, 26);
    turretPivot.add(barrelPivot);

    for (const side of [-1, 1]) {
      const bx = side * 17;

      // Heavy breech jacket
      addBrick(barrelPivot, null, bx, 0, 16, 18, 18, 34, matDarkTrim);

      // Primary thick stepped barrel
      const lowerBarrel = new THREE.Mesh(
        new THREE.CylinderGeometry(7.8, 9.4, 54, 12),
        matBarrel,
      );
      lowerBarrel.rotation.x = Math.PI * 0.5;
      lowerBarrel.position.set(bx, 0, 56);
      barrelPivot.add(lowerBarrel);

      // Upper tapered barrel
      const upperBarrel = new THREE.Mesh(
        new THREE.CylinderGeometry(5.6, 7.2, 46, 12),
        this.matHullLight,
      );
      upperBarrel.rotation.x = Math.PI * 0.5;
      upperBarrel.position.set(bx, 0, 102);
      barrelPivot.add(upperBarrel);

      // Glowing emerald plasma accelerator rings along the barrel
      for (const rz of [42, 74, 100]) {
        const pRing = new THREE.Mesh(new THREE.TorusGeometry(rz === 100 ? 6.8 : 8.6, 1.4, 8, 18), matPlasmaRing);
        pRing.position.set(bx, 0, rz);
        barrelPivot.add(pRing);
      }

      // Flared muzzle collar + glowing energy emitter core
      const muzzleCollar = new THREE.Mesh(
        new THREE.CylinderGeometry(8.5, 6.2, 12, 12),
        matDarkTrim,
      );
      muzzleCollar.rotation.x = Math.PI * 0.5;
      muzzleCollar.position.set(bx, 0, 126);
      barrelPivot.add(muzzleCollar);

      const muzzleCore = new THREE.Mesh(new THREE.CircleGeometry(5.8, 14), matMuzzleCore);
      muzzleCore.position.set(bx, 0, 132.4);
      barrelPivot.add(muzzleCore);

      const muzzleAnchor = new THREE.Object3D();
      muzzleAnchor.position.set(bx, 0, 136);
      barrelPivot.add(muzzleAnchor);
      if (side === -1) this.giantCannonMuzzleLeft = muzzleAnchor;
      else this.giantCannonMuzzleRight = muzzleAnchor;
    }

    // Center cross-brace linking the twin giant barrels together
    addBrick(barrelPivot, null, 0, 0, 56, 26, 8, 12, this.matHullDark);
    addBrick(barrelPivot, null, 0, 0, 96, 24, 6, 8, this.matHullLight);

    // 4. Giant Cannon Charger / Battery Pack perched right BEHIND the cannon base!
    //    Connected with thick glowing power conduits — destroy it in Stage 2 (after sealing hangars!)
    const batteryAnchorPos = pos.clone();
    // Place it slightly behind & above the turret housing along the hull tangent
    const tangentUp = new THREE.Vector3(0, 1, 0).applyQuaternion(baseGroup.quaternion).normalize();
    const backOffset = tangentUp.clone().multiplyScalar(86);
    const rawBatteryPos = batteryAnchorPos.add(backOffset);
    // Project cleanly back onto the Death Star sphere surface (r = outerRadius - 2)
    const batteryNormal = new THREE.Vector3().subVectors(rawBatteryPos, this.center).normalize();
    const batterySurfacePos = this.center.clone().addScaledVector(batteryNormal, this.outerRadius - 2);

    const batGroup = new THREE.Group();
    batGroup.position.copy(batterySurfacePos);
    batGroup.lookAt(batterySurfacePos.clone().add(batteryNormal));
    this.stationGroup.add(batGroup);

    // Armored LEGO battery cradle + 3 glowing green-yellow plasma capacitor cells!
    addBrick(batGroup, null, 0, 0, 10, 56, 36, 22, this.matHullDark);
    addBrick(batGroup, null, 0, 0, 22, 48, 28, 8, this.matHullLight);

    const matCellGlow = createTranslucentGlowMaterial(0xa6ff2b, 2.4);
    for (const cx of [-15, 0, 15]) {
      const cell = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.2, 26, 12), matCellGlow);
      cell.position.set(cx, 0, 32);
      batGroup.add(cell);

      // Dark metallic battery terminal caps
      const capTop = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 6.8, 4, 12), matDarkTrim);
      capTop.position.set(cx, 13, 32);
      const capBot = capTop.clone();
      capBot.position.y = -13;
      batGroup.add(capTop, capBot);
    }

    // Thick glowing power cable conduits visibly feeding forward from battery into the giant cannon!
    for (const sx of [-16, 16]) {
      addBrick(baseGroup, null, sx, 44, 18, 6, 48, 6, matDarkTrim);
      addBrick(baseGroup, null, sx, 44, 22, 3.2, 44, 2.4, matPlasmaRing);
    }

    // Pulsing beacon ring around the battery cells so it's easy to spot!
    const beaconRing = new THREE.Mesh(
      new THREE.TorusGeometry(28, 1.8, 8, 28),
      createTranslucentGlowMaterial(0xd4ff38, 2.2),
    );
    beaconRing.position.set(0, 0, 34);
    batGroup.add(beaconRing);

    batGroup.updateMatrixWorld(true);
    const batteryWorldPos = new THREE.Vector3(0, 0, 32);
    batGroup.localToWorld(batteryWorldPos);

    this.cannonBattery = {
      id: 'giant-cannon-battery',
      group: batGroup,
      position: batteryWorldPos,
      radius: 26,
      hp: 5, // 5 laser hits OR 1 Proton Torpedo!
      maxHp: 5,
      alive: true,
      beaconRing,
    };
  }

  /**
   * Populates the full 180-degree (~3,540m!) Equatorial Trench Run from front equator (0 deg)
   * all the way to the opposite side (180 deg) with 22 overhanging LEGO bridges & guide lights!
   */
  private buildEquatorialTrenchDetails(): void {
    const batcher = new StudBatcher();
    const entryGlow = createTranslucentGlowMaterial(0x38e8ff, 2.1);
    const guideGlow = createTranslucentGlowMaterial(0x38d9ff, 1.5);
    const bridgeAmber = createTranslucentGlowMaterial(0xff9b24, 1.7);

    // 1. Giant Glowing Trench Entry Gate Beacons at front equator (theta = 0 deg)
    for (const sideY of [-1, 1]) {
      const pylonPos = this.equatorPoint(0, this.outerRadius - 4, sideY * (this.trenchHalfHeight + 8));
      addBrick(this.stationGroup, null, pylonPos.x, pylonPos.y, pylonPos.z, 8, 18, 8, this.matHullLight);
      const beacon = new THREE.Mesh(new THREE.BoxGeometry(9.5, 9.5, 9.5), entryGlow);
      beacon.position.set(pylonPos.x, pylonPos.y + sideY * 12, pylonPos.z);
      this.stationGroup.add(beacon);
    }

    // 2. Full 180-degree Trench Floor Guide Strips & Wall Greeble Ribs (theta = 3 deg -> 177 deg!)
    for (let deg = 3; deg <= 177; deg += 4.5) {
      const rad = THREE.MathUtils.degToRad(deg);

      for (const yStrip of [-20, 20]) {
        const p = this.equatorPoint(rad, this.trenchFloorRadius + 1.2, yStrip);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(22, 1.8, 1.6), guideGlow);
        strip.position.copy(p);
        strip.lookAt(this.center.x, p.y, this.center.z);
        this.stationGroup.add(strip);
      }

      for (const sideY of [-1, 1]) {
        const ribPos = this.equatorPoint(rad, this.trenchFloorRadius + 36, sideY * (this.trenchHalfHeight - 3));
        const rib = new THREE.Mesh(
          new THREE.BoxGeometry(16, 6.5, 40),
          Math.floor(deg) % 9 === 0 ? this.matHullLight : this.matHullDark,
        );
        rib.position.copy(ribPos);
        rib.lookAt(this.center.x, ribPos.y, this.center.z);
        this.stationGroup.add(rib);
      }
    }

    // 3. 22 Iconic Overhanging LEGO Structural Bridges spanning North-to-South every 8 deg (~160m)!
    for (let deg = 8; deg <= 176; deg += 8) {
      const rad = THREE.MathUtils.degToRad(deg);
      const bPos = this.equatorPoint(rad, this.outerRadius - 6, 0);
      const bridgeGroup = new THREE.Group();
      bridgeGroup.position.copy(bPos);
      bridgeGroup.lookAt(this.center.x, 0, this.center.z);
      this.stationGroup.add(bridgeGroup);

      addBrick(bridgeGroup, null, 0, 0, 0, 14, this.trenchHalfHeight * 2 + 6, 9, this.matHullDark);
      addBrick(bridgeGroup, null, 0, 0, 5.2, 3.2, 48, 1.6, bridgeAmber);
    }

    // 4. Dramatic Trench End Bulkhead Wall right behind the Thermal Exhaust Port (theta = 182.5 deg)
    const endRad = THREE.MathUtils.degToRad(182.5);
    const endPos = this.equatorPoint(endRad, this.trenchFloorRadius + 38, 0);
    const endWall = new THREE.Mesh(
      new THREE.BoxGeometry(18, this.trenchHalfHeight * 2 + 6, this.trenchDepth + 8),
      this.matHullDark,
    );
    endWall.position.copy(endPos);
    endWall.lookAt(this.center.x, 0, this.center.z);
    this.stationGroup.add(endWall);

    batcher.bakeInto(this.stationGroup);
  }

  /**
   * Builds LARGE, TALL raised LEGO Turbolaser Towers so they stand proudly off the hull
   * and are super readable and fun to blast!
   * - 18 tall Surface Turret Towers (18m tall!) across the front face & approach
   * - 10 tall Trench Turret Bunkers (13m tall!) cleanly spaced across the 180-deg trench
   */
  private buildSurfaceAndTrenchTurrets(): void {
    const glowMat = createTranslucentGlowMaterial(0xff382e, 2.0);
    const barrelMat = createPlasticMaterial(0xb4c0d4, { roughness: 0.25, metalness: 0.2 });

    const spawnTallTurret = (
      id: string,
      worldPos: THREE.Vector3,
      upNormal: THREE.Vector3,
      towerHeight: number,
      inTrench: boolean,
    ) => {
      const baseGroup = new THREE.Group();
      baseGroup.position.copy(worldPos);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), upNormal);
      baseGroup.quaternion.copy(q);
      this.stationGroup.add(baseGroup);

      // Tall chunky LEGO stepped turret tower pedestal!
      const lowerH = towerHeight * 0.55;
      const upperH = towerHeight * 0.45;
      addBrick(baseGroup, null, 0, lowerH * 0.5, 0, 11.5, lowerH, 11.5, this.matHullDark);
      addBrick(baseGroup, null, 0, lowerH + upperH * 0.5, 0, 8.8, upperH, 8.8, this.matHullLight);

      const headPivot = new THREE.Group();
      headPivot.position.set(0, towerHeight + 2.2, 0);
      baseGroup.add(headPivot);

      // Large swiveling armored gun house (easy to see & hit from afar!)
      addBrick(headPivot, null, 0, 0, 0, 7.6, 5.2, 8.2, this.matTurretHead);
      const sensor = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 1.3, 10), glowMat);
      sensor.position.set(0, 3.2, 0);
      headPivot.add(sensor);

      // Big twin turbolaser barrels pointing along +Z
      for (const s of [-2.0, 2.0]) {
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.62, 9.2, 8), barrelMat);
        barrel.rotation.x = Math.PI * 0.5;
        barrel.position.set(s, 0.2, 5.4);
        headPivot.add(barrel);
      }

      const headWorldPos = worldPos.clone().addScaledVector(upNormal, towerHeight + 2.2);
      this.turrets.push({
        id,
        baseGroup,
        headPivot,
        position: headWorldPos,
        radius: inTrench ? 8.5 : 9.5,
        hp: 2,
        maxHp: 2,
        alive: true,
        fireCooldown: 0.7 + Math.random() * 2.2,
        inTrench,
      });
    };

    // A) 18 Tall Surface Defense Towers (18m tall!) defending the front face & Shield Generators!
    const surfaceCoordsDeg: Array<[number, number]> = [
      [3.6, -5], [3.6, 5], [-3.6, -5], [-3.6, 5],
      [8, -22], [8, -6], [8, 6], [8, 22],
      [-8, -22], [-8, -6], [-8, 6], [-8, 22],
      [18, -8], [18, 8], [-18, -8], [-18, 8],
      [4, 48], [-4, 118],
    ];

    surfaceCoordsDeg.forEach(([latDeg, lonDeg], idx) => {
      const p = this.spherePoint(
        THREE.MathUtils.degToRad(latDeg),
        THREE.MathUtils.degToRad(lonDeg),
        this.outerRadius - 2,
      );
      const normal = new THREE.Vector3().subVectors(p, this.center).normalize();
      spawnTallTurret(`surface-turret-${idx}`, p, normal, 18, false);
    });

    // B) 10 Tall Raised Trench Turret Bunkers (16m tall!) cleanly spaced across the roomy 76m x 76m canyon!
    for (let i = 0; i < 10; i++) {
      const deg = 14 + i * 16.8;
      const rad = THREE.MathUtils.degToRad(deg);
      const sideY = i % 2 === 0 ? -21 : 21;
      const p = this.equatorPoint(rad, this.trenchFloorRadius - 1, sideY);
      const normal = new THREE.Vector3().subVectors(p, this.center).setY(0).normalize();
      spawnTallTurret(`trench-turret-${i}`, p, normal, 16, true);
    }
  }

  private buildThermalExhaustPort(): void {
    const outNormal = new THREE.Vector3().subVectors(this.exhaustPortPos, this.center).setY(0).normalize();
    const g = new THREE.Group();
    g.position.copy(this.exhaustPortPos);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), outNormal);
    g.quaternion.copy(q);
    this.stationGroup.add(g);

    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(8.8, 9.8, 4.4, 8),
      this.matHullLight,
    );
    g.add(collar);

    this.exhaustCoreMat = createTranslucentGlowMaterial(0x38e8ff, 2.4);
    const core = new THREE.Mesh(new THREE.CylinderGeometry(6.0, 6.0, 5.0, 12), this.exhaustCoreMat);
    g.add(core);

    this.exhaustBeaconRing = new THREE.Mesh(
      new THREE.TorusGeometry(11, 0.95, 10, 24),
      createTranslucentGlowMaterial(0xffe038, 2.2),
    );
    this.exhaustBeaconRing.position.set(0, 14, 0);
    this.exhaustBeaconRing.rotation.y = Math.PI * 0.5;
    g.add(this.exhaustBeaconRing);

    const portLight = new THREE.PointLight(0x38e8ff, 4.5, 110);
    portLight.position.set(0, 16, 0);
    g.add(portLight);
  }

  private buildVictorySupernovaFx(): void {
    this.victoryRingMat = new THREE.MeshBasicMaterial({
      color: 0xffb838,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.victoryRingMesh = new THREE.Mesh(new THREE.RingGeometry(0.65, 1.0, 56), this.victoryRingMat);
    this.victoryRingMesh.rotation.x = Math.PI * 0.44;
    this.victoryRingMesh.visible = false;
    this.root.add(this.victoryRingMesh);

    this.victorySphereMat = new THREE.MeshBasicMaterial({
      color: 0xfff0b8,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.victorySphereMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), this.victorySphereMat);
    this.victorySphereMesh.visible = false;
    this.root.add(this.victorySphereMesh);
  }

  private createLegoDeathStarTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#5c6576';
    ctx.fillRect(0, 0, 512, 256);

    for (let y = 0; y < 256; y += 16) {
      for (let x = 0; x < 512; x += 16) {
        const shade = 78 + Math.floor(Math.random() * 44);
        ctx.fillStyle = `rgb(${shade}, ${shade + 7}, ${shade + 16})`;
        ctx.fillRect(x + 1, y + 1, 14, 14);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x + 8, y + 8, 3.5, 0, Math.PI * 2);
        ctx.stroke();

        if (Math.random() < 0.075) {
          ctx.fillStyle = '#ffe9a8';
          ctx.fillRect(x + 5, y + 6, 4, 3);
        }
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(10, 6);
    return tex;
  }

  private createTrenchFloorTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#384050';
    ctx.fillRect(0, 0, 512, 128);

    for (let y = 0; y < 128; y += 16) {
      for (let x = 0; x < 512; x += 16) {
        const s = 48 + Math.floor(Math.random() * 32);
        ctx.fillStyle = `rgb(${s}, ${s + 6}, ${s + 14})`;
        ctx.fillRect(x + 1, y + 1, 14, 14);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(48, 1);
    return tex;
  }
}
