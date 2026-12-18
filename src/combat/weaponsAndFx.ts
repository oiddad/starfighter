import * as THREE from 'three';
import { AiFighter, AiSquadronManager } from '../ai/aiSquadron.js';
import { FLIGHT_CONFIG } from '../config/themes.js';
import { DeathStarLevel, DefenseTurret, HangarController, ShieldGenerator } from '../levels/deathStarLevel.js';
import { BrickAsteroid, SpaceWorld, TargetDrone } from '../world/spaceWorld.js';

interface LaserBolt {
  mesh: THREE.Mesh;
  active: boolean;
  velocity: THREE.Vector3;
  life: number;
}

export interface HomingTargetRef {
  kind: 'drone' | 'asteroid' | 'tie' | 'turret' | 'hangar-ctrl' | 'cannon-battery' | 'shield-gen' | 'exhaust-port';
  position: THREE.Vector3;
  isAlive: () => boolean;
}

interface ProtonTorpedo {
  mesh: THREE.Group;
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  speed: number;
  life: number;
  trailTimer: number;
  target: HomingTargetRef | null;
}

interface Shockwave {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  life: number;
  maxLife: number;
  maxRadius: number;
}

interface BrickParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scale: number;
  life: number;
  maxLife: number;
  colorIndex: number;
  isStud: boolean;
}

export interface CombatContext {
  asteroidWorld: SpaceWorld | null;
  deathStar: DeathStarLevel | null;
  aiSquadron: AiSquadronManager | null;
}

export interface CombatCallbacks {
  onDroneDestroyed: (pos: THREE.Vector3) => void;
  onAsteroidDestroyed: (pos: THREE.Vector3) => void;
  onAsteroidHit: (pos: THREE.Vector3) => void;
  onEnemyTieDestroyed: (fighter: AiFighter) => void;
  onTurretDestroyed: (turret: DefenseTurret) => void;
  onHangarControllerDestroyed: (ctrl: HangarController, allSealed: boolean) => void;
  onCannonBatteryLocked: () => void;
  onCannonBatteryDestroyed: (pos: THREE.Vector3) => void;
  onShieldGeneratorLocked: () => void;
  onShieldGeneratorDestroyed: (gen: ShieldGenerator, allDown: boolean) => void;
  onExhaustPortDeflected: () => void;
  onExhaustPortHit: (pos: THREE.Vector3) => void;
  onTorpedoDetonated: (pos: THREE.Vector3, kills: number) => void;
}

/**
 * Object-pooled player wingtip laser bolts, homing Proton Torpedoes,
 * plasma shockwaves, and LEGO Brick-Stud Explosion FX!
 */
export class WeaponsAndFx {
  public readonly root = new THREE.Group();

  private bolts: LaserBolt[] = [];
  private boltMat: THREE.MeshBasicMaterial;
  private readonly maxBolts = 48;

  private torpedoes: ProtonTorpedo[] = [];
  private shockwaves: Shockwave[] = [];

  private readonly maxParticles = 520;
  private particles: BrickParticle[] = [];
  private brickInstMesh: THREE.InstancedMesh;
  private studInstMesh: THREE.InstancedMesh;

  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  private readonly explosionPalette = [
    new THREE.Color(0xff9c24), // 0: Glowing orange brick
    new THREE.Color(0xffe135), // 1: Gold stud
    new THREE.Color(0xff4224), // 2: Bright red translucent brick
    new THREE.Color(0x38e8ff), // 3: Cyan-blue plasma/bonus stud
    new THREE.Color(0x8894a6), // 4: Grey rock/hull brick
    new THREE.Color(0xf4f7ff), // 5: White brick
  ];

