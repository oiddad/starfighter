import * as THREE from 'three';
import { CockpitUpdateState, RadarBlip } from '../config/themes.js';

export interface HudStylePalette {
  radarBg: string;
  radarGrid: string;
  radarSweep: string;
  borderHex: string;
  accentHex: string;
  modeLabel: (state: CockpitUpdateState, sFoilsOpen: boolean) => string;
}

interface ShieldShard {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
}

/**
 * Shared diegetic cockpit displays:
 * - Unobstructed Radar + High-Contrast Telemetry (with bold Shields, Hull & Torpedo bars!)
 * - Physical glowing 3D side LED bars (Cyan Shields on left, Green/Red Hull on right)
 * - VR 3D aiming reticle
 * - 3D Hex-Grid Energy Shield Bubble around the cockpit that flares on hits & SHATTERS into
 *   flying energy shards when breached!
 */
export class CockpitHudHelper {
  public readonly radarTex: THREE.CanvasTexture;
  public readonly hudTex: THREE.CanvasTexture;
  public readonly reticleGroup = new THREE.Group();
  public readonly shieldFxGroup = new THREE.Group();

  private radarCtx: CanvasRenderingContext2D;
  private hudCtx: CanvasRenderingContext2D;
  private palette: HudStylePalette;
  private radarSweepAngle = 0;
  private refreshTimer = 0;

  private reticleRingMat: THREE.MeshBasicMaterial;
  private reticleDiamond: THREE.Mesh;

  // 3D Hexagonal Energy Shield Bubble surrounding the cockpit!
  private shieldBubbleMesh: THREE.Mesh;
  private shieldBubbleMat: THREE.MeshBasicMaterial;
  private shieldHexTex: THREE.CanvasTexture;
  private shieldBubbleTimer = 0;
  private shieldBubbleDuration = 0.85;

  // Shattering glowing shield shards when breached!
  private shards: ShieldShard[] = [];
  private shardMat: THREE.MeshBasicMaterial;

  // Physical glowing 3D Shield & Hull LED bar meshes attached beside the telemetry bezel
  private shieldLedMesh: THREE.Mesh | null = null;
  private shieldLedMat: THREE.MeshBasicMaterial | null = null;
  private hullLedMesh: THREE.Mesh | null = null;
  private hullLedMat: THREE.MeshBasicMaterial | null = null;

