import * as THREE from 'three';
import {
  StudBatcher,
  addBrick,
  createPlasticMaterial,
  createTranslucentGlowMaterial,
} from '../brick/brickBuilder.js';
import { HangarBay } from '../levels/deathStarLevel.js';
import { DifficultyConfig } from '../levels/levelTypes.js';

export type AiShipKind = 'tie' | 'xwing' | 'awing';
export type AiTeam = 'imperial' | 'rebel';

export interface AiFighter {
  id: string;
  kind: AiShipKind;
  team: AiTeam;
  /** Dedicated player-hunters aggressively intercept & chase the player! */
  hunterRole: boolean;
  /** Trench interceptors dive inside the equatorial canyon to chase the player in Stage 2! */
  trenchHunter: boolean;
  mesh: THREE.Group;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  speed: number;
  baseSpeed: number;
  turnRate: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  fireCooldown: number;
  evadeTimer: number;
  launchTimer: number;
  launchDir: THREE.Vector3;
  flybyCooldown: number;
  waypoint: THREE.Vector3;
  state: 'launching' | 'patrol' | 'pursue' | 'evade';
}

interface AiLaserBolt {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  team: AiTeam;
  damage: number;
  velocity: THREE.Vector3;
  life: number;
}

export interface AiSquadronCallbacks {
  onPlayerHitByEnemyLaser: (damage: number) => void;
  onAiShipDestroyed: (fighter: AiFighter) => void;
  onTieFlyby: () => void;
}

/**
 * Real-time AI Dogfighting Squadrons (50-Ship Epic Star Wars Fleet Battle!):
 * - 30 Imperial LEGO Brick TIE Fighters (10 dedicated player-hunters, 6 trench chasers, 20 fleet!)
 * - 20 Friendly Rebel LEGO Brick Wingmen (12 X-Wings + 8 A-Wings across Red, Blue, Orange & Green squadrons!)
 * - 180 pooled AI red/green laser bolts with shared materials for silky Quest 2 framerate
 */
export class AiSquadronManager {
  public readonly root = new THREE.Group();
  public readonly fighters: AiFighter[] = [];