  constructor(initialLaserColor: number) {
    const boltGeo = new THREE.CylinderGeometry(0.085, 0.085, 4.8, 8);
    boltGeo.rotateX(Math.PI * 0.5);
    this.boltMat = new THREE.MeshBasicMaterial({ color: initialLaserColor });

    for (let i = 0; i < this.maxBolts; i++) {
      const mesh = new THREE.Mesh(boltGeo, this.boltMat);
      mesh.visible = false;
      this.root.add(mesh);
      this.bolts.push({
        mesh,
        active: false,
        velocity: new THREE.Vector3(),
        life: 0,
      });
    }

    for (let i = 0; i < 3; i++) {
      const group = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.55, 14, 14),
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
      );
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(0.95, 14, 14),
        new THREE.MeshBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0.72 }),
      );
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.15, 0.14, 8, 18),
        new THREE.MeshBasicMaterial({ color: 0xff55cc, transparent: true, opacity: 0.85 }),
      );
      group.add(core, halo, ring);
      group.visible = false;
      this.root.add(group);

      this.torpedoes.push({
        mesh: group,
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        speed: FLIGHT_CONFIG.torpedoSpeed,
        life: 0,
        trailTimer: 0,
        target: null,
      });
    }

    const shockGeo = new THREE.SphereGeometry(1, 20, 16);
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
        transparent: true,
        opacity: 0.7,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(shockGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.shockwaves.push({
        mesh,
        mat,
        active: false,
        life: 0,
        maxLife: 0.65,
        maxRadius: FLIGHT_CONFIG.torpedoBlastRadius,
      });
    }

    const brickGeo = new THREE.BoxGeometry(0.95, 0.6, 0.95);
    const studGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.28, 10);

    const particleMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.2,
      metalness: 0.08,
      emissive: 0x331a00,
      emissiveIntensity: 0.45,
    });
    const studMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

    this.brickInstMesh = new THREE.InstancedMesh(brickGeo, particleMat, this.maxParticles);
    this.brickInstMesh.frustumCulled = false;
    this.studInstMesh = new THREE.InstancedMesh(studGeo, studMat, this.maxParticles);
    this.studInstMesh.frustumCulled = false;

    for (let i = 0; i < this.maxParticles; i++) {
      this.brickInstMesh.setMatrixAt(i, this.zeroMatrix);
      this.brickInstMesh.setColorAt(i, this.explosionPalette[0]);
      this.studInstMesh.setMatrixAt(i, this.zeroMatrix);
      this.studInstMesh.setColorAt(i, this.explosionPalette[1]);
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scale: 1,
        life: 0,
        maxLife: 1,
        colorIndex: 0,
        isStud: i % 2 === 0,
      });
    }
    this.brickInstMesh.instanceMatrix.needsUpdate = true;
    this.studInstMesh.instanceMatrix.needsUpdate = true;

    this.root.add(this.brickInstMesh);
    this.root.add(this.studInstMesh);
  }

  public clearProjectiles(): void {
    for (const b of this.bolts) {
      b.active = false;
      b.mesh.visible = false;
    }
    for (const t of this.torpedoes) {
      t.active = false;
      t.mesh.visible = false;
    }
  }

  public setLaserColor(hex: number): void {
    this.boltMat.color.setHex(hex);
  }

  public fireBolt(origin: THREE.Vector3, aimTargetPoint: THREE.Vector3, shipSpeed: number): void {
    const bolt = this.bolts.find((b) => !b.active);
    if (!bolt) return;

    const dir = new THREE.Vector3().subVectors(aimTargetPoint, origin).normalize();
    bolt.active = true;
    bolt.life = FLIGHT_CONFIG.laserLifetime;
    bolt.velocity.copy(dir).multiplyScalar(FLIGHT_CONFIG.laserSpeed + shipSpeed);
    bolt.mesh.position.copy(origin);
    bolt.mesh.lookAt(aimTargetPoint);
    bolt.mesh.visible = true;
  }

  public fireProtonTorpedo(
    origin: THREE.Vector3,
    forwardDir: THREE.Vector3,
    shipSpeed: number,
    target: HomingTargetRef | null,
  ): boolean {
    const torp = this.torpedoes.find((t) => !t.active);
    if (!torp) return false;

    torp.active = true;
    torp.life = FLIGHT_CONFIG.torpedoLifetime;
    torp.speed = FLIGHT_CONFIG.torpedoSpeed + shipSpeed * 0.7;
    torp.pos.copy(origin);
    torp.vel.copy(forwardDir).normalize().multiplyScalar(torp.speed);
    torp.trailTimer = 0;
    torp.target = target;
    torp.mesh.position.copy(origin);
    torp.mesh.visible = true;
    return true;
  }

  public spawnBrickExplosion(
    center: THREE.Vector3,
    count: number,
    spreadSpeed: number,
    rocky = false,
    plasmaAccent = false,
    scaleMul = 1.0,
  ): void {
    let spawned = 0;
    for (let i = 0; i < this.maxParticles && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;

      p.active = true;
      p.pos.copy(center);
      const u = Math.random();
      const v = Math.random();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const spd = (0.35 + Math.random() * 0.85) * spreadSpeed;
      p.vel.set(
        Math.sin(phi) * Math.cos(theta) * spd,
        Math.cos(phi) * spd,
        Math.sin(phi) * Math.sin(theta) * spd,
      );

      p.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      p.rotVel.set(
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 10,
      );
      p.maxLife = (0.75 + Math.random() * 0.9) * Math.min(2.2, scaleMul);
      p.life = p.maxLife;
      p.isStud = Math.random() < 0.54;
      p.scale = ((p.isStud ? 0.65 : 0.95) + Math.random() * 1.05) * scaleMul;

      if (plasmaAccent) {
        p.colorIndex = Math.random() < 0.45 ? 3 : Math.floor(Math.random() * 3);
      } else if (rocky) {
        p.colorIndex = Math.random() < 0.55 ? 4 : Math.floor(Math.random() * 3);
      } else {
        p.colorIndex = Math.floor(Math.random() * 4);
      }

      const col = this.explosionPalette[p.colorIndex];
      if (p.isStud) {
        this.studInstMesh.setColorAt(i, col);
      } else {
        this.brickInstMesh.setColorAt(i, col);
      }
      spawned++;
    }

    if (this.brickInstMesh.instanceColor) this.brickInstMesh.instanceColor.needsUpdate = true;
    if (this.studInstMesh.instanceColor) this.studInstMesh.instanceColor.needsUpdate = true;
  }

  public update(dt: number, ctx: CombatContext, callbacks: CombatCallbacks): void {
    // 1. Advance active player laser bolts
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
      let hit = false;

      // A) Check Death Star targets (AI TIEs, Turrets, Exhaust Port ray-shield)
      if (ctx.aiSquadron) {
        for (const f of ctx.aiSquadron.fighters) {
          if (!f.alive || f.team !== 'imperial') continue;
          if (this.hitTestSphere(pos, f.position, f.radius + 1.8)) {
            if (ctx.aiSquadron.damageFighter(f, 1)) {
              this.spawnBrickExplosion(f.position, 42, 40, false);
              callbacks.onEnemyTieDestroyed(f);
            } else {
              this.spawnBrickExplosion(pos, 10, 18, false);
            }
            hit = true;
            break;
          }
        }
      }

      if (!hit && ctx.deathStar && ctx.deathStar.stage !== 'destroyed') {
        // Check Stage 1 Hangar Door Controllers!
        for (const ctrl of ctx.deathStar.hangarControllers) {
          if (!ctrl.alive) continue;
          if (this.hitTestSphere(pos, ctrl.position, ctrl.radius + 2.2)) {
            const res = ctx.deathStar.damageHangarController(ctrl, 1);
            if (res.destroyed) {
              this.spawnShockwave(ctrl.position, 36);
              this.spawnBrickExplosion(ctrl.position, 78, 56, false, false, 1.4);
              callbacks.onHangarControllerDestroyed(ctrl, res.allSealed);
            } else {
              this.spawnBrickExplosion(pos, 14, 24, false, false);
              callbacks.onAsteroidHit(pos);
            }
            hit = true;
            break;
          }
        }

        // Check Stage 2 Giant Cannon Battery!
        if (!hit && ctx.deathStar.cannonBattery && ctx.deathStar.cannonBattery.alive) {
          const bat = ctx.deathStar.cannonBattery;
          if (this.hitTestSphere(pos, bat.position, bat.radius + 2.5)) {
            if (ctx.deathStar.stage === 'hangars') {
              this.spawnBrickExplosion(pos, 12, 22, false, true);
              callbacks.onCannonBatteryLocked();
            } else {
              const destroyed = ctx.deathStar.damageCannonBattery(1);
              if (destroyed) {
                this.spawnShockwave(bat.position, 44);
                this.spawnBrickExplosion(bat.position, 96, 66, false, true, 1.55);
                callbacks.onCannonBatteryDestroyed(bat.position);
              } else {
                this.spawnBrickExplosion(pos, 16, 26, false, true);
                callbacks.onAsteroidHit(pos);
              }
            }
            hit = true;
          }
        }

        // Check Stage 3 Shield Generators!
        if (!hit) {
          for (const gen of ctx.deathStar.shieldGenerators) {
            if (!gen.alive) continue;
            if (this.hitTestSphere(pos, gen.position, gen.radius + 2.0)) {
              if (ctx.deathStar.stage === 'hangars' || ctx.deathStar.stage === 'cannon-battery') {
                this.spawnBrickExplosion(pos, 12, 22, false, true);
                callbacks.onShieldGeneratorLocked();
              } else {
                const res = ctx.deathStar.damageShieldGenerator(gen, 1);
                if (res.destroyed) {
                  this.spawnShockwave(gen.position, 32);
                  this.spawnBrickExplosion(gen.position, 72, 54, false, true, 1.4);
                  callbacks.onShieldGeneratorDestroyed(gen, res.allDown);
                } else {
                  this.spawnBrickExplosion(pos, 14, 24, false, true);
                  callbacks.onAsteroidHit(pos);
                }
              }
              hit = true;
              break;
            }
          }
        }

        // Check turrets
        if (!hit) {
          for (const turret of ctx.deathStar.turrets) {
            if (!turret.alive) continue;
            if (this.hitTestSphere(pos, turret.position, turret.radius + 2.0)) {
              if (ctx.deathStar.damageTurret(turret, 1)) {
                this.spawnBrickExplosion(turret.position, 44, 42, true);
                callbacks.onTurretDestroyed(turret);
              } else {
                this.spawnBrickExplosion(pos, 10, 18, true);
                callbacks.onAsteroidHit(pos);
              }
              hit = true;
              break;
            }
          }
        }

        // Lasers spark harmlessly off the ray-shielded Thermal Exhaust Port -> remind pilot to use Proton Torpedo!
        if (
          !hit &&
          ctx.deathStar.stage === 'trench' &&
          ctx.deathStar.exhaustPortAlive &&
          this.hitTestSphere(pos, ctx.deathStar.exhaustPortPos, ctx.deathStar.exhaustPortRadius)
        ) {
          this.spawnBrickExplosion(pos, 12, 22, false, true);
          callbacks.onExhaustPortDeflected();
          hit = true;
        }
      }

      // B) Check Asteroid Playground targets (drones & asteroids)
      if (!hit && ctx.asteroidWorld) {
        for (const drone of ctx.asteroidWorld.drones) {
          if (!drone.alive) continue;
          if (this.hitTestSphere(pos, drone.mesh.position, drone.radius + 1.4)) {
            this.handleDroneHit(drone, pos, ctx.asteroidWorld, callbacks);
            hit = true;
            break;
          }
        }
      }
      if (!hit && ctx.asteroidWorld) {
        for (const ast of ctx.asteroidWorld.asteroids) {
          if (!ast.alive) continue;
          if (this.hitTestSphere(pos, ast.mesh.position, ast.radius + 1.0)) {
            this.handleAsteroidHit(ast, pos, ctx.asteroidWorld, callbacks);
            hit = true;
            break;
          }
        }
      }

      if (hit) {
        bolt.active = false;
        bolt.mesh.visible = false;
      }
    }

    // 2. Advance homing Proton Torpedoes!
    for (const torp of this.torpedoes) {
      if (!torp.active) continue;

      torp.life -= dt;
      if (torp.life <= 0) {
        this.detonateTorpedo(torp, ctx, callbacks);
        continue;
      }

      // Strong Star Wars curve-into-the-shaft homing when locked onto Exhaust Port or enemy!
      if (torp.target && torp.target.isAlive()) {
        this.tmpDir.subVectors(torp.target.position, torp.pos).normalize();
        const curDir = torp.vel.clone().normalize();
        const turnAgility = torp.target.kind === 'exhaust-port' ? 7.5 : 5.4;
        curDir.lerp(this.tmpDir, Math.min(1, dt * turnAgility)).normalize();
        torp.vel.copy(curDir).multiplyScalar(torp.speed);
      }

      torp.pos.addScaledVector(torp.vel, dt);
      torp.mesh.position.copy(torp.pos);
      torp.mesh.rotation.z += dt * 9;
      torp.mesh.rotation.x += dt * 5;

      torp.trailTimer -= dt;
      if (torp.trailTimer <= 0) {
        torp.trailTimer = 0.032;
        this.spawnTrailSpark(torp.pos);
      }

      // Check direct impact with Death Star Thermal Exhaust Port FIRST (Stage 2)!
      if (
        ctx.deathStar &&
        ctx.deathStar.stage === 'trench' &&
        ctx.deathStar.exhaustPortAlive &&
        this.hitTestSphere(torp.pos, ctx.deathStar.exhaustPortPos, ctx.deathStar.exhaustPortRadius + 5.5)
      ) {
        if (ctx.deathStar.triggerExhaustPortHit()) {
          torp.active = false;
          torp.mesh.visible = false;
          this.spawnShockwave(ctx.deathStar.exhaustPortPos, 42);
          this.spawnBrickExplosion(ctx.deathStar.exhaustPortPos, 110, 72, false, true, 1.5);
          callbacks.onExhaustPortHit(ctx.deathStar.exhaustPortPos);
          continue;
        }
      }

      let shouldDetonate = false;

      if (ctx.deathStar && ctx.deathStar.stage === 'hangars') {
        for (const ctrl of ctx.deathStar.hangarControllers) {
          if (!ctrl.alive) continue;
          if (this.hitTestSphere(torp.pos, ctrl.position, ctrl.radius + 4.5)) {
            shouldDetonate = true;
            break;
          }
        }
      }

      if (
        !shouldDetonate &&
        ctx.deathStar &&
        ctx.deathStar.stage === 'cannon-battery' &&
        ctx.deathStar.cannonBattery &&
        ctx.deathStar.cannonBattery.alive
      ) {
        const bat = ctx.deathStar.cannonBattery;
        if (this.hitTestSphere(torp.pos, bat.position, bat.radius + 5.0)) {
          shouldDetonate = true;
        }
      }

      if (!shouldDetonate && ctx.deathStar && ctx.deathStar.stage === 'shields') {
        for (const gen of ctx.deathStar.shieldGenerators) {
          if (!gen.alive) continue;
          if (this.hitTestSphere(torp.pos, gen.position, gen.radius + 4.5)) {
            shouldDetonate = true;
            break;
          }
        }
      }

      if (!shouldDetonate && ctx.aiSquadron) {
        for (const f of ctx.aiSquadron.fighters) {
          if (!f.alive || f.team !== 'imperial') continue;
          if (this.hitTestSphere(torp.pos, f.position, f.radius + 3.5)) {
            shouldDetonate = true;
            break;
          }
        }
      }

      if (!shouldDetonate && ctx.deathStar && ctx.deathStar.stage !== 'destroyed') {
        for (const turret of ctx.deathStar.turrets) {
          if (!turret.alive) continue;
          if (this.hitTestSphere(torp.pos, turret.position, turret.radius + 3.5)) {
            shouldDetonate = true;
            break;
          }
        }
      }

      if (!shouldDetonate && ctx.asteroidWorld) {
        for (const drone of ctx.asteroidWorld.drones) {
          if (!drone.alive) continue;
          if (this.hitTestSphere(torp.pos, drone.mesh.position, drone.radius + 3.2)) {
            shouldDetonate = true;
            break;
          }
        }
      }
      if (!shouldDetonate && ctx.asteroidWorld) {
        for (const ast of ctx.asteroidWorld.asteroids) {
          if (!ast.alive) continue;
          if (this.hitTestSphere(torp.pos, ast.mesh.position, ast.radius + 2.8)) {
            shouldDetonate = true;
            break;
          }
        }
      }

      if (shouldDetonate) {
        this.detonateTorpedo(torp, ctx, callbacks);
      }
    }

    // 3. Animate expanding plasma shockwave spheres
    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      sw.life -= dt;
      if (sw.life <= 0) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const progress = 1 - sw.life / sw.maxLife;
      const eased = 1 - Math.pow(1 - progress, 2.2);
      sw.mesh.scale.setScalar(Math.max(0.5, eased * sw.maxRadius));
      sw.mat.opacity = (1 - progress) * 0.65;
    }

    // 4. Update spinning brick & stud explosion particles
    let anyDirty = false;
    for (let i = 0; i < this.maxParticles; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyDirty = true;

      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.brickInstMesh.setMatrixAt(i, this.zeroMatrix);
        this.studInstMesh.setMatrixAt(i, this.zeroMatrix);
        continue;
      }

      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(1 - dt * 0.85);
      p.rot.x += p.rotVel.x * dt;
      p.rot.y += p.rotVel.y * dt;
      p.rot.z += p.rotVel.z * dt;

      const t = p.life / p.maxLife;
      const curScale = p.scale * Math.min(1, t * 2.2);
      this.tmpQuat.setFromEuler(p.rot);
      this.tmpScale.setScalar(curScale);
      this.tmpMatrix.compose(p.pos, this.tmpQuat, this.tmpScale);

      if (p.isStud) {
        this.studInstMesh.setMatrixAt(i, this.tmpMatrix);
        this.brickInstMesh.setMatrixAt(i, this.zeroMatrix);
      } else {
        this.brickInstMesh.setMatrixAt(i, this.tmpMatrix);
        this.studInstMesh.setMatrixAt(i, this.zeroMatrix);
      }
    }

    if (anyDirty) {
      this.brickInstMesh.instanceMatrix.needsUpdate = true;
      this.studInstMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public spawnShockwave(center: THREE.Vector3, maxRadius: number): void {
    const sw = this.shockwaves.find((item) => !item.active);
    if (!sw) return;
    sw.active = true;
    sw.maxRadius = maxRadius;
    sw.life = sw.maxLife;
    sw.mesh.position.copy(center);
    sw.mesh.scale.setScalar(1);
    sw.mat.opacity = 0.72;
    sw.mesh.visible = true;
  }

  private spawnTrailSpark(origin: THREE.Vector3): void {
    const p = this.particles.find((item) => !item.active);
    if (!p) return;
    const idx = this.particles.indexOf(p);

    p.active = true;
    p.pos.copy(origin);
    p.vel.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
    p.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    p.rotVel.set(4, 5, 4);
    p.maxLife = 0.35;
    p.life = 0.35;
    p.isStud = true;
    p.scale = 0.72;
    p.colorIndex = 3;
    this.studInstMesh.setColorAt(idx, this.explosionPalette[3]);
    if (this.studInstMesh.instanceColor) this.studInstMesh.instanceColor.needsUpdate = true;
  }

  private detonateTorpedo(
    torp: ProtonTorpedo,
    ctx: CombatContext,
    callbacks: CombatCallbacks,
  ): void {
    torp.active = false;
    torp.mesh.visible = false;

    const blastPos = torp.pos.clone();
    const blastRadius = FLIGHT_CONFIG.torpedoBlastRadius;

    this.spawnShockwave(blastPos, blastRadius);
    this.spawnBrickExplosion(blastPos, 85, 58, false, true);

    let kills = 0;

    if (ctx.aiSquadron) {
      for (const f of ctx.aiSquadron.fighters) {
        if (!f.alive || f.team !== 'imperial') continue;
        if (this.hitTestSphere(blastPos, f.position, blastRadius + f.radius)) {
          if (ctx.aiSquadron.damageFighter(f, 10)) {
            kills++;
            callbacks.onEnemyTieDestroyed(f);
          }
        }
      }
    }

    if (ctx.deathStar && ctx.deathStar.stage !== 'destroyed') {
      for (const ctrl of ctx.deathStar.hangarControllers) {
        if (!ctrl.alive) continue;
        if (this.hitTestSphere(blastPos, ctrl.position, blastRadius + ctrl.radius)) {
          const res = ctx.deathStar.damageHangarController(ctrl, 10);
          if (res.destroyed) {
            kills++;
            callbacks.onHangarControllerDestroyed(ctrl, res.allSealed);
          }
        }
      }
      if (ctx.deathStar.cannonBattery && ctx.deathStar.cannonBattery.alive) {
        const bat = ctx.deathStar.cannonBattery;
        if (this.hitTestSphere(blastPos, bat.position, blastRadius + bat.radius)) {
          if (ctx.deathStar.stage === 'hangars') {
            callbacks.onCannonBatteryLocked();
          } else if (ctx.deathStar.damageCannonBattery(10)) {
            kills++;
            callbacks.onCannonBatteryDestroyed(bat.position);
          }
        }
      }
      for (const gen of ctx.deathStar.shieldGenerators) {
        if (!gen.alive) continue;
        if (this.hitTestSphere(blastPos, gen.position, blastRadius + gen.radius)) {
          if (ctx.deathStar.stage === 'hangars' || ctx.deathStar.stage === 'cannon-battery') {
            callbacks.onShieldGeneratorLocked();
          } else {
            const res = ctx.deathStar.damageShieldGenerator(gen, 10);
            if (res.destroyed) {
              kills++;
              callbacks.onShieldGeneratorDestroyed(gen, res.allDown);
            }
          }
        }
      }
      for (const turret of ctx.deathStar.turrets) {
        if (!turret.alive) continue;
        if (this.hitTestSphere(blastPos, turret.position, blastRadius + turret.radius)) {
          if (ctx.deathStar.damageTurret(turret, 10)) {
            kills++;
            callbacks.onTurretDestroyed(turret);
          }
        }
      }
      if (
        ctx.deathStar.stage === 'trench' &&
        ctx.deathStar.exhaustPortAlive &&
        this.hitTestSphere(blastPos, ctx.deathStar.exhaustPortPos, blastRadius + 5)
      ) {
        if (ctx.deathStar.triggerExhaustPortHit()) {
          kills++;
          callbacks.onExhaustPortHit(ctx.deathStar.exhaustPortPos);
        }
      }
    }

    if (ctx.asteroidWorld) {
      for (const drone of ctx.asteroidWorld.drones) {
        if (!drone.alive) continue;
        if (this.hitTestSphere(blastPos, drone.mesh.position, blastRadius + drone.radius)) {
          if (ctx.asteroidWorld.damageDrone(drone, 10)) {
            kills++;
            callbacks.onDroneDestroyed(drone.mesh.position);
          }
        }
      }
      for (const ast of ctx.asteroidWorld.asteroids) {
        if (!ast.alive) continue;
        if (this.hitTestSphere(blastPos, ast.mesh.position, blastRadius + ast.radius)) {
          if (ctx.asteroidWorld.damageAsteroid(ast, 10)) {
            kills++;
            callbacks.onAsteroidDestroyed(ast.mesh.position);
          }
        }
      }
    }

    callbacks.onTorpedoDetonated(blastPos, kills);
  }

  private hitTestSphere(point: THREE.Vector3, center: THREE.Vector3, radius: number): boolean {
    return point.distanceToSquared(center) <= radius * radius;
  }

  private handleDroneHit(
    drone: TargetDrone,
    hitPos: THREE.Vector3,
    world: SpaceWorld,
    callbacks: CombatCallbacks,
  ): void {
    const destroyed = world.damageDrone(drone, 1);
    if (destroyed) {
      this.spawnBrickExplosion(drone.mesh.position, 36, 36, false);
      callbacks.onDroneDestroyed(drone.mesh.position);
    } else {
      this.spawnBrickExplosion(hitPos, 10, 18, false);
    }
  }

  private handleAsteroidHit(
    ast: BrickAsteroid,
    hitPos: THREE.Vector3,
    world: SpaceWorld,
    callbacks: CombatCallbacks,
  ): void {
    const destroyed = world.damageAsteroid(ast, 1);
    if (destroyed) {
      this.spawnBrickExplosion(ast.mesh.position, 44, 34, true);
      callbacks.onAsteroidDestroyed(ast.mesh.position);
    } else {
      this.spawnBrickExplosion(hitPos, 12, 20, true);
      callbacks.onAsteroidHit(hitPos);
    }
  }
}
