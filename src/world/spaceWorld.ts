import * as THREE from 'three';
import {
  StudBatcher,
  addBrick,
  createPlasticMaterial,
  createTranslucentGlowMaterial,
} from '../brick/brickBuilder.js';
import { FLIGHT_CONFIG } from '../config/themes.js';

export interface BrickAsteroid {
  mesh: THREE.Group;
  radius: number;
  hp: number;
  maxHp: number;
  rotSpeed: THREE.Vector3;
  alive: boolean;
  respawnTimer: number;
}

export interface TargetDrone {
  mesh: THREE.Group;
  radius: number;
  hp: number;
  orbitCenter: THREE.Vector3;
  orbitRadius: number;
  orbitSpeed: number;
  orbitPhase: number;
  bobAmplitude: number;
  alive: boolean;
  respawnTimer: number;
}

export interface SpeedRing {
  mesh: THREE.Group;
  radius: number;
  cooldown: number;
}

export class SpaceWorld {
  public readonly root = new THREE.Group();
  public readonly asteroids: BrickAsteroid[] = [];
  public readonly drones: TargetDrone[] = [];
  public readonly speedRings: SpeedRing[] = [];

  private matRockDark = createPlasticMaterial(0x525a68, { roughness: 0.34, metalness: 0.08 });
  private matRockMid = createPlasticMaterial(0x707a8a, { roughness: 0.32, metalness: 0.06 });
  private matRockLight = createPlasticMaterial(0x8e98a8, { roughness: 0.3, metalness: 0.05 });

  // Dynamic space dust / hyper-streak lines around player ship
  private dustPoints: THREE.Points;
  private dustPositions: Float32Array;
  private readonly dustCount = 340;
  private readonly dustBoxHalf = 68;

  constructor() {
    this.buildLighting();
    this.buildStarfieldAndNebula();
    this.buildDistantPlanetsAndSun();
    this.buildBrickAsteroids(68);
    this.buildTargetDrones(18);
    this.buildSpeedRings(7);

    const { points, positions } = this.buildSpaceDust();
    this.dustPoints = points;
    this.dustPositions = positions;
    this.root.add(this.dustPoints);
  }

  public update(dt: number, shipPos: THREE.Vector3, shipQuat: THREE.Quaternion, speed: number): void {
    // 1. Rotate brick asteroids & handle smooth respawns
    for (const ast of this.asteroids) {
      if (!ast.alive) {
        ast.respawnTimer -= dt;
        if (ast.respawnTimer <= 0) {
          this.placeAsteroidSafely(ast, shipPos);
        }
        continue;
      }
      ast.mesh.rotation.x += ast.rotSpeed.x * dt;
      ast.mesh.rotation.y += ast.rotSpeed.y * dt;
      ast.mesh.rotation.z += ast.rotSpeed.z * dt;
    }

    // 2. Orbit & bob target drones
    const t = performance.now() * 0.001;
    for (const drone of this.drones) {
      if (!drone.alive) {
        drone.respawnTimer -= dt;
        if (drone.respawnTimer <= 0) {
          this.respawnDrone(drone, shipPos);
        }
        continue;
      }
      const angle = drone.orbitPhase + t * drone.orbitSpeed;
      drone.mesh.position.set(
        drone.orbitCenter.x + Math.cos(angle) * drone.orbitRadius,
        drone.orbitCenter.y + Math.sin(angle * 1.7) * drone.bobAmplitude,
        drone.orbitCenter.z + Math.sin(angle) * drone.orbitRadius,
      );
      drone.mesh.rotation.y = -angle;
      drone.mesh.rotation.z = Math.sin(t * 2 + drone.orbitPhase) * 0.18;
    }

    // 3. Spin speed rings gently & tick cooldowns
    for (const ring of this.speedRings) {
      ring.mesh.rotation.z += dt * 0.65;
      if (ring.cooldown > 0) {
        ring.cooldown = Math.max(0, ring.cooldown - dt);
      }
    }

    // 4. Wrap space dust particles around the player for crisp sense of speed!
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(shipQuat);
    const moveStep = forward.multiplyScalar(-speed * dt * 0.85);
    const half = this.dustBoxHalf;
    const span = half * 2;

    this.dustPoints.position.copy(shipPos);
    for (let i = 0; i < this.dustCount; i++) {
      const i3 = i * 3;
      let x = this.dustPositions[i3] + moveStep.x;
      let y = this.dustPositions[i3 + 1] + moveStep.y;
      let z = this.dustPositions[i3 + 2] + moveStep.z;

      if (x > half) x -= span;
      else if (x < -half) x += span;
      if (y > half) y -= span;
      else if (y < -half) y += span;
      if (z > half) z -= span;
      else if (z < -half) z += span;

      this.dustPositions[i3] = x;
      this.dustPositions[i3 + 1] = y;
      this.dustPositions[i3 + 2] = z;
    }
    this.dustPoints.geometry.attributes.position.needsUpdate = true;
  }