  private bolts: AiLaserBolt[] = [];
  private readonly maxBolts = 180;
  private battleCenter = new THREE.Vector3(0, 0, -640);
  private deathStarRadius = 460;
  private battleRadius = 920;
  private spawningEnabled = true;

  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpTargetQuat = new THREE.Quaternion();
  private readonly tmpLookMat = new THREE.Matrix4();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  constructor() {
    const boltGeo = new THREE.CylinderGeometry(0.14, 0.14, 6.0, 6);
    boltGeo.rotateX(Math.PI * 0.5);

    for (let i = 0; i < this.maxBolts; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x42ff55 });
      const mesh = new THREE.Mesh(boltGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.bolts.push({
        mesh,
        mat,
        active: false,
        team: 'imperial',
        damage: 10,
        velocity: new THREE.Vector3(),
        life: 0,
      });
    }
  }

  public clear(): void {
    for (const f of this.fighters) {
      this.root.remove(f.mesh);
    }
    this.fighters.length = 0;
    for (const b of this.bolts) {
      b.active = false;
      b.mesh.visible = false;
    }
  }

  public setSpawningEnabled(enabled: boolean): void {
    this.spawningEnabled = enabled;
  }

  /**
   * Immediately blows up every remaining Imperial enemy fighter & clears hostile laser bolts
   * (triggered when the Death Star explodes!). Returns their positions for explosion FX.
   */
  public destroyAllEnemies(): THREE.Vector3[] {
    this.spawningEnabled = false;
    const destroyedPositions: THREE.Vector3[] = [];
    for (const f of this.fighters) {
      if (f.team === 'imperial' && f.alive) {
        f.alive = false;
        f.mesh.visible = false;
        destroyedPositions.push(f.position.clone());
      }
    }
    for (const b of this.bolts) {
      if (b.team === 'imperial' && b.active) {
        b.active = false;
        b.mesh.visible = false;
      }
    }
    return destroyedPositions;
  }

  public onHangarLaunch: ((bay: HangarBay) => void) | null = null;
  private hangarBays: HangarBay[] = [];
  private nextHangarIdx = 0;

  /** Spawns a full Star Wars fleet dogfight with TIEs launching straight out of the Death Star Hangar Bays! */
  public spawnDeathStarBattle(
    deathStarCenter: THREE.Vector3,
    outerRadius = 460,
    hangarBays: HangarBay[] = [],
  ): void {
    this.clear();
    this.battleCenter.copy(deathStarCenter);
    this.deathStarRadius = outerRadius;
    this.battleRadius = outerRadius + 540;
    this.hangarBays = hangarBays;
    this.nextHangarIdx = 0;
    this.spawningEnabled = true;

    const surfaceBays = hangarBays.filter((b) => !b.inTrench);

    // 30 Enemy Imperial AI TIE Fighters:
    // - First 14 start mid-scramble in front of the Death Star for instant action
    // - Next 16 launch in staggered waves STRAIGHT OUT OF THE DEATH STAR HANGAR BAYS!
    for (let i = 0; i < 30; i++) {
      const mesh = this.buildLegoTieModel();
      const hunterRole = i < 10;
      const trenchHunter = i < 6;
      const launchFromHangarLater = i >= 14 && surfaceBays.length > 0;
      let pos: THREE.Vector3;

      if (i < 14) {
        pos = new THREE.Vector3(
          (Math.random() - 0.5) * 320,
          (Math.random() - 0.5) * 150 + 25,
          -140 + Math.random() * 430,
        );
      } else {
        // Staggered hangar launch wave: hidden inside bay until their launch timer fires!
        const bay = surfaceBays[i % Math.max(1, surfaceBays.length)];
        pos = bay ? bay.spawnPos.clone() : this.pickBattlePoint();
      }
      mesh.position.copy(pos);
      mesh.visible = !launchFromHangarLater;
      this.root.add(mesh);

      this.fighters.push({
        id: `tie-${i}`,
        kind: 'tie',
        team: 'imperial',
        hunterRole,
        trenchHunter,
        mesh,
        position: pos,
        quaternion: new THREE.Quaternion(),
        speed: hunterRole ? 54 + Math.random() * 8 : 48 + Math.random() * 12,
        baseSpeed: hunterRole ? 56 : 50,
        turnRate: hunterRole ? 2.8 : 2.3,
        radius: 5.8,
        hp: 2,
        maxHp: 2,
        alive: !launchFromHangarLater,
        // Stagger hangar launches every ~0.55s so you watch a stream of TIEs pour out of the bay!
        respawnTimer: launchFromHangarLater ? 0.5 + (i - 14) * 0.55 : 0,
        fireCooldown: 0.4 + Math.random() * 1.4,
        evadeTimer: 0,
        launchTimer: 0,
        launchDir: new THREE.Vector3(0, 0, 1),
        flybyCooldown: 0,
        waypoint: this.pickBattlePoint(),
        state: 'pursue',
      });
    }

    // 12 Friendly Rebel AI X-Wings (Poe Orange, Red Squadron, Blue Squadron & Gold Leader!)
    const xwingColors = [0xef6c1b, 0xd6332c, 0x2567d8, 0xf2b929];
    for (let i = 0; i < 12; i++) {
      const mesh = this.buildLegoXWingModel(xwingColors[i % xwingColors.length]);
      const pos = new THREE.Vector3(
        (i % 2 === 0 ? -1 : 1) * (22 + (i % 6) * 28),
        (Math.random() - 0.5) * 90 + 28,
        330 - i * 38,
      );
      mesh.position.copy(pos);
      this.root.add(mesh);

      this.fighters.push({
        id: `xwing-ally-${i}`,
        kind: 'xwing',
        team: 'rebel',
        hunterRole: false,
        trenchHunter: false,
        mesh,
        position: pos,
        quaternion: new THREE.Quaternion(),
        speed: 52 + (i % 3) * 3,
        baseSpeed: 52 + (i % 3) * 3,
        turnRate: 2.15,
        radius: 5.5,
        hp: 6,
        maxHp: 6,
        alive: true,
        respawnTimer: 0,
        fireCooldown: 0.5 + Math.random() * 1.0,
        evadeTimer: 0,
        launchTimer: 0,
        launchDir: new THREE.Vector3(0, 0, -1),
        flybyCooldown: 0,
        waypoint: this.pickBattlePoint(),
        state: 'pursue',
      });
    }

    // 8 Friendly Rebel AI A-Wing Interceptors (Phoenix Red, Resistance Blue & Green Squadron!)
    const awingColors = [0xd42c34, 0x2368d9, 0x239e52];
    for (let i = 0; i < 8; i++) {
      const mesh = this.buildLegoAWingModel(awingColors[i % awingColors.length]);
      const pos = new THREE.Vector3(
        (Math.random() - 0.5) * 220,
        (Math.random() - 0.5) * 100 + 45,
        280 - i * 48,
      );
      mesh.position.copy(pos);
      this.root.add(mesh);

      this.fighters.push({
        id: `awing-ally-${i}`,
        kind: 'awing',
        team: 'rebel',
        hunterRole: false,
        trenchHunter: false,
        mesh,
        position: pos,
        quaternion: new THREE.Quaternion(),
        speed: 60 + (i % 3) * 4,
        baseSpeed: 60 + (i % 3) * 4,
        turnRate: 2.6,
        radius: 4.8,
        hp: 5,
        maxHp: 5,
        alive: true,
        respawnTimer: 0,
        fireCooldown: 0.4 + Math.random() * 0.9,
        evadeTimer: 0,
        launchTimer: 0,
        launchDir: new THREE.Vector3(0, 0, -1),
        flybyCooldown: 0,
        waypoint: this.pickBattlePoint(),
        state: 'pursue',
      });
    }
  }

  public fireHostileBolt(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    color: number,
    damage: number,
    speed = 205,
  ): void {
    const bolt = this.bolts.find((b) => !b.active);
    if (!bolt) return;

    bolt.active = true;
    bolt.team = 'imperial';
    bolt.damage = damage;
    bolt.life = 2.6;
    bolt.mat.color.setHex(color);
    bolt.velocity.copy(direction).normalize().multiplyScalar(speed);
    bolt.mesh.position.copy(origin);
    bolt.mesh.lookAt(origin.clone().add(direction));
    bolt.mesh.visible = true;
  }

  private fireFriendlyBolt(origin: THREE.Vector3, direction: THREE.Vector3): void {
    const bolt = this.bolts.find((b) => !b.active);
    if (!bolt) return;

    bolt.active = true;
    bolt.team = 'rebel';
    bolt.damage = 1;
    bolt.life = 2.0;
    bolt.mat.color.setHex(0xff3b2f);
    bolt.velocity.copy(direction).normalize().multiplyScalar(235);
    bolt.mesh.position.copy(origin);
    bolt.mesh.lookAt(origin.clone().add(direction));
    bolt.mesh.visible = true;
  }

  public damageFighter(fighter: AiFighter, dmg: number): boolean {
    if (!fighter.alive) return false;
    fighter.hp -= dmg;
    if (fighter.hp <= 0) {
      fighter.alive = false;
      fighter.mesh.visible = false;
      fighter.respawnTimer = fighter.team === 'imperial' ? 8 + Math.random() * 4 : 12;
      return true;
    }
    // Hurt TIE fighters break off briefly, then loop right back to counter-attack!
    fighter.state = 'evade';
    fighter.evadeTimer = 1.8;
    fighter.waypoint.copy(this.pickPointNearPlayer(fighter.position, 150));
    return false;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    playerActive: boolean,
    difficulty: DifficultyConfig,
    callbacks: AiSquadronCallbacks,
    trenchOpen = false,
    playerInTrench = false,
  ): void {
    // 1. Update all AI fighters
    for (const f of this.fighters) {
      if (!f.alive) {
        if (this.spawningEnabled) {
          f.respawnTimer -= dt;
          if (f.respawnTimer <= 0) {
            this.respawnFighter(f, playerPos, trenchOpen && playerInTrench);
          }
        }
        continue;
      }

      f.fireCooldown = Math.max(0, f.fireCooldown - dt);
      f.flybyCooldown = Math.max(0, f.flybyCooldown - dt);

      // Dramatic Hangar Bay Launch! TIE rockets straight out of the glowing bay door for 1.3s before banking!
      if (f.state === 'launching') {
        f.launchTimer -= dt;
        f.position.addScaledVector(f.launchDir, 76 * dt);
        f.mesh.position.copy(f.position);
        f.mesh.quaternion.copy(f.quaternion);
        if (f.launchTimer <= 0) {
          f.state = 'pursue';
        }
        continue;
      }

      let aimTargetPos: THREE.Vector3 | null = null;
      let targetIsPlayer = false;

      if (f.state === 'evade') {
        f.evadeTimer -= dt;
        if (f.evadeTimer <= 0 || f.position.distanceTo(f.waypoint) < 35) {
          f.state = 'pursue';
        }
      }

      if (f.state !== 'evade') {
        if (f.team === 'imperial') {
          const distToPlayer = f.position.distanceTo(playerPos);
          const nearestRebel = this.findNearestEnemy(f);

          // Hunter-killer TIEs ALWAYS relentlessly hunt & chase the player!
          if (playerActive && (f.hunterRole || distToPlayer < 340)) {
            if (f.hunterRole || !nearestRebel || distToPlayer < f.position.distanceTo(nearestRebel.position) * 1.6) {
              aimTargetPos = playerPos;
              targetIsPlayer = true;
            } else {
              aimTargetPos = nearestRebel.position;
            }
          } else if (nearestRebel) {
            aimTargetPos = nearestRebel.position;
          }
        } else {
          // Friendly Rebel X-Wings & A-Wings hunt Imperial TIEs near the action!
          const nearestTie = this.findNearestEnemy(f);
          if (nearestTie) {
            aimTargetPos = nearestTie.position;
          }
        }
      }

      const steerGoal = aimTargetPos ?? f.waypoint;
      const distToGoal = f.position.distanceTo(steerGoal);

      // Dynamic speed matching: hunter TIEs accelerate to catch up when far, slow slightly to stay on your tail!
      const desiredSpeed =
        targetIsPlayer && distToGoal > 180
          ? f.baseSpeed * 1.45
          : targetIsPlayer && distToGoal < 70
            ? f.baseSpeed * 0.92
            : f.baseSpeed;
      f.speed = THREE.MathUtils.lerp(f.speed, desiredSpeed, Math.min(1, dt * 2.5));

      // Break off right after a close gun run to loop back around dramatically!
      if (aimTargetPos && distToGoal < 30) {
        f.state = 'evade';
        f.evadeTimer = 1.9 + Math.random() * 1.1;
        f.waypoint.copy(this.pickPointNearPlayer(playerPos, 175));
      }

      // Compute desired forward vector TOWARD steerGoal!
      this.tmpDir.subVectors(steerGoal, f.position);
      if (this.tmpDir.lengthSq() < 1) {
        this.tmpDir.set(0, 0, -1);
      } else {
        this.tmpDir.normalize();
      }

      // Spherical Death Star hull avoidance:
      // Trench-hunter TIEs can dive INSIDE the open equatorial trench to chase you during Stage 2!
      const fromCenter = new THREE.Vector3().subVectors(f.position, this.battleCenter);
      const distFromDS = fromCenter.length();
      const allowInTrench = trenchOpen && f.trenchHunter && Math.abs(fromCenter.y) < 30;
      const minClearR = allowInTrench ? this.deathStarRadius - 56 : this.deathStarRadius + 24;
      if (distFromDS < minClearR) {
        const pushOut = fromCenter.normalize();
        this.tmpDir.lerp(pushOut, 0.82).normalize();
      } else if (distFromDS > this.battleRadius + 260) {
        this.tmpDir.subVectors(this.battleCenter, f.position).normalize();
      }

      // If player is inside the trench during Stage 2, gently align trench hunters into the canyon!
      if (playerInTrench && trenchOpen && f.trenchHunter && f.state === 'pursue') {
        const dy = playerPos.y - f.position.y;
        this.tmpDir.y = THREE.MathUtils.clamp(this.tmpDir.y + dy * 0.015, -0.45, 0.45);
        this.tmpDir.normalize();
      }

      // CORRECT Three.js lookAt orientation:
      // Matrix4.lookAt(eye, target, up) points local -Z FROM eye TOWARD target!
      // Since our LEGO ships face -Z, we pass f.position + tmpDir!
      const lookTarget = f.position.clone().add(this.tmpDir);
      this.tmpLookMat.lookAt(f.position, lookTarget, this.upVec);
      this.tmpTargetQuat.setFromRotationMatrix(this.tmpLookMat);
      f.quaternion.slerp(this.tmpTargetQuat, Math.min(1, dt * f.turnRate));

      // Move forward along local -Z
      this.tmpForward.set(0, 0, -1).applyQuaternion(f.quaternion);
      f.position.addScaledVector(this.tmpForward, f.speed * dt);
      f.mesh.position.copy(f.position);
      f.mesh.quaternion.copy(f.quaternion);

      // Howling TIE flyby audio when an Imperial TIE zips close past the player's canopy!
      if (f.team === 'imperial' && f.flybyCooldown <= 0 && playerActive) {
        if (f.position.distanceTo(playerPos) < 44) {
          f.flybyCooldown = 5.5;
          callbacks.onTieFlyby();
        }
      }

      // Fire crisp twin bursts when lined up on target!
      if (aimTargetPos && f.fireCooldown <= 0 && distToGoal > 30 && distToGoal < 280) {
        const toTgt = this.tmpDir.subVectors(aimTargetPos, f.position).normalize();
        const dot = this.tmpForward.dot(toTgt);
        if (dot > 0.86) {
          this.tmpRight.set(1, 0, 0).applyQuaternion(f.quaternion);
          if (f.team === 'imperial') {
            f.fireCooldown = (0.95 + Math.random() * 0.75) / difficulty.enemyFireRateMul;
            const spread = targetIsPlayer ? difficulty.enemyAccuracySpread : 0.05;
            toTgt.x += (Math.random() - 0.5) * spread;
            toTgt.y += (Math.random() - 0.5) * spread;
            toTgt.z += (Math.random() - 0.5) * spread;
            toTgt.normalize();
            // Fire iconic linked twin green TIE laser cannons!
            const leftOrigin = f.position.clone().addScaledVector(this.tmpRight, -0.9);
            const rightOrigin = f.position.clone().addScaledVector(this.tmpRight, 0.9);
            this.fireHostileBolt(leftOrigin, toTgt, 0x42ff55, difficulty.enemyDamage * 0.6, 215);
            this.fireHostileBolt(rightOrigin, toTgt, 0x42ff55, difficulty.enemyDamage * 0.6, 215);
          } else {
            f.fireCooldown = 0.65 + Math.random() * 0.6;
            toTgt.x += (Math.random() - 0.5) * 0.06;
            toTgt.y += (Math.random() - 0.5) * 0.06;
            toTgt.z += (Math.random() - 0.5) * 0.06;
            toTgt.normalize();
            this.fireFriendlyBolt(f.position, toTgt);
          }
        }
      }
    }

    // 2. Update pooled AI laser bolts & check impacts
    for (const bolt of this.bolts) {
      if (!bolt.active) continue;
      bolt.life -= dt;
      if (bolt.life <= 0) {
        bolt.active = false;
        bolt.mesh.visible = false;
        continue;
      }

      bolt.mesh.position.addScaledVector(bolt.velocity, dt);
      const pos = bolt.mesh.position;

      // Enemy green bolt hitting the player!
      if (bolt.team === 'imperial' && playerActive) {
        if (pos.distanceToSquared(playerPos) <= 5.0 * 5.0) {
          bolt.active = false;
          bolt.mesh.visible = false;
          callbacks.onPlayerHitByEnemyLaser(bolt.damage);
          continue;
        }
      }

      // AI-vs-AI dogfight hits
      for (const f of this.fighters) {
        if (!f.alive || f.team === bolt.team) continue;
        const r = f.radius + 1.4;
        if (pos.distanceToSquared(f.position) <= r * r) {
          bolt.active = false;
          bolt.mesh.visible = false;
          if (this.damageFighter(f, 1)) {
            callbacks.onAiShipDestroyed(f);
          }
          break;
        }
      }
    }
  }

  private findNearestEnemy(self: AiFighter): AiFighter | null {
    let best: AiFighter | null = null;
    let bestD2 = Infinity;
    for (const other of this.fighters) {
      if (!other.alive || other.team === self.team) continue;
      const d2 = self.position.distanceToSquared(other.position);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = other;
      }
    }
    return best;
  }

  private pickPointNearPlayer(refPos: THREE.Vector3, radius: number): THREE.Vector3 {
    const pt = new THREE.Vector3(
      refPos.x + (Math.random() - 0.5) * radius * 2,
      refPos.y + (Math.random() - 0.5) * radius * 1.2,
      refPos.z + (Math.random() - 0.5) * radius * 2,
    );
    // Keep outside the Death Star sphere
    const rel = new THREE.Vector3().subVectors(pt, this.battleCenter);
    if (rel.length() < this.deathStarRadius + 45) {
      rel.normalize().multiplyScalar(this.deathStarRadius + 65);
      pt.copy(this.battleCenter).add(rel);
    }
    return pt;
  }

  private pickBattlePoint(): THREE.Vector3 {
    const lon = THREE.MathUtils.degToRad(-24 + Math.random() * 105);
    const lat = THREE.MathUtils.degToRad((Math.random() - 0.5) * 28);
    const r = this.deathStarRadius + 55 + Math.random() * 260;
    const cosLat = Math.cos(lat);
    return new THREE.Vector3(
      this.battleCenter.x + Math.sin(lon) * cosLat * r,
      this.battleCenter.y + Math.sin(lat) * r,
      this.battleCenter.z + Math.cos(lon) * cosLat * r,
    );
  }

  private respawnFighter(f: AiFighter, playerPos: THREE.Vector3, dropInTrench = false): void {
    // Imperial TIE Fighters ONLY launch from OPEN (unsealed!) Death Star Hangar Bays!
    if (f.team === 'imperial' && this.hangarBays.length > 0) {
      const trenchBay = this.hangarBays.find((b) => b.inTrench && !b.sealed);
      const openSurfaceBays = this.hangarBays.filter((b) => !b.inTrench && !b.sealed);

      let bay: HangarBay | null = null;
      if (dropInTrench && f.trenchHunter && trenchBay) {
        bay = trenchBay;
      } else if (openSurfaceBays.length > 0) {
        bay = openSurfaceBays[this.nextHangarIdx % openSurfaceBays.length];
        this.nextHangarIdx++;
      }

      // If all eligible hangars are SEALED SHUT, no more TIE fighters can come out!
      if (!bay) {
        f.respawnTimer = 4.0;
        return;
      }

      // Wide lateral spread across the massive 100m+ hangar bay mouth!
      const spreadX = bay.inTrench ? 22 : 36;
      const spreadY = bay.inTrench ? 14 : 18;
      const sideJitter = new THREE.Vector3(
        (Math.random() - 0.5) * spreadX,
        (Math.random() - 0.5) * spreadY,
        (Math.random() - 0.5) * 10,
      );
      f.position.copy(bay.spawnPos).add(sideJitter);
      f.launchDir.copy(bay.launchDir);

      // Orient TIE nose (-Z) straight outward along bay.launchDir!
      const lookPt = f.position.clone().add(f.launchDir);
      this.tmpLookMat.lookAt(f.position, lookPt, this.upVec);
      f.quaternion.setFromRotationMatrix(this.tmpLookMat);

      f.hp = f.maxHp;
      f.alive = true;
      f.state = 'launching';
      f.launchTimer = bay.inTrench ? 0.65 : 1.35;
      f.mesh.position.copy(f.position);
      f.mesh.quaternion.copy(f.quaternion);
      f.mesh.visible = true;
      this.onHangarLaunch?.(bay);
      return;
    }

    // Friendly Rebel reinforcements jump in from outer battle space
    const offset = new THREE.Vector3(
      (Math.random() - 0.5) * 320,
      (Math.random() - 0.5) * 140 + 40,
      (Math.random() - 0.5) * 320,
    );
    if (offset.length() < 150) offset.normalize().multiplyScalar(180);
    f.position.copy(playerPos).add(offset);

    const rel = new THREE.Vector3().subVectors(f.position, this.battleCenter);
    if (rel.length() < this.deathStarRadius + 40) {
      rel.normalize().multiplyScalar(this.deathStarRadius + 55);
      f.position.copy(this.battleCenter).add(rel);
    }

    f.hp = f.maxHp;
    f.alive = true;
    f.state = 'pursue';
    f.mesh.position.copy(f.position);
    f.mesh.visible = true;
  }

  // --- Chunky Glossy LEGO Exterior Ship Models (Facing -Z!) ---

  private buildLegoTieModel(): THREE.Group {
    const g = new THREE.Group();
    const batcher = new StudBatcher();
    const matGrey = createPlasticMaterial(0x8896aa, { roughness: 0.24, metalness: 0.12 });
    const matBlack = createPlasticMaterial(0x181c26, { roughness: 0.2, metalness: 0.14 });
    const matTrim = createPlasticMaterial(0xa8b6ca, { roughness: 0.25, metalness: 0.15 });
    const matViewport = createTranslucentGlowMaterial(0x38ff68, 1.8);
    const matIonRear = createTranslucentGlowMaterial(0xff4238, 2.0);

    addBrick(g, batcher, 0, 0, 0, 2.4, 2.4, 2.4, matGrey, {
      studs: true,
      studPitch: 0.85,
      studScale: 7.5,
    });
    const eye = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.24, 10), matViewport);
    eye.rotation.x = Math.PI * 0.5;
    eye.position.z = -1.25;
    g.add(eye);

    // Bright rear twin ion engine dots so fleeing/banking TIEs pop clearly against dark space!
    for (const sx of [-0.45, 0.45]) {
      const rearGlow = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), matIonRear);
      rearGlow.position.set(sx, 0, 1.32);
      g.add(rearGlow);
    }

    addBrick(g, null, -2.2, 0, 0, 2.2, 0.7, 0.7, matGrey);
    addBrick(g, null, 2.2, 0, 0, 2.2, 0.7, 0.7, matGrey);

    for (const s of [-1, 1]) {
      const wx = s * 3.4;
      addBrick(g, null, wx, 0, 0, 0.36, 5.8, 4.9, matBlack);
      addBrick(g, null, wx + s * 0.15, 0, 0, 0.18, 6.0, 0.48, matTrim);
      addBrick(g, null, wx + s * 0.15, 0, 0, 0.18, 0.48, 5.1, matTrim);
    }

    batcher.bakeInto(g);
    g.scale.setScalar(1.25); // Crisp visibility in VR dogfights!
    return g;
  }

  private buildLegoXWingModel(accentColor: number): THREE.Group {
    const g = new THREE.Group();
    const batcher = new StudBatcher();
    const matWhite = createPlasticMaterial(0xe6eaf0, { roughness: 0.22, metalness: 0.06 });
    const matAccent = createPlasticMaterial(accentColor, { roughness: 0.22, metalness: 0.08 });
    const matCanopy = createPlasticMaterial(0x1f2533, { roughness: 0.15, metalness: 0.35 });
    const matEngine = createTranslucentGlowMaterial(0xff5e99, 2.0);

    addBrick(g, batcher, 0, 0, 0.4, 1.35, 1.1, 3.2, matWhite, {
      studs: true,
      studPitch: 0.65,
      studScale: 5.5,
    });
    addBrick(g, batcher, 0, -0.05, -2.8, 0.85, 0.78, 3.6, matWhite, {
      studs: true,
      studPitch: 0.65,
      studScale: 5.5,
    });
    addBrick(g, null, 0, 0.55, -0.4, 0.88, 0.55, 1.9, matCanopy);
    addBrick(g, null, 0, 0.38, -2.2, 0.9, 0.14, 0.9, matAccent);

    const angles = [
      { s: -1, rot: -0.26 },
      { s: -1, rot: 0.26 },
      { s: 1, rot: 0.26 },
      { s: 1, rot: -0.26 },
    ];
    for (const cfg of angles) {
      const wing = new THREE.Group();
      wing.position.set(cfg.s * 0.65, 0, 0.85);
      wing.rotation.z = cfg.rot;
      g.add(wing);

      addBrick(wing, null, cfg.s * 1.9, 0, 0, 3.6, 0.24, 1.45, matWhite);
      addBrick(wing, null, cfg.s * 1.1, 0.14, 0, 0.9, 0.12, 1.48, matAccent);
      const thr = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.9, 8), matEngine);
      thr.rotation.x = Math.PI * 0.5;
      thr.position.set(cfg.s * 0.45, 0, 0.95);
      wing.add(thr);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.5, 6), matWhite);
      bar.rotation.x = Math.PI * 0.5;
      bar.position.set(cfg.s * 3.7, 0, -0.9);
      wing.add(bar);
    }

    batcher.bakeInto(g);
    g.scale.setScalar(1.2);
    return g;
  }

  private buildLegoAWingModel(primaryColor: number): THREE.Group {
    const g = new THREE.Group();
    const batcher = new StudBatcher();
    const matPrimary = createPlasticMaterial(primaryColor, { roughness: 0.22, metalness: 0.08 });
    const matWhite = createPlasticMaterial(0xecf0f8, { roughness: 0.22, metalness: 0.06 });
    const matCanopy = createPlasticMaterial(0x1f2533, { roughness: 0.15, metalness: 0.35 });
    const matEngine = createTranslucentGlowMaterial(0x38e8ff, 2.1);

    addBrick(g, batcher, 0, 0, 0, 2.8, 0.85, 3.0, matPrimary, {
      studs: true,
      studPitch: 0.7,
      studScale: 5.5,
    });
    addBrick(g, null, 0, 0.04, -2.0, 1.6, 0.65, 1.8, matWhite);
    addBrick(g, null, 0, 0.52, -0.35, 1.0, 0.52, 1.7, matCanopy);

    for (const s of [-1, 1]) {
      addBrick(g, null, s * 1.3, 0.5, 1.0, 0.18, 1.2, 1.3, matPrimary);
      const thr = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.8, 8), matEngine);
      thr.rotation.x = Math.PI * 0.5;
      thr.position.set(s * 0.75, 0, 1.75);
      g.add(thr);
    }

    batcher.bakeInto(g);
    g.scale.setScalar(1.2);
    return g;
  }
}
