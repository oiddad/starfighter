import * as THREE from 'three';

interface StarStreak {
  angle: number;
  radius: number;
  z: number;
  speedMul: number;
}

/**
 * Fully Immersive 4.6-Second Star Wars Hyperspace Vortex Tunnel!
 * Smoothly seals out the regular space background inside an animated cobalt-blue
 * swirling hyperspace cylinder with bright white-cyan energy ribbons, 240 streaking
 * warp stars, a glowing vanishing-point portal ahead, and pulsing blue cockpit light!
 */
export class HyperspaceFx {
  public readonly root = new THREE.Group();

  private readonly streakCount = 240;
  private streaks: StarStreak[] = [];
  private instMesh: THREE.InstancedMesh;
  private streakMat: THREE.MeshBasicMaterial;

  // Opaque-fading hyperspace vortex tunnel surrounding the ship (completely hides space background!)
  private tunnelMat: THREE.MeshBasicMaterial;
  private tunnelTex: THREE.CanvasTexture;
  private tunnelMesh: THREE.Mesh;

  // Bright distant vanishing-point hyperspace portal straight ahead
  private portalMat: THREE.MeshBasicMaterial;
  private portalMesh: THREE.Mesh;

  // Interior entry/exit warp flash & dynamic blue cockpit lighting
  private flashMat: THREE.MeshBasicMaterial;
  private flashMesh: THREE.Mesh;
  private cockpitWarpLight: THREE.PointLight;

  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();

  public active = false;
  /** When true (e.g. inside the Hyperspace Menu), stays 100% immersed in the swirling tunnel! */
  public sustainedCruise = false;
  private timer = 0;
  private readonly totalDuration = 4.6;
  private midpointTriggered = false;
  private onMidpoint: (() => void) | null = null;

  constructor() {
    // 1. Procedural swirling Star Wars blue-white hyperspace vortex texture!
    this.tunnelTex = this.createHyperspaceVortexTexture();
    this.tunnelTex.wrapS = THREE.RepeatWrapping;
    this.tunnelTex.wrapT = THREE.RepeatWrapping;
    this.tunnelTex.repeat.set(3, 2.5);

    this.tunnelMat = new THREE.MeshBasicMaterial({
      map: this.tunnelTex,
      color: 0xd8f4ff,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0,
      depthWrite: true,
      fog: false,
    });

    // Large cylinder surrounding the cockpit (radius 18m, length 180m) so it blocks out all asteroids & stars!
    const tunnelGeo = new THREE.CylinderGeometry(18, 18, 180, 28, 1, true);
    tunnelGeo.rotateX(Math.PI * 0.5);
    this.tunnelMesh = new THREE.Mesh(tunnelGeo, this.tunnelMat);
    this.tunnelMesh.position.z = -55;
    this.tunnelMesh.renderOrder = 2;
    this.root.add(this.tunnelMesh);

    // 2. Glowing white-cyan vanishing-point cap at the front end of the hyperspace tunnel!
    const portalCanvas = document.createElement('canvas');
    portalCanvas.width = 256;
    portalCanvas.height = 256;
    const pctx = portalCanvas.getContext('2d')!;
    const grad = pctx.createRadialGradient(128, 128, 8, 128, 128, 126);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.28, 'rgba(155, 232, 255, 0.98)');
    grad.addColorStop(0.68, 'rgba(28, 95, 225, 0.96)');
    grad.addColorStop(1, 'rgba(7, 22, 68, 1)');
    pctx.fillStyle = grad;
    pctx.fillRect(0, 0, 256, 256);