  public damageAsteroid(ast: BrickAsteroid, dmg: number): boolean {
    if (!ast.alive) return false;
    ast.hp -= dmg;
    if (ast.hp <= 0) {
      ast.alive = false;
      ast.mesh.visible = false;
      ast.respawnTimer = 14 + Math.random() * 8;
      return true;
    }
    return false;
  }

  public damageDrone(drone: TargetDrone, dmg: number): boolean {
    if (!drone.alive) return false;
    drone.hp -= dmg;
    if (drone.hp <= 0) {
      drone.alive = false;
      drone.mesh.visible = false;
      drone.respawnTimer = 10 + Math.random() * 6;
      return true;
    }
    return false;
  }

  /**
   * Called at the midpoint of a Hyperspace Jump to warp into a fresh asteroid & drone layout!
   */
  public reshuffleSector(shipPos: THREE.Vector3): void {
    for (const ast of this.asteroids) {
      this.placeAsteroidSafely(ast, shipPos, true);
    }
    for (let i = 0; i < this.drones.length; i++) {
      const drone = this.drones[i];
      if (i < 6) {
        drone.orbitCenter.set(
          shipPos.x + (Math.random() - 0.5) * 140,
          shipPos.y + (Math.random() - 0.5) * 70,
          shipPos.z - 95 - i * 30,
        );
      } else {
        this.respawnDrone(drone, shipPos);
      }
      drone.hp = 1;
      drone.alive = true;
      drone.mesh.visible = true;
    }
  }

  /**
   * Checks if the player's ship bumped into any asteroid; returns the colliding asteroid if so.
   */
  public findCollidingAsteroid(shipPos: THREE.Vector3, shipRadius = 2.8): BrickAsteroid | null {
    for (const ast of this.asteroids) {
      if (!ast.alive) continue;
      const sumR = ast.radius + shipRadius;
      if (shipPos.distanceToSquared(ast.mesh.position) <= sumR * sumR) {
        return ast;
      }
    }
    return null;
  }

  private buildLighting(): void {
    // Bright crisp directional sun light to make glossy LEGO plastic bricks gleam!
    const sunLight = new THREE.DirectionalLight(0xfff4df, 2.35);
    sunLight.position.set(-220, 140, -320);
    this.root.add(sunLight);

    // Cool blue nebula rim light from behind/side
    const rimLight = new THREE.DirectionalLight(0x6699ff, 0.95);
    rimLight.position.set(180, -80, 220);
    this.root.add(rimLight);

    // Soft hemisphere fill so cockpit bricks never look muddy
    const hemi = new THREE.HemisphereLight(0x88b8ff, 0x222638, 0.72);
    this.root.add(hemi);
  }

  private buildStarfieldAndNebula(): void {
    // 2,600 crisp stars surrounding the entire sky sphere
    const starCount = 2600;
    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);
    const palette = [
      new THREE.Color(0xffffff),
      new THREE.Color(0xcce4ff),
      new THREE.Color(0xffe6c2),
      new THREE.Color(0xd2c4ff),
    ];

    for (let i = 0; i < starCount; i++) {
      const r = 900 + Math.random() * 550;
      const u = Math.random();
      const v = Math.random();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const c = palette[Math.floor(Math.random() * palette.length)];
      const brightness = 0.65 + Math.random() * 0.35;
      colors[i * 3] = c.r * brightness;
      colors[i * 3 + 1] = c.g * brightness;
      colors[i * 3 + 2] = c.b * brightness;
    }

    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const starMat = new THREE.PointsMaterial({
      size: 2.8,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      sizeAttenuation: true,
    });
    this.root.add(new THREE.Points(starGeo, starMat));

    // Soft colorful nebula cloud sprites painted onto procedural radial canvas textures
    const addNebula = (colorHex: string, x: number, y: number, z: number, scale: number) => {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 128;
      const ctx = canvas.getContext('2d')!;
      const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
      grad.addColorStop(0, colorHex);
      grad.addColorStop(0.5, colorHex.replace('0.28', '0.11'));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);

