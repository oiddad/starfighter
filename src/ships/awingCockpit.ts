import * as THREE from 'three';
import {
  StudBatcher,
  addBrick,
  createGlowStudButton,
  createPlasticMaterial,
  createTranslucentGlowMaterial,
} from '../brick/brickBuilder.js';
import {
  CockpitUpdateState,
  RadarBlip,
  ShipTheme,
  StarfighterCockpit,
} from '../config/themes.js';
import { CockpitHudHelper } from './cockpitHudHelper.js';

/**
 * Sleek LEGO Brick-Built RZ-1 A-Wing Interceptor VR Cockpit!
 * Features an ultra-wide panoramic bubble canopy (maximum open VR visibility!),
 * pointed wedge brick nose, and rapid-fire twin side-mounted laser cannons!
 */
export class AWingCockpit implements StarfighterCockpit {
  public readonly shipId = 'awing' as const;
  public readonly root = new THREE.Group();
  public readonly cannonCount = 2;
  public sFoilsOpen = true;

  private matPrimary: THREE.MeshStandardMaterial;
  private matSecondary: THREE.MeshStandardMaterial;
  private matAccent: THREE.MeshStandardMaterial;
  private matDarkFrame: THREE.MeshStandardMaterial;
  private matLaserTip: THREE.MeshStandardMaterial;

  private hud: CockpitHudHelper;
  private baseLaserColor: number;

  private stickPivot = new THREE.Group();
  private throttlePivot = new THREE.Group();
  private muzzleAnchors: THREE.Object3D[] = [];
  private muzzleFlashMeshes: THREE.Mesh[] = [];
  private muzzleFlashTimers = [0, 0];
  private torpedoAnchor = new THREE.Object3D();

  private indicatorLights: {
    cyanLeft: THREE.MeshStandardMaterial;
    redLeft: THREE.MeshStandardMaterial;
    blueRight: THREE.MeshStandardMaterial;
    yellowRight: THREE.MeshStandardMaterial;
  };

  constructor(initialTheme: ShipTheme) {
    this.baseLaserColor = initialTheme.laserColor;
    this.matPrimary = createPlasticMaterial(initialTheme.primary, { roughness: 0.2, metalness: 0.08 });
    this.matSecondary = createPlasticMaterial(initialTheme.secondary, { roughness: 0.2, metalness: 0.06 });
    this.matAccent = createPlasticMaterial(initialTheme.accent, { roughness: 0.22, metalness: 0.1 });
    this.matDarkFrame = createPlasticMaterial(initialTheme.darkFrame, { roughness: 0.28, metalness: 0.14 });
    this.matLaserTip = createTranslucentGlowMaterial(initialTheme.laserColor, 1.6);

    this.hud = new CockpitHudHelper(
      {
        radarBg: '#06192b',
        radarGrid: 'rgba(64, 210, 255, 0.36)',
        radarSweep: 'rgba(64, 225, 255, 0.45)',
        borderHex: '#38d9ff',
        accentHex: '#50e8ff',
        modeLabel: (st) => (st.boosting ? 'AFTERBURNER MAX!' : 'INTERCEPTOR MODE'),
      },
      initialTheme.laserColor,
    );

    this.root.add(this.hud.reticleGroup);
    this.root.add(this.hud.shieldFxGroup);

    const batcher = new StudBatcher();
    this.indicatorLights = this.buildAWingInterior(batcher);
    this.buildBubbleCanopyAndWedgeNose(batcher);
    this.buildSideCannons(batcher);
    batcher.bakeInto(this.root);

    const dashLight = new THREE.PointLight(0x66ddff, 0.85, 2.2);
    dashLight.position.set(0, -0.1, -0.5);
    this.root.add(dashLight);
  }

  public applyTheme(theme: ShipTheme): void {
    this.baseLaserColor = theme.laserColor;
    this.matPrimary.color.setHex(theme.primary);
    this.matSecondary.color.setHex(theme.secondary);
    this.matAccent.color.setHex(theme.accent);
    this.matDarkFrame.color.setHex(theme.darkFrame);
    this.matLaserTip.color.setHex(theme.laserColor);
    this.matLaserTip.emissive.setHex(theme.laserColor);
    this.hud.setReticleColor(theme.laserColor);
  }

  public toggleSFoils(): boolean {
    return true;
  }

  public triggerDroidExcitement(): void {
    // Compact A-Wing has no droid socket
  }

  public triggerShieldFlash(colorHex?: number): void {
    this.hud.triggerShieldFlash(colorHex ?? 0x38e8ff);
  }

  public triggerShieldBreach(): void {
    this.hud.triggerShieldBreach();
  }

  public triggerShieldOnline(): void {
    this.hud.triggerShieldOnline();
  }

  public getLaserMuzzleWorldPosition(cannonIndex: number, out: THREE.Vector3): THREE.Vector3 {
    const anchor = this.muzzleAnchors[cannonIndex % this.muzzleAnchors.length];
    anchor.getWorldPosition(out);
    return out;
  }