  constructor(palette: HudStylePalette, reticleColor: number) {
    this.palette = palette;

    const radarCanvas = document.createElement('canvas');
    radarCanvas.width = 256;
    radarCanvas.height = 256;
    this.radarCtx = radarCanvas.getContext('2d')!;
    this.radarTex = new THREE.CanvasTexture(radarCanvas);
    this.radarTex.colorSpace = THREE.SRGBColorSpace;

    const hudCanvas = document.createElement('canvas');
    hudCanvas.width = 384;
    hudCanvas.height = 192;
    this.hudCtx = hudCanvas.getContext('2d')!;
    this.hudTex = new THREE.CanvasTexture(hudCanvas);
    this.hudTex.colorSpace = THREE.SRGBColorSpace;

    // 1. 3D VR Aiming Reticle mounted 34m ahead
    this.reticleGroup.position.set(0, 0, -34);
    this.reticleRingMat = new THREE.MeshBasicMaterial({
      color: reticleColor,
      transparent: true,
      opacity: 0.82,
      depthTest: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.8, 28), this.reticleRingMat);
    ring.renderOrder = 10;
    this.reticleGroup.add(ring);

    const centerDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.11, 12),
      new THREE.MeshBasicMaterial({ color: 0xffe875, transparent: true, opacity: 0.9, depthTest: false }),
    );
    centerDot.renderOrder = 11;
    this.reticleGroup.add(centerDot);

    this.reticleDiamond = new THREE.Mesh(
      new THREE.RingGeometry(1.08, 1.26, 4),
      new THREE.MeshBasicMaterial({ color: 0xffe042, transparent: true, opacity: 0.95, depthTest: false }),
    );
    this.reticleDiamond.renderOrder = 10;
    this.reticleDiamond.visible = false;
    this.reticleGroup.add(this.reticleDiamond);

    // 2. 3D Hex-Grid Energy Shield Bubble wrapping the cockpit canopy!
    this.shieldHexTex = this.createHexShieldTexture();
    this.shieldHexTex.wrapS = THREE.RepeatWrapping;
    this.shieldHexTex.wrapT = THREE.RepeatWrapping;
    this.shieldHexTex.repeat.set(6, 4);

    this.shieldBubbleMat = new THREE.MeshBasicMaterial({
      map: this.shieldHexTex,
      color: 0x3ee8ff,
      transparent: true,
      opacity: 0,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.shieldBubbleMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.68, 24, 18),
      this.shieldBubbleMat,
    );
    this.shieldBubbleMesh.position.set(0, -0.05, -0.35);
    this.shieldBubbleMesh.visible = false;
    this.shieldBubbleMesh.renderOrder = 8;
    this.shieldFxGroup.add(this.shieldBubbleMesh);

    // 3. Pre-allocated glowing energy hex shards for dramatic Shield Breach shattering!
    this.shardMat = new THREE.MeshBasicMaterial({
      color: 0x52ecff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const shardGeo = new THREE.CircleGeometry(0.17, 6);
    for (let i = 0; i < 28; i++) {
      const m = new THREE.Mesh(shardGeo, this.shardMat);
      m.visible = false;
      m.renderOrder = 9;
      this.shieldFxGroup.add(m);
      this.shards.push({
        mesh: m,
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        life: 0,
        maxLife: 1.0,
      });
    }
  }

  /**
   * Builds a clean telemetry bezel + screen WITH physical glowing 3D Shield (left) & Hull (right) LED bars!
   */
  public createTelemetryDisplayAssembly(width = 0.36, height = 0.175): THREE.Group {
    const group = new THREE.Group();

    const bezel = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.055, height + 0.024, 0.024),
      new THREE.MeshStandardMaterial({ color: 0x1a1f2b, roughness: 0.3, metalness: 0.15 }),
    );
    group.add(bezel);

    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ map: this.hudTex }),
    );
    screen.position.z = 0.014;
    group.add(screen);

    // Physical glowing 3D vertical Shield LED bar (LEFT of screen — cyan!)
    const barH = height * 0.92;
    const ledBgMat = new THREE.MeshBasicMaterial({ color: 0x0b1626 });

    const shdBg = new THREE.Mesh(new THREE.PlaneGeometry(0.016, barH), ledBgMat);
    shdBg.position.set(-(width * 0.5 + 0.015), 0, 0.0135);
    group.add(shdBg);

    this.shieldLedMat = new THREE.MeshBasicMaterial({ color: 0x38e8ff });
    this.shieldLedMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.014, barH), this.shieldLedMat);
    this.shieldLedMesh.position.set(-(width * 0.5 + 0.015), 0, 0.0145);
    group.add(this.shieldLedMesh);

    // Physical glowing 3D vertical Hull LED bar (RIGHT of screen — green/amber/red!)
    const hullBg = new THREE.Mesh(new THREE.PlaneGeometry(0.016, barH), ledBgMat);
    hullBg.position.set(width * 0.5 + 0.015, 0, 0.0135);
    group.add(hullBg);

    this.hullLedMat = new THREE.MeshBasicMaterial({ color: 0x48ff7c });
    this.hullLedMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.014, barH), this.hullLedMat);
    this.hullLedMesh.position.set(width * 0.5 + 0.015, 0, 0.0145);
    group.add(this.hullLedMesh);

    return group;
  }

  public setReticleColor(hex: number): void {
    this.reticleRingMat.color.setHex(hex);
  }

  public setReticleLocked(locked: boolean, baseColor: number): void {
    this.reticleRingMat.color.setHex(locked ? 0xffe042 : baseColor);
    this.reticleDiamond.visible = locked;
  }

  /** Flashes the 3D hex-grid energy bubble around your cockpit on impact! */
  public triggerShieldFlash(colorHex = 0x38e8ff): void {
    this.shieldBubbleMat.color.setHex(colorHex);
    this.shieldBubbleDuration = 0.85;
    this.shieldBubbleTimer = this.shieldBubbleDuration;
    this.shieldBubbleMesh.visible = true;
  }

  /** Dramatic Shield Breach! Red-white flash + 28 glowing energy hex shards shattering past the canopy! */
  public triggerShieldBreach(): void {
    this.shieldBubbleMat.color.setHex(0xff3830);
    this.shieldBubbleDuration = 0.55;
    this.shieldBubbleTimer = this.shieldBubbleDuration;
    this.shieldBubbleMesh.visible = true;

    this.shardMat.color.setHex(0x64f0ff);
    this.shardMat.opacity = 0.95;

    for (const s of this.shards) {
      // Spawn shards along the front/upper hemisphere of the shield dome right in front of the pilot!
      const theta = (Math.random() - 0.5) * Math.PI * 1.15;
      const phi = (Math.random() - 0.35) * Math.PI * 0.65;
      const r = 1.48;
      const sx = Math.sin(theta) * Math.cos(phi) * r;
      const sy = Math.sin(phi) * r;
      const sz = -Math.cos(theta) * Math.cos(phi) * r - 0.25;

      s.mesh.position.set(sx, sy, sz);
      s.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      s.mesh.scale.setScalar(0.8 + Math.random() * 1.1);
      s.mesh.visible = true;

      // Blast outward & slightly backward past the windshield!
      s.vel.set(sx * (1.2 + Math.random() * 1.6), sy * (1.2 + Math.random() * 1.6) - 0.3, 1.4 + Math.random() * 2.2);
      s.rotVel.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12);
      s.maxLife = 0.9 + Math.random() * 0.55;
      s.life = s.maxLife;
    }
  }

  /** Gentle cyan hex shimmer when shields come back online! */
  public triggerShieldOnline(): void {
    this.shieldBubbleMat.color.setHex(0x38e8ff);
    this.shieldBubbleDuration = 0.6;
    this.shieldBubbleTimer = 0.45;
    this.shieldBubbleMesh.visible = true;
  }

  public update(dt: number, state: CockpitUpdateState, sFoilsOpen: boolean, blips: RadarBlip[]): void {
    this.reticleDiamond.rotation.z += dt * 2.1;

    // 1. Animate 3D hex shield bubble ripple
    if (this.shieldBubbleTimer > 0) {
      this.shieldBubbleTimer = Math.max(0, this.shieldBubbleTimer - dt);
      const t = this.shieldBubbleTimer / this.shieldBubbleDuration;
      // Subtle shimmering ripple + hex texture scroll
      this.shieldHexTex.offset.y += dt * 0.9;
      this.shieldHexTex.offset.x += dt * 0.35;
      const shimmer = 0.8 + 0.2 * Math.sin(performance.now() * 0.035);
      this.shieldBubbleMat.opacity = Math.pow(t, 0.75) * 0.72 * shimmer;
      if (this.shieldBubbleTimer <= 0) {
        this.shieldBubbleMesh.visible = false;
      }
    }

    // 2. Animate shattering shield breach hex shards
    let maxShardT = 0;
    for (const s of this.shards) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
        continue;
      }
      const t = s.life / s.maxLife;
      if (t > maxShardT) maxShardT = t;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.rotVel.x * dt;
      s.mesh.rotation.y += s.rotVel.y * dt;
      s.mesh.rotation.z += s.rotVel.z * dt;
    }
    if (maxShardT > 0) {
      this.shardMat.opacity = maxShardT * 0.95;
    }

    // 3. Update physical 3D Shield & Hull LED strips beside telemetry display
    if (this.shieldLedMesh && this.shieldLedMat) {
      const sClamped = THREE.MathUtils.clamp(state.shields01, 0, 1);
      this.shieldLedMesh.scale.y = Math.max(0.02, sClamped);
      const flash = state.shields01 <= 0 && Math.sin(performance.now() * 0.015) > 0;
      this.shieldLedMat.color.setHex(
        state.shields01 <= 0 ? (flash ? 0xff3b30 : 0x441010) : state.shields01 < 0.35 ? 0xffa526 : 0x38e8ff,
      );
    }
    if (this.hullLedMesh && this.hullLedMat) {
      const hClamped = THREE.MathUtils.clamp(state.hull01, 0, 1);
      this.hullLedMesh.scale.y = Math.max(0.02, hClamped);
      this.hullLedMat.color.setHex(
        state.hull01 > 0.5 ? 0x48ff7c : state.hull01 > 0.25 ? 0xffbe38 : 0xff3b30,
      );
    }

    // 4. Refresh cockpit canvas textures (~20 Hz)
    this.radarSweepAngle = (this.radarSweepAngle + dt * 2.2) % (Math.PI * 2);
    this.refreshTimer += dt;
    if (this.refreshTimer >= 0.05) {
      this.refreshTimer = 0;
      this.redrawRadar(blips);
      this.redrawTelemetry(state, sFoilsOpen);
    }
  }

  private createHexShieldTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = 'rgba(20, 120, 220, 0.22)';
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = 'rgba(180, 245, 255, 0.95)';
    ctx.lineWidth = 3;

    const r = 24;
    const dx = r * 1.5;
    const dy = r * Math.sqrt(3);

    for (let col = -1; col < 10; col++) {
      for (let row = -1; row < 10; row++) {
        const cx = col * dx;
        const cy = row * dy + (col % 2 === 0 ? 0 : dy * 0.5);
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const ang = (k / 6) * Math.PI * 2;
          const x = cx + Math.cos(ang) * r;
          const y = cy + Math.sin(ang) * r;
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private redrawRadar(blips: RadarBlip[]): void {
    const ctx = this.radarCtx;
    const cx = 128;
    const cy = 128;
    const r = 112;

    ctx.fillStyle = this.palette.radarBg;
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = this.palette.radarGrid;
    ctx.lineWidth = 2;
    for (const frac of [0.33, 0.66, 1.0]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx, cy + r);
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.radarSweepAngle);
    const grad = ctx.createLinearGradient(0, 0, r, 0);
    grad.addColorStop(0, this.palette.radarSweep);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r, -0.45, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    for (const b of blips) {
      const bx = cx + THREE.MathUtils.clamp(b.dx, -0.96, 0.96) * r;
      const by = cy - THREE.MathUtils.clamp(b.dz, -0.96, 0.96) * r;
      if (b.kind === 'objective') {
        // Pulsing gold diamond for Thermal Exhaust Port!
        ctx.fillStyle = '#ffe038';
        ctx.beginPath();
        ctx.moveTo(bx, by - 8);
        ctx.lineTo(bx + 7, by);
        ctx.lineTo(bx, by + 8);
        ctx.lineTo(bx - 7, by);
        ctx.closePath();
        ctx.fill();
      } else if (b.kind === 'enemy' || b.kind === 'drone') {
        ctx.fillStyle = '#ff3d30';
        ctx.beginPath();
        ctx.arc(bx, by, 5.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (b.kind === 'ally') {
        ctx.fillStyle = '#38d9ff';
        ctx.beginPath();
        ctx.moveTo(bx, by - 5.5);
        ctx.lineTo(bx - 4.5, by + 4.5);
        ctx.lineTo(bx + 4.5, by + 4.5);
        ctx.closePath();
        ctx.fill();
      } else if (b.kind === 'turret') {
        ctx.fillStyle = '#ff9824';
        ctx.fillRect(bx - 3.5, by - 3.5, 7, 7);
      } else if (b.kind === 'ring') {
        ctx.strokeStyle = '#3ef0ff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(bx, by, 5.5, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(185, 220, 200, 0.5)';
        ctx.beginPath();
        ctx.arc(bx, by, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 8);
    ctx.lineTo(cx - 6, cy + 6);
    ctx.lineTo(cx + 6, cy + 6);
    ctx.closePath();
    ctx.fill();

    this.radarTex.needsUpdate = true;
  }

  private redrawTelemetry(state: CockpitUpdateState, sFoilsOpen: boolean): void {
    const ctx = this.hudCtx;
    const W = 384;
    const H = 192;

    ctx.fillStyle = '#06101f';
    ctx.fillRect(0, 0, W, H);

    const shieldsDown = state.shields01 <= 0.001;
    const blinkWarn = shieldsDown && Math.sin(performance.now() * 0.015) > 0;

    ctx.strokeStyle = state.hyperspaceActive
      ? '#70eeff'
      : blinkWarn
        ? '#ff3b30'
        : state.boosting
          ? '#38d9ff'
          : this.palette.borderHex;
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, W - 8, H - 8);

    // Top row: Score, Speed & Mode
    ctx.fillStyle = '#9cc0f0';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('SCORE', 16, 26);
    ctx.fillText('SPD', 146, 26);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px monospace';
    ctx.fillText(String(state.score).padStart(4, '0'), 16, 54);
    ctx.fillText(String(Math.round(state.speed)), 146, 54);

    ctx.fillStyle = state.hyperspaceActive
      ? '#70eeff'
      : state.objectiveText
        ? '#ffe048'
        : state.boosting
          ? '#38d9ff'
          : this.palette.accentHex;
    ctx.font = 'bold 14px monospace';
    const modeStr = state.hyperspaceActive
      ? 'HYPERSPACE!'
      : state.objectiveText
        ? state.objectiveText.slice(0, 22)
        : this.palette.modeLabel(state, sFoilsOpen);
    ctx.fillText(modeStr, 198, 46);

    // BOLD, HIGH-CONTRAST SHIELD BAR (Full width, tall, unmistakable in VR!)
    const barX = 16;
    const barW = W - 32;
    const shdPct = Math.round(THREE.MathUtils.clamp(state.shields01, 0, 1) * 100);
    ctx.fillStyle = '#0f2238';
    ctx.fillRect(barX, 68, barW, 28);
    ctx.fillStyle = shieldsDown ? '#551818' : state.shields01 < 0.35 ? '#ff9f24' : '#26dcff';
    ctx.fillRect(barX, 68, Math.round(barW * THREE.MathUtils.clamp(state.shields01, 0, 1)), 28);
    ctx.strokeStyle = shieldsDown ? '#ff4438' : '#7aeaff';
    ctx.lineWidth = 2;
    ctx.strokeRect(barX, 68, barW, 28);

    ctx.fillStyle = shieldsDown ? '#ff8078' : shdPct > 45 ? '#031622' : '#ffffff';
    ctx.font = 'bold 18px monospace';
    ctx.fillText(
      shieldsDown ? 'SHIELD BREACHED — RECHARGING' : `SHIELDS   ${shdPct}%`,
      barX + 10,
      88,
    );

    // BOLD, HIGH-CONTRAST HULL BAR!
    const hullPct = Math.round(THREE.MathUtils.clamp(state.hull01, 0, 1) * 100);
    ctx.fillStyle = '#0f2238';
    ctx.fillRect(barX, 106, barW, 28);
    ctx.fillStyle = state.hull01 > 0.5 ? '#3cff74' : state.hull01 > 0.25 ? '#ffbe32' : '#ff3830';
    ctx.fillRect(barX, 106, Math.round(barW * THREE.MathUtils.clamp(state.hull01, 0, 1)), 28);
    ctx.strokeStyle = '#90ffb0';
    ctx.lineWidth = 2;
    ctx.strokeRect(barX, 106, barW, 28);

    ctx.fillStyle = hullPct > 45 ? '#031c0b' : '#ffffff';
    ctx.font = 'bold 18px monospace';
    ctx.fillText(`HULL      ${hullPct}%`, barX + 10, 126);

    // Bottom row: AFTERBURNER BOOST (left half) + PROTON TORPEDO (right half)!
    const halfW = (barW - 10) * 0.5;
    const boostPct = Math.round(THREE.MathUtils.clamp(state.boostEnergy01, 0, 1) * 100);
    const boostCooling = state.boostOverheated;

    ctx.fillStyle = '#12243d';
    ctx.fillRect(barX, 146, halfW, 30);
    ctx.fillStyle = boostCooling
      ? '#ff8c24'
      : state.boosting
        ? '#58f2ff'
        : '#ffaa2b';
    ctx.fillRect(barX, 146, Math.round(halfW * THREE.MathUtils.clamp(state.boostEnergy01, 0, 1)), 30);
    ctx.strokeStyle = boostCooling ? '#ff5a36' : '#ffd078';
    ctx.lineWidth = 2;
    ctx.strokeRect(barX, 146, halfW, 30);

    ctx.fillStyle = boostPct > 52 && !boostCooling ? '#1c0f00' : '#ffffff';
    ctx.font = 'bold 15px monospace';
    ctx.fillText(
      boostCooling ? `COOL ${boostPct}%` : `BOOST ${boostPct}%`,
      barX + 8,
      166,
    );

    // Right half: Proton Torpedo Cooldown
    const torpX = barX + halfW + 10;
    const ready = state.torpedoReady01 >= 1;
    ctx.fillStyle = '#12243d';
    ctx.fillRect(torpX, 146, halfW, 30);
    ctx.fillStyle = ready ? '#38e8ff' : '#346db8';
    ctx.fillRect(torpX, 146, Math.round(halfW * THREE.MathUtils.clamp(state.torpedoReady01, 0, 1)), 30);
    ctx.strokeStyle = ready ? '#9bf5ff' : '#4a89d6';
    ctx.lineWidth = 2;
    ctx.strokeRect(torpX, 146, halfW, 30);

    ctx.fillStyle = ready ? '#041a26' : '#e6f4ff';
    ctx.font = 'bold 15px monospace';
    ctx.fillText(
      ready ? 'TORP READY' : `TORP: ${Math.ceil(state.torpedoCooldownRemaining)}s`,
      torpX + 8,
      166,
    );

    this.hudTex.needsUpdate = true;
  }
}