      const tex = new THREE.CanvasTexture(canvas);
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      sprite.position.set(x, y, z);
      sprite.scale.set(scale, scale, 1);
      this.root.add(sprite);
    };

    addNebula('rgba(70, 150, 255, 0.28)', -460, 180, -760, 680);
    addNebula('rgba(165, 80, 255, 0.28)', 440, 140, -720, 620);
    addNebula('rgba(40, 210, 195, 0.28)', 180, -240, -680, 560);
    addNebula('rgba(255, 130, 65, 0.28)', -340, -180, 640, 600);
  }

  private buildDistantPlanetsAndSun(): void {
    // 1. Bright Distant Sun (upper-left ahead!)
    const sunPos = new THREE.Vector3(-420, 240, -680);
    const sunCore = new THREE.Mesh(
      new THREE.SphereGeometry(34, 24, 24),
      new THREE.MeshBasicMaterial({ color: 0xfff4c4 }),
    );
    sunCore.position.copy(sunPos);
    this.root.add(sunCore);

    // Sun glow sprite halo
    const sunCanvas = document.createElement('canvas');
    sunCanvas.width = 128;
    sunCanvas.height = 128;
    const sctx = sunCanvas.getContext('2d')!;
    const sgrad = sctx.createRadialGradient(64, 64, 8, 64, 64, 64);
    sgrad.addColorStop(0, 'rgba(255, 245, 190, 0.95)');
    sgrad.addColorStop(0.32, 'rgba(255, 185, 90, 0.45)');
    sgrad.addColorStop(1, 'rgba(255, 120, 40, 0)');
    sctx.fillStyle = sgrad;
    sctx.fillRect(0, 0, 128, 128);
    const sunHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(sunCanvas),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    sunHalo.position.copy(sunPos);
    sunHalo.scale.set(270, 270, 1);
    this.root.add(sunHalo);

    // 2. Ringed Gas Giant Planet (upper-right ahead — warm banded Saturn-like landmark!)
    const gasGiantGroup = new THREE.Group();
    gasGiantGroup.position.set(360, 165, -720);
    this.root.add(gasGiantGroup);

    const planetCanvas = document.createElement('canvas');
    planetCanvas.width = 256;
    planetCanvas.height = 128;
    const pctx = planetCanvas.getContext('2d')!;
    const bands = ['#d9b88c', '#c38c5a', '#e8cfa6', '#a86e44', '#d9b584', '#8f5d3b', '#e2c79d'];
    bands.forEach((col, idx) => {
      pctx.fillStyle = col;
      pctx.fillRect(0, (idx / bands.length) * 128, 256, 128 / bands.length + 2);
    });
    const planetTex = new THREE.CanvasTexture(planetCanvas);
    planetTex.colorSpace = THREE.SRGBColorSpace;

    const gasGiant = new THREE.Mesh(
      new THREE.SphereGeometry(95, 24, 20),
      new THREE.MeshStandardMaterial({
        map: planetTex,
        roughness: 0.65,
        metalness: 0.05,
      }),
    );
    gasGiantGroup.add(gasGiant);

    const ringGeo = new THREE.RingGeometry(124, 192, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xe6cfad,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.62,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI * 0.42;
    ring.rotation.y = 0.25;
    gasGiantGroup.add(ring);

    // 3. Distant Blue-Teal Ocean/Ice Planet behind/left for 360-degree orientation
    const icePlanet = new THREE.Mesh(
      new THREE.SphereGeometry(78, 20, 16),
      new THREE.MeshStandardMaterial({
        color: 0x3b86d6,
        roughness: 0.48,
        metalness: 0.08,
      }),
    );
    icePlanet.position.set(-540, -140, 480);
    this.root.add(icePlanet);

    // 4. Distant Reddish Desert Moon (Jakku / Tatooine vibe!)
    const desertMoon = new THREE.Mesh(
      new THREE.SphereGeometry(48, 18, 16),
      new THREE.MeshStandardMaterial({
        color: 0xd98a52,
        roughness: 0.75,
        metalness: 0.02,
      }),
    );
    desertMoon.position.set(520, -160, 340);
    this.root.add(desertMoon);
  }

  private buildBrickAsteroids(count: number): void {
    for (let i = 0; i < count; i++) {
      const scale = 3.2 + Math.random() * 7.8; // 3.2m to 11m brick asteroids!
      const group = this.createSingleBrickAsteroidMesh(scale);

      const ast: BrickAsteroid = {
        mesh: group,
        radius: scale * 1.05,
        hp: scale > 7.5 ? 3 : 2,
        maxHp: scale > 7.5 ? 3 : 2,
        rotSpeed: new THREE.Vector3(
          (Math.random() - 0.5) * 0.42,
          (Math.random() - 0.5) * 0.42,
          (Math.random() - 0.5) * 0.35,
        ),
        alive: true,
        respawnTimer: 0,
      };

      this.placeAsteroidSafely(ast, new THREE.Vector3(0, 0, 0), true);
      this.root.add(group);
      this.asteroids.push(ast);
    }
  }

  private createSingleBrickAsteroidMesh(scale: number): THREE.Group {
    const group = new THREE.Group();
    const batcher = new StudBatcher();

    // Chunky stepped LEGO-brick rocky cluster (central core + 6 offset terraced brick plates!)
    const mats = [this.matRockDark, this.matRockMid, this.matRockLight];
    const pickMat = () => mats[Math.floor(Math.random() * mats.length)];

    const s = scale;
    // Main stepped core bricks
    addBrick(group, batcher, 0, 0, 0, s * 1.1, s * 0.9, s * 1.1, this.matRockDark, {
      studs: true,
      studPitch: s * 0.32,
      studScale: s * 2.8,
    });
    addBrick(group, batcher, 0, s * 0.56, 0, s * 0.72, s * 0.32, s * 0.72, this.matRockMid, {
      studs: true,
      studPitch: s * 0.32,
      studScale: s * 2.8,
    });
    addBrick(group, null, 0, -s * 0.54, 0, s * 0.76, s * 0.3, s * 0.76, this.matRockDark);

    // Side blocky brick outcrops for organic chunky LEGO-rock silhouettes
    const offsets = [
      [0.62, 0.05, 0.12, 0.44, 0.64, 0.72],
      [-0.6, -0.04, -0.1, 0.44, 0.62, 0.68],
      [0.08, -0.06, 0.62, 0.7, 0.58, 0.44],
      [-0.1, 0.08, -0.62, 0.68, 0.6, 0.44],
    ];
    for (const [ox, oy, oz, w, h, d] of offsets) {
      addBrick(
        group,
        batcher,
        ox * s,
        oy * s,
        oz * s,
        w * s,
        h * s,
        d * s,
        pickMat(),
        {
          studs: true,
          studPitch: s * 0.34,
          studScale: s * 2.6,
        },
      );
    }

    batcher.bakeInto(group);
    return group;
  }

  private placeAsteroidSafely(ast: BrickAsteroid, avoidPos: THREE.Vector3, initialSpawn = false): void {
    const rMax = FLIGHT_CONFIG.arenaRadius - 40;
    for (let tries = 0; tries < 25; tries++) {
      let x: number;
      let y: number;
      let z: number;

      if (initialSpawn && Math.random() < 0.38) {
        // Put a scenic cluster of asteroids ahead of the player so the first view is AWESOME!
        x = (Math.random() - 0.5) * 260;
        y = (Math.random() - 0.5) * 140;
        z = -55 - Math.random() * 290;
      } else {
        const dist = 75 + Math.random() * (rMax - 75);
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        x = dist * Math.sin(phi) * Math.cos(theta);
        y = dist * Math.cos(phi) * 0.62;
        z = dist * Math.sin(phi) * Math.sin(theta);
      }

      const candidate = new THREE.Vector3(x, y, z);
      // Keep the immediate spawn lane (straight ahead within 45m) clean
      const tooCloseToShip = candidate.distanceTo(avoidPos) < 55;
      const inSpawnLane = initialSpawn && Math.abs(x) < 20 && Math.abs(y) < 16 && z > -90 && z < 20;
      if (!tooCloseToShip && !inSpawnLane) {
        ast.mesh.position.copy(candidate);
        ast.hp = ast.maxHp;
        ast.alive = true;
        ast.mesh.visible = true;
        return;
      }
    }
    ast.mesh.position.set(140, 40, -180);
    ast.hp = ast.maxHp;
    ast.alive = true;
    ast.mesh.visible = true;
  }

  private buildTargetDrones(count: number): void {
    const matShell = createPlasticMaterial(0x2a313e, { roughness: 0.24, metalness: 0.14 });
    const matPanel = createPlasticMaterial(0x171b24, { roughness: 0.22, metalness: 0.12 });
    const matCoreGlow = createTranslucentGlowMaterial(0xff3322, 2.0);
    const matAccent = createPlasticMaterial(0x8894a8, { roughness: 0.26, metalness: 0.15 });

    for (let i = 0; i < count; i++) {
      const group = new THREE.Group();
      const batcher = new StudBatcher();

      // Chunky LEGO mini TIE-inspired target drone! (Easy & super fun to spot and blast!)
      addBrick(group, batcher, 0, 0, 0, 2.4, 2.4, 2.4, matShell, {
        studs: true,
        studPitch: 0.85,
        studScale: 7.5,
      });

      // Glowing red bullseye front & back cores
      const coreFront = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 2.6, 12), matCoreGlow);
      coreFront.rotation.x = Math.PI * 0.5;
      group.add(coreFront);

      // Side solar-wing struts + chunky hexagonal-feel twin LEGO panels
      addBrick(group, null, -2.0, 0, 0, 1.8, 0.75, 0.75, matAccent);
      addBrick(group, null, 2.0, 0, 0, 1.8, 0.75, 0.75, matAccent);

      for (const side of [-1, 1]) {
        const wx = side * 3.1;
        addBrick(group, null, wx, 0, 0, 0.36, 4.8, 4.2, matPanel);
        // Silver-grey outer brick trim bars
        addBrick(group, null, wx + side * 0.14, 0, 0, 0.18, 5.0, 0.45, matAccent);
        addBrick(group, null, wx + side * 0.14, 0, 0, 0.18, 0.45, 4.4, matAccent);
      }

      batcher.bakeInto(group);

      const drone: TargetDrone = {
        mesh: group,
        radius: 4.0,
        hp: 1,
        orbitCenter: new THREE.Vector3(),
        orbitRadius: 18 + Math.random() * 34,
        orbitSpeed: (0.28 + Math.random() * 0.35) * (Math.random() < 0.5 ? 1 : -1),
        orbitPhase: Math.random() * Math.PI * 2,
        bobAmplitude: 6 + Math.random() * 10,
        alive: true,
        respawnTimer: 0,
      };

      // Place first 6 drones right out ahead in the asteroid field so action starts immediately!
      if (i < 6) {
        drone.orbitCenter.set(
          (Math.random() - 0.5) * 120,
          (Math.random() - 0.5) * 60,
          -95 - i * 32,
        );
      } else {
        const dist = 110 + Math.random() * 230;
        const a = Math.random() * Math.PI * 2;
        drone.orbitCenter.set(
          Math.cos(a) * dist,
          (Math.random() - 0.5) * 140,
          Math.sin(a) * dist,
        );
      }

      this.root.add(group);
      this.drones.push(drone);
    }
  }

  private respawnDrone(drone: TargetDrone, avoidPos: THREE.Vector3): void {
    const dist = 120 + Math.random() * 200;
    const a = Math.random() * Math.PI * 2;
    drone.orbitCenter.set(
      Math.cos(a) * dist,
      (Math.random() - 0.5) * 120,
      Math.sin(a) * dist,
    );
    if (drone.orbitCenter.distanceTo(avoidPos) < 80) {
      drone.orbitCenter.negate();
    }
    drone.hp = 1;
    drone.alive = true;
    drone.mesh.visible = true;
  }

  private buildSpeedRings(count: number): void {
    const ringGlowMat = createTranslucentGlowMaterial(0x32e6ff, 1.5);
    const frameMat = createPlasticMaterial(0xef6c1b, { roughness: 0.24 });

    for (let i = 0; i < count; i++) {
      const group = new THREE.Group();
      const ringRadius = 11.5;

      // Glowing translucent cyan ring
      const torus = new THREE.Mesh(new THREE.TorusGeometry(ringRadius, 0.55, 10, 28), ringGlowMat);
      group.add(torus);

      // 4 chunky orange brick pylon gates around the ring!
      for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI * 2;
        const pylon = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.6, 1.7), frameMat);
        pylon.position.set(Math.cos(ang) * ringRadius, Math.sin(ang) * ringRadius, 0);
        pylon.rotation.z = ang;
        group.add(pylon);
      }

      // Lay out a fun curving flight course starting right ahead of the player!
      if (i === 0) {
        group.position.set(0, 2, -68);
      } else {
        const theta = i * 0.85;
        const dist = 110 + i * 36;
        group.position.set(
          Math.sin(theta) * dist * 0.72,
          Math.sin(i * 1.4) * 34,
          -68 - i * 48 * Math.cos(theta * 0.45),
        );
        group.lookAt(0, 0, -68);
      }

      this.root.add(group);
      this.speedRings.push({
        mesh: group,
        radius: ringRadius,
        cooldown: 0,
      });
    }
  }

  private buildSpaceDust(): { points: THREE.Points; positions: Float32Array } {
    const positions = new Float32Array(this.dustCount * 3);
    const span = this.dustBoxHalf * 2;
    for (let i = 0; i < this.dustCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * span;
      positions[i * 3 + 1] = (Math.random() - 0.5) * span;
      positions[i * 3 + 2] = (Math.random() - 0.5) * span;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xd8ecff,
      size: 0.42,
      transparent: true,
      opacity: 0.68,
    });
    return { points: new THREE.Points(geo, mat), positions };
  }
}