  public getTorpedoMuzzleWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.torpedoAnchor.getWorldPosition(out);
    return out;
  }

  public flashMuzzle(cannonIndex: number): void {
    const idx = cannonIndex % this.muzzleFlashTimers.length;
    this.muzzleFlashTimers[idx] = 0.08;
    this.muzzleFlashMeshes[idx].visible = true;
  }

  public setReticleLocked(locked: boolean): void {
    this.hud.setReticleLocked(locked, this.baseLaserColor);
  }

  public update(dt: number, state: CockpitUpdateState, radarBlips: RadarBlip[]): void {
    this.stickPivot.rotation.x = THREE.MathUtils.lerp(
      this.stickPivot.rotation.x,
      -state.pitch * 0.36,
      Math.min(1, dt * 14),
    );
    this.stickPivot.rotation.z = THREE.MathUtils.lerp(
      this.stickPivot.rotation.z,
      -state.roll * 0.4,
      Math.min(1, dt * 14),
    );

    const targetThrottleAngle = THREE.MathUtils.lerp(0.35, -0.48, state.throttle01);
    this.throttlePivot.rotation.x = THREE.MathUtils.lerp(
      this.throttlePivot.rotation.x,
      targetThrottleAngle,
      Math.min(1, dt * 9),
    );

    const pulse = 0.85 + 0.3 * Math.sin(performance.now() * 0.008);
    this.indicatorLights.cyanLeft.emissiveIntensity = state.boosting ? 2.8 : 1.3 * pulse;
    this.indicatorLights.redLeft.emissiveIntensity = state.firing ? 2.6 : 0.6;
    this.indicatorLights.blueRight.emissiveIntensity =
      state.torpedoReady01 >= 1 ? 2.2 * pulse : 0.25 + state.torpedoReady01 * 0.6;
    this.indicatorLights.yellowRight.emissiveIntensity = 0.6 + state.throttle01 * 1.5;

    for (let i = 0; i < this.muzzleFlashTimers.length; i++) {
      if (this.muzzleFlashTimers[i] > 0) {
        this.muzzleFlashTimers[i] -= dt;
        const sc = 0.7 + (this.muzzleFlashTimers[i] / 0.08) * 0.9;
        this.muzzleFlashMeshes[i].scale.setScalar(sc);
        if (this.muzzleFlashTimers[i] <= 0) this.muzzleFlashMeshes[i].visible = false;
      }
    }

    this.hud.update(dt, state, true, radarBlips);
  }

  private buildAWingInterior(batcher: StudBatcher) {
    const matMid = createPlasticMaterial(0x5d6778, { roughness: 0.26, metalness: 0.1 });
    const matBlack = createPlasticMaterial(0x191d26, { roughness: 0.22, metalness: 0.1 });

    // Compact sporty cockpit tub with sleek red/white studded side sills
    addBrick(this.root, null, 0, -0.64, -0.3, 0.96, 0.08, 1.35, this.matDarkFrame);
    addBrick(this.root, batcher, -0.48, -0.32, -0.32, 0.14, 0.2, 1.15, this.matPrimary, { studs: true });
    addBrick(this.root, batcher, 0.48, -0.32, -0.32, 0.14, 0.2, 1.15, this.matPrimary, { studs: true });
    addBrick(this.root, batcher, -0.62, -0.25, -0.38, 0.14, 0.14, 1.25, this.matSecondary, { studs: true });
    addBrick(this.root, batcher, 0.62, -0.25, -0.38, 0.14, 0.14, 1.25, this.matSecondary, { studs: true });

    // Low-profile sporty dashboard (keeps the bubble canopy view ultra-open!)
    const dashGroup = new THREE.Group();
    dashGroup.position.set(0, -0.35, -0.76);
    this.root.add(dashGroup);

    const panelFace = new THREE.Group();
    panelFace.rotation.x = -0.35;
    dashGroup.add(panelFace);

    addBrick(panelFace, null, 0, 0, -0.04, 0.78, 0.24, 0.1, matMid);
    addBrick(panelFace, null, 0, -0.1, 0.02, 0.82, 0.055, 0.12, this.matDarkFrame);

    // Center Cyan Radar Screen
    addBrick(panelFace, null, 0, 0.01, 0.016, 0.21, 0.19, 0.024, matBlack);
    const radarScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.18, 0.165),
      new THREE.MeshBasicMaterial({ map: this.hud.radarTex }),
    );
    radarScreen.position.set(0, 0.01, 0.032);
    panelFace.add(radarScreen);

    // Sleek unobstructed floating telemetry tile + physical glowing 3D Shield & Hull LED bars!
    const telemetry = this.hud.createTelemetryDisplayAssembly(0.35, 0.175);
    telemetry.position.set(0, -0.16, -0.75);
    telemetry.rotation.x = -0.2;
    this.root.add(telemetry);

    // Translucent neon LEGO studs
    const placeStud = (color: number, x: number, y: number) => {
      const btn = createGlowStudButton(color, 0.027);
      btn.group.position.set(x, y, 0.014);
      btn.group.rotation.x = Math.PI * 0.5;
      panelFace.add(btn.group);
      return btn.material;
    };

    const cyanLeft = placeStud(0x38e8ff, -0.245, 0.03);
    const redLeft = placeStud(0xff3838, -0.165, 0.03);
    const blueRight = placeStud(0x38e8ff, 0.165, 0.03);
    const yellowRight = placeStud(0xffe033, 0.245, 0.03);

    // Sporty Center Flight Stick
    this.stickPivot.position.set(0, -0.56, -0.54);
    this.root.add(this.stickPivot);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.18, 12), matMid);
    shaft.position.y = 0.1;
    this.stickPivot.add(shaft);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.025, 0.09, 14), matBlack);
    grip.position.y = 0.21;
    this.stickPivot.add(grip);

    // Left Throttle
    this.throttlePivot.position.set(-0.27, -0.49, -0.56);
    this.root.add(this.throttlePivot);
    addBrick(this.throttlePivot, null, 0, 0.07, 0, 0.024, 0.14, 0.03, this.matDarkFrame);
    addBrick(this.throttlePivot, null, 0, 0.14, 0, 0.1, 0.036, 0.048, this.matPrimary);

    return { cyanLeft, redLeft, blueRight, yellowRight };
  }

  private buildBubbleCanopyAndWedgeNose(batcher: StudBatcher): void {
    // Minimal sleek arched bubble canopy frame — wide open panoramic VR sightlines!
    const arch = new THREE.Mesh(
      new THREE.TorusGeometry(0.54, 0.038, 10, 20, Math.PI),
      this.matDarkFrame,
    );
    arch.position.set(0, -0.05, 0.35);
    this.root.add(arch);

    // Sleek low side canopy rails
    addBrick(this.root, null, -0.54, -0.16, -0.25, 0.045, 0.045, 1.28, this.matDarkFrame);
    addBrick(this.root, null, 0.54, -0.16, -0.25, 0.045, 0.045, 1.28, this.matDarkFrame);

    // Iconic compact wedge-shaped LEGO A-Wing nose! (White center + bold Primary side cheeks!)
    const yBase = -0.29;
    addBrick(this.root, batcher, 0, yBase + 0.02, -1.25, 0.62, 0.18, 0.72, this.matSecondary, {
      studs: true,
      studPitch: 0.12,
      studScale: 1.2,
    });
    addBrick(this.root, batcher, -0.56, yBase, -1.15, 0.46, 0.18, 1.05, this.matPrimary, {
      studs: true,
      studPitch: 0.13,
      studScale: 1.25,
    });
    addBrick(this.root, batcher, 0.56, yBase, -1.15, 0.46, 0.18, 1.05, this.matPrimary, {
      studs: true,
      studPitch: 0.13,
      studScale: 1.25,
    });

    // Tapered sleek front wedge tip with gold/accent racing stripe!
    addBrick(this.root, batcher, 0, yBase - 0.01, -1.96, 0.88, 0.16, 0.72, this.matSecondary, {
      studs: true,
      studPitch: 0.12,
      studScale: 1.2,
    });
    addBrick(this.root, null, 0, yBase + 0.08, -1.96, 0.22, 0.02, 0.68, this.matAccent);
    addBrick(this.root, batcher, 0, yBase - 0.03, -2.58, 0.54, 0.13, 0.56, this.matPrimary, {
      studs: true,
      studPitch: 0.12,
      studScale: 1.15,
    });

    // Twin angled rear tail fins visible if you glance over your shoulders!
    for (const side of [-1, 1]) {
      addBrick(this.root, null, side * 0.85, 0.18, 1.1, 0.08, 0.85, 0.95, this.matPrimary, {
        rotZ: -side * 0.24,
      });
    }

    this.torpedoAnchor.position.set(0, -0.42, -2.5);
    this.root.add(this.torpedoAnchor);
  }

  private buildSideCannons(batcher: StudBatcher): void {
    // Sleek twin side-pod rapid-fire A-Wing cannons right beside your cockpit!
    const barrelMat = createPlasticMaterial(0xcbd3e0, { roughness: 0.24, metalness: 0.18 });
    for (const side of [-1, 1]) {
      const cx = side * 1.04;
      const cy = -0.22;

      // Side cannon turret housing
      addBrick(this.root, batcher, cx, cy, -0.65, 0.28, 0.24, 0.65, this.matPrimary, {
        studs: true,
        studPitch: 0.12,
        studScale: 1.15,
      });

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, 1.55, 10), barrelMat);
      barrel.rotation.x = Math.PI * 0.5;
      barrel.position.set(cx, cy, -1.7);
      this.root.add(barrel);

      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.15, 10), this.matLaserTip);
      tip.rotation.x = -Math.PI * 0.5;
      tip.position.set(cx, cy, -2.52);
      this.root.add(tip);

      const anchor = new THREE.Object3D();
      anchor.position.set(cx, cy, -2.62);
      this.root.add(anchor);
      this.muzzleAnchors.push(anchor);

      const flash = new THREE.Mesh(
        new THREE.SphereGeometry(0.15, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0xffe499, transparent: true, opacity: 0.92 }),
      );
      flash.position.copy(anchor.position);
      flash.visible = false;
      this.root.add(flash);
      this.muzzleFlashMeshes.push(flash);
    }
  }
}