    this.portalMat = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(portalCanvas),
      transparent: true,
      opacity: 0,
      depthWrite: true,
    });
    this.portalMesh = new THREE.Mesh(new THREE.CircleGeometry(19, 28), this.portalMat);
    this.portalMesh.position.z = -142;
    this.portalMesh.renderOrder = 2;
    this.root.add(this.portalMesh);

    // 3. 240 fast-flying 3D glowing hyper-streaks rushing past the canopy!
    const geo = new THREE.CylinderGeometry(0.055, 0.055, 1, 6);
    geo.rotateX(Math.PI * 0.5);
    this.streakMat = new THREE.MeshBasicMaterial({
      color: 0xc2f2ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.instMesh = new THREE.InstancedMesh(geo, this.streakMat, this.streakCount);
    this.instMesh.frustumCulled = false;
    this.instMesh.renderOrder = 3;

    const colors = [
      new THREE.Color(0xffffff),
      new THREE.Color(0x9be8ff),
      new THREE.Color(0x4cb8ff),
      new THREE.Color(0xe6f9ff),
    ];

    for (let i = 0; i < this.streakCount; i++) {
      this.streaks.push({
        angle: Math.random() * Math.PI * 2,
        radius: 5.8 + Math.random() * 11.5,
        z: -Math.random() * 145,
        speedMul: 0.8 + Math.random() * 0.7,
      });
      this.instMesh.setColorAt(i, colors[i % colors.length]);
    }
    if (this.instMesh.instanceColor) this.instMesh.instanceColor.needsUpdate = true;
    this.root.add(this.instMesh);

    // 4. Entry/exit white-cyan hyperspace snap flash dome
    this.flashMat = new THREE.MeshBasicMaterial({
      color: 0xd4f6ff,
      transparent: true,
      opacity: 0,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.flashMesh = new THREE.Mesh(new THREE.SphereGeometry(1.35, 14, 10), this.flashMat);
    this.flashMesh.visible = false;
    this.root.add(this.flashMesh);

    // 5. Blue hyperspace light bathing the glossy LEGO cockpit bricks during warp!
    this.cockpitWarpLight = new THREE.PointLight(0x45c8ff, 0, 8);
    this.cockpitWarpLight.position.set(0, 0.35, -1.5);
    this.root.add(this.cockpitWarpLight);

    this.root.visible = false;
  }

  public triggerJump(onSectorSwap: () => void): boolean {
    if (this.active) return false;
    this.active = true;
    this.timer = 0;
    this.midpointTriggered = false;
    this.onMidpoint = onSectorSwap;
    this.root.visible = true;
    return true;
  }

  /**
   * Cinematic mission arrival: starts ALREADY inside the swirling hyperspace vortex
   * and dramatically snaps out into realspace right in front of the Death Star!
   */
  public triggerArrivalDropIn(): void {
    this.active = true;
    this.timer = this.totalDuration * 0.42; // Starts mid-tunnel (~2.6s remaining -> bright exit snap!)
    this.midpointTriggered = true;
    this.onMidpoint = null;
    this.root.visible = true;
  }

  public update(dt: number, boosting: boolean): void {
    let streakOpacity = 0;
    let tunnelOpacity = 0;
    let streakLen = 1.5;
    let flowSpeed = 95;

    if (this.sustainedCruise) {
      // Hold full opaque swirling cobalt hyperspace vortex indefinitely while in the Hyperspace Menu!
      streakOpacity = 1;
      tunnelOpacity = 1;
      streakLen = 48;
      flowSpeed = 420;
      this.tunnelTex.offset.y -= dt * 2.4;
      this.tunnelTex.offset.x += dt * 0.14;
      this.tunnelMesh.rotation.z += dt * 0.32;
      this.flashMesh.visible = false;
      const pulse = 0.85 + 0.2 * Math.sin(performance.now() * 0.008);
      this.cockpitWarpLight.intensity = 2.8 * pulse;
    } else if (this.active) {
      this.timer += dt;
      const p = this.timer / this.totalDuration;

      // Reshuffle the asteroid & drone sector right in the middle while completely sealed in hyperspace!
      if (p >= 0.52 && !this.midpointTriggered) {
        this.midpointTriggered = true;
        this.onMidpoint?.();
      }

      if (p >= 1) {
        this.active = false;
        this.flashMesh.visible = false;
        this.cockpitWarpLight.intensity = 0;
        this.root.visible = false;
        return;
      }

      // Smooth 3-stage cinematic pacing (4.6s total):
      // 0.00 - 0.17 (~0.78s): Starlines stretch & hyperspace tunnel fades fully in (0 -> 1)
      // 0.17 - 0.82 (~3.00s): 100% immersed inside swirling opaque cobalt hyperspace vortex!
      // 0.82 - 1.00 (~0.82s): Bright exit flash & crisp snap-out back to the new starfield!
      if (p < 0.17) {
        const t = p / 0.17;
        const smooth = t * t * (3 - 2 * t);
        streakOpacity = smooth;
        tunnelOpacity = Math.min(1, Math.pow(t, 1.35));
        streakLen = 2 + smooth * 46;
        flowSpeed = 130 + smooth * 310;
      } else if (p < 0.82) {
        streakOpacity = 1;
        tunnelOpacity = 1;
        streakLen = 48;
        flowSpeed = 450;
      } else {
        const t = (p - 0.82) / 0.18;
        const smooth = 1 - t * t * (3 - 2 * t);
        streakOpacity = smooth;
        tunnelOpacity = smooth;
        streakLen = 48 * smooth + 1.5;
        flowSpeed = 450 * (0.25 + 0.75 * smooth);
      }

      // Scroll & gently twist the hyperspace vortex texture for classic Star Wars tunnel motion!
      this.tunnelTex.offset.y -= dt * 2.6;
      this.tunnelTex.offset.x += dt * 0.16;
      this.tunnelMesh.rotation.z += dt * 0.35;

      // Bright jump-in & snap-out flash + pulsing blue cockpit light
      const entryFlash = Math.max(0, 1 - Math.abs(p - 0.17) * 11) * 0.48;
      const exitFlash = Math.max(0, 1 - Math.abs(p - 0.83) * 10) * 0.55;
      const flash = Math.max(entryFlash, exitFlash);
      this.flashMesh.visible = flash > 0.01;
      this.flashMat.opacity = flash;

      const pulse = 0.85 + 0.25 * Math.sin(this.timer * 18);
      this.cockpitWarpLight.intensity = tunnelOpacity * 3.2 * pulse;
    } else if (boosting) {
      // Subtle high-speed starlines when holding Boost (no opaque tunnel)
      streakOpacity = 0.36;
      tunnelOpacity = 0;
      streakLen = 9.5;
      flowSpeed = 175;
      this.flashMesh.visible = false;
      this.cockpitWarpLight.intensity = 0.45;
    } else {
      this.cockpitWarpLight.intensity = 0;
      this.root.visible = false;
      return;
    }

    this.root.visible = true;
    this.tunnelMesh.visible = tunnelOpacity > 0.01;
    this.portalMesh.visible = tunnelOpacity > 0.01;
    this.tunnelMat.opacity = tunnelOpacity;
    this.portalMat.opacity = tunnelOpacity;
    this.streakMat.opacity = streakOpacity * 0.95;

    for (let i = 0; i < this.streakCount; i++) {
      const s = this.streaks[i];
      s.z += flowSpeed * s.speedMul * dt;
      if (s.z > 24) {
        s.z = -135 - Math.random() * 25;
        s.angle = Math.random() * Math.PI * 2;
      }

      const x = Math.cos(s.angle) * s.radius;
      const y = Math.sin(s.angle) * s.radius;
      this.tmpPos.set(x, y, s.z);
      this.tmpScale.set(1, 1, streakLen);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.instMesh.setMatrixAt(i, this.tmpMatrix);
    }
    this.instMesh.instanceMatrix.needsUpdate = true;
  }

  private createHyperspaceVortexTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    // Deep cosmic hyperspace cobalt base (100% opaque so zero asteroids show through!)
    const bg = ctx.createLinearGradient(0, 0, 512, 0);
    bg.addColorStop(0, '#05143a');
    bg.addColorStop(0.25, '#0b2b72');
    bg.addColorStop(0.5, '#071b4d');
    bg.addColorStop(0.75, '#0f3688');
    bg.addColorStop(1, '#05143a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 512);

    // Swirling luminous cyan/blue/white longitudinal hyperspace ribbons
    for (let i = 0; i < 95; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const w = 3 + Math.random() * 14;
      const h = 90 + Math.random() * 240;
      const alpha = 0.2 + Math.random() * 0.65;
      const isWhite = Math.random() < 0.35;

      const grad = ctx.createLinearGradient(x, y, x, y + h);
      grad.addColorStop(0, 'rgba(80, 180, 255, 0)');
      grad.addColorStop(0.5, isWhite ? `rgba(235, 250, 255, ${alpha})` : `rgba(60, 195, 255, ${alpha})`);
      grad.addColorStop(1, 'rgba(80, 180, 255, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, w, h);
      // Wrap vertically for seamless scrolling!
      if (y + h > 512) {
        ctx.fillRect(x, y - 512, w, h);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
}
