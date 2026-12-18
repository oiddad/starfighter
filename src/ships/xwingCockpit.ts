import * as THREE from 'three';
import {
  STUD_UNIT,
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

export class XWingCockpit implements StarfighterCockpit {
  public readonly shipId = 'xwing' as const;
  public readonly root = new THREE.Group();
  public readonly cannonCount = 4;

  // Dynamic themeable materials (updating these recolors the entire brick ship instantly!)
  private matPrimary: THREE.MeshStandardMaterial;
  private matSecondary: THREE.MeshStandardMaterial;
  private matAccent: THREE.MeshStandardMaterial;
  private matDarkFrame: THREE.MeshStandardMaterial;
  private matLaserTip: THREE.MeshStandardMaterial;
  private matDroidBody: THREE.MeshStandardMaterial;
  private matDroidTrim: THREE.MeshStandardMaterial;

  private hud: CockpitHudHelper;
  private baseLaserColor: number;

  // Animated cockpit controls
  private flightStickPivot = new THREE.Group();
  private throttlePivot = new THREE.Group();
  private sfoilLeverPivot = new THREE.Group();

  // Translucent neon indicator stud lights
  private indicatorLights: {
    greenLeft: THREE.MeshStandardMaterial;
    redLeft: THREE.MeshStandardMaterial;
    amberLeft: THREE.MeshStandardMaterial;
    redRight: THREE.MeshStandardMaterial;
    yellowRight: THREE.MeshStandardMaterial;
    blueRight: THREE.MeshStandardMaterial;
    greenRight: THREE.MeshStandardMaterial;
  };

  // Wing pivots (0: top-left, 1: bottom-left, 2: top-right, 3: bottom-right)
  private wingPivots: THREE.Group[] = [];
  private muzzleAnchors: THREE.Object3D[] = [];
  private muzzleFlashMeshes: THREE.Mesh[] = [];
  private muzzleFlashTimers = [0, 0, 0, 0];
  private torpedoAnchor = new THREE.Object3D();

  // Astromech droid behind the pilot
  private droidHeadPivot = new THREE.Group();
  private droidTargetYaw = 0;
  private droidNextLookTime = 1.5;

  // S-Foil state — starts CLOSED (Cruise) so pilots lock S-Foils into Attack Position!
  public sFoilsOpen = false;
  private sFoilProgress = 0; // 1 = open (X attack), 0 = closed (cruise)

  constructor(initialTheme: ShipTheme) {
    this.baseLaserColor = initialTheme.laserColor;
    this.matPrimary = createPlasticMaterial(initialTheme.primary, { roughness: 0.22, metalness: 0.06 });
    this.matSecondary = createPlasticMaterial(initialTheme.secondary, { roughness: 0.22, metalness: 0.05 });
    this.matAccent = createPlasticMaterial(initialTheme.accent, { roughness: 0.22, metalness: 0.08 });
    this.matDarkFrame = createPlasticMaterial(initialTheme.darkFrame, { roughness: 0.3, metalness: 0.14 });
    this.matLaserTip = createTranslucentGlowMaterial(initialTheme.laserColor, 1.5);
    this.matDroidBody = createPlasticMaterial(initialTheme.droidBody, { roughness: 0.2, metalness: 0.08 });
    this.matDroidTrim = createPlasticMaterial(initialTheme.droidTrim, { roughness: 0.22, metalness: 0.12 });

    this.hud = new CockpitHudHelper(
      {
        radarBg: '#062618',
        radarGrid: 'rgba(54, 255, 130, 0.35)',
        radarSweep: 'rgba(60, 255, 140, 0.45)',
        borderHex: '#ff8c2e',
        accentHex: '#50ff8a',
        modeLabel: (st, open) =>
          st.boosting ? 'HYPER BOOST!' : open ? 'S-FOILS: ATTACK' : 'S-FOILS: CRUISE',
      },
      initialTheme.laserColor,
    );

    this.root.add(this.hud.reticleGroup);
    this.root.add(this.hud.shieldFxGroup);

    const hullBatcher = new StudBatcher();
    this.indicatorLights = this.buildCockpitInterior(hullBatcher);
    this.buildCanopyFrame(hullBatcher);
    this.buildNoseCone(hullBatcher);
    this.buildAstromechDroid();
    hullBatcher.bakeInto(this.root);

    this.buildSFoilWings();

    const dashLight = new THREE.PointLight(0x88ccff, 0.85, 2.2);
    dashLight.position.set(0, -0.1, -0.55);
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
    this.matDroidBody.color.setHex(theme.droidBody);
    this.matDroidTrim.color.setHex(theme.droidTrim);
    this.hud.setReticleColor(theme.laserColor);
  }

  public toggleSFoils(): boolean {
    this.sFoilsOpen = !this.sFoilsOpen;
    this.triggerDroidExcitement();
    return this.sFoilsOpen;
  }

  public triggerDroidExcitement(): void {
    this.droidTargetYaw = (Math.random() - 0.5) * 2.2;
    this.droidNextLookTime = 0.6;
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

  public getLaserMuzzleWorldPosition(wingIndex: number, out: THREE.Vector3): THREE.Vector3 {
    const anchor = this.muzzleAnchors[wingIndex % this.muzzleAnchors.length];
    anchor.getWorldPosition(out);
    return out;
  }

  public getTorpedoMuzzleWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.torpedoAnchor.getWorldPosition(out);
    return out;
  }

  public flashMuzzle(wingIndex: number): void {
    const idx = wingIndex % this.muzzleFlashTimers.length;
    this.muzzleFlashTimers[idx] = 0.09;
    this.muzzleFlashMeshes[idx].visible = true;
  }

  public setReticleLocked(locked: boolean): void {
    this.hud.setReticleLocked(locked, this.baseLaserColor);
  }

  public update(dt: number, state: CockpitUpdateState, radarBlips: RadarBlip[]): void {
    // 1. Animate S-foils smoothly into Attack (X) or Cruise (flat) position
    const targetProgress = this.sFoilsOpen ? 1 : 0;
    this.sFoilProgress += (targetProgress - this.sFoilProgress) * Math.min(1, dt * 5.5);
    const maxAngle = THREE.MathUtils.degToRad(14.5);
    const angle = this.sFoilProgress * maxAngle;

    this.wingPivots[0].rotation.z = -angle;
    this.wingPivots[1].rotation.z = angle;
    this.wingPivots[2].rotation.z = angle;
    this.wingPivots[3].rotation.z = -angle;

    // 2. Animate cockpit flight stick, throttle lever, and S-foil lever
    this.flightStickPivot.rotation.x = THREE.MathUtils.lerp(
      this.flightStickPivot.rotation.x,
      -state.pitch * 0.34,
      Math.min(1, dt * 12),
    );
    this.flightStickPivot.rotation.z = THREE.MathUtils.lerp(
      this.flightStickPivot.rotation.z,
      -state.roll * 0.38,
      Math.min(1, dt * 12),
    );

    const targetThrottleAngle = THREE.MathUtils.lerp(0.35, -0.45, state.throttle01);
    this.throttlePivot.rotation.x = THREE.MathUtils.lerp(
      this.throttlePivot.rotation.x,
      targetThrottleAngle,
      Math.min(1, dt * 8),
    );

    const targetLeverAngle = this.sFoilsOpen ? -0.35 : 0.35;
    this.sfoilLeverPivot.rotation.x = THREE.MathUtils.lerp(
      this.sfoilLeverPivot.rotation.x,
      targetLeverAngle,
      Math.min(1, dt * 8),
    );

    // 3. Animate glowing translucent dashboard indicator studs
    const pulse = 0.85 + 0.3 * Math.sin(performance.now() * 0.006);
    this.indicatorLights.greenLeft.emissiveIntensity = this.sFoilsOpen ? 1.55 * pulse : 0.4;
    this.indicatorLights.redLeft.emissiveIntensity = state.firing ? 2.6 : 0.55;
    this.indicatorLights.amberLeft.emissiveIntensity = 0.5 + state.throttle01 * 1.6;
    this.indicatorLights.redRight.emissiveIntensity = state.firing ? 2.6 : 0.55;
    this.indicatorLights.yellowRight.emissiveIntensity = this.sFoilsOpen ? 1.4 : 0.5;
    this.indicatorLights.blueRight.emissiveIntensity =
      state.torpedoReady01 >= 1 ? 2.1 * pulse : 0.22 + state.torpedoReady01 * 0.6;
    this.indicatorLights.greenRight.emissiveIntensity = state.boosting ? 2.5 : 1.1 * pulse;

    // 4. Update laser muzzle flashes
    for (let i = 0; i < this.muzzleFlashTimers.length; i++) {
      if (this.muzzleFlashTimers[i] > 0) {
        this.muzzleFlashTimers[i] -= dt;
        const scale = 0.7 + (this.muzzleFlashTimers[i] / 0.09) * 0.9;
        this.muzzleFlashMeshes[i].scale.setScalar(scale);
        if (this.muzzleFlashTimers[i] <= 0) {
          this.muzzleFlashMeshes[i].visible = false;
        }
      }
    }

    // 5. Animate astromech droid head behind the cockpit
    this.droidNextLookTime -= dt;
    if (this.droidNextLookTime <= 0) {
      this.droidTargetYaw = (Math.random() - 0.5) * 1.9;
      this.droidNextLookTime = 2.0 + Math.random() * 3.5;
    }
    this.droidHeadPivot.rotation.y = THREE.MathUtils.lerp(
      this.droidHeadPivot.rotation.y,
      this.droidTargetYaw,
      Math.min(1, dt * 3.2),
    );

    // 6. Update shared cockpit radar, telemetry (with Shields & Hull!), reticle & shield flash
    this.hud.update(dt, state, this.sFoilsOpen, radarBlips);
  }

  private buildCockpitInterior(batcher: StudBatcher) {
    const matMidGrey = createPlasticMaterial(0x636c7a, { roughness: 0.26, metalness: 0.1 });
    const matLightGrey = createPlasticMaterial(0x9ca6b5, { roughness: 0.25, metalness: 0.08 });
    const matBlack = createPlasticMaterial(0x1b1f27, { roughness: 0.22, metalness: 0.1 });

    addBrick(this.root, null, 0, -0.66, -0.35, 1.05, 0.08, 1.45, this.matDarkFrame);
    addBrick(this.root, batcher, -0.52, -0.34, -0.38, 0.16, 0.22, 1.15, this.matPrimary, { studs: true });
    addBrick(this.root, batcher, 0.52, -0.34, -0.38, 0.16, 0.22, 1.15, this.matPrimary, { studs: true });
    addBrick(this.root, batcher, -0.64, -0.26, -0.45, 0.14, 0.16, 1.25, this.matSecondary, { studs: true });
    addBrick(this.root, batcher, 0.64, -0.26, -0.45, 0.14, 0.16, 1.25, this.matSecondary, { studs: true });

    const dashGroup = new THREE.Group();
    dashGroup.position.set(0, -0.33, -0.78);
    this.root.add(dashGroup);

    // Smooth center brow + studded outer shoulders (zero studs blocking displays!)
    addBrick(this.root, null, 0, -0.21, -0.86, 0.88, 0.05, 0.22, this.matDarkFrame);
    addBrick(this.root, batcher, -0.34, -0.175, -0.92, 0.22, 0.04, 0.14, this.matPrimary, {
      studs: true,
      studPitch: 0.08,
      studScale: 0.9,
    });
    addBrick(this.root, batcher, 0.34, -0.175, -0.92, 0.22, 0.04, 0.14, this.matPrimary, {
      studs: true,
      studPitch: 0.08,
      studScale: 0.9,
    });

    const panelFace = new THREE.Group();
    panelFace.position.set(0, -0.02, 0.06);
    panelFace.rotation.x = -0.32;
    dashGroup.add(panelFace);

    addBrick(panelFace, null, 0, 0, -0.04, 0.84, 0.26, 0.1, matMidGrey);
    addBrick(panelFace, null, 0, -0.11, 0.02, 0.88, 0.06, 0.14, this.matDarkFrame);

    // Center Green Radar Screen
    addBrick(panelFace, null, 0, 0.01, 0.018, 0.22, 0.2, 0.025, this.matDarkFrame);
    const radarScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.185, 0.17),
      new THREE.MeshBasicMaterial({ map: this.hud.radarTex }),
    );
    radarScreen.position.set(0, 0.01, 0.034);
    panelFace.add(radarScreen);

    // Unobstructed Telemetry Screen + physical glowing 3D Shield & Hull LED bars!
    const telemetry = this.hud.createTelemetryDisplayAssembly(0.35, 0.175);
    telemetry.position.set(0, -0.12, -0.76);
    telemetry.rotation.x = -0.18;
    this.root.add(telemetry);

    this.torpedoAnchor.position.set(0, -0.45, -2.8);
    this.root.add(this.torpedoAnchor);

    const placeStud = (color: number, x: number, y: number, r = 0.029) => {
      const btn = createGlowStudButton(color, r);
      btn.group.position.set(x, y, 0.014);
      btn.group.rotation.x = Math.PI * 0.5;
      panelFace.add(btn.group);
      return btn.material;
    };

    const greenLeft = placeStud(0x36ff64, -0.23, 0.04, 0.03);
    const redLeft = placeStud(0xff3838, -0.155, 0.04, 0.03);
    const amberLeft = placeStud(0xff9b1f, -0.295, -0.025, 0.028);

    const redRight = placeStud(0xff3838, 0.155, 0.04, 0.03);
    const yellowRight = placeStud(0xffe033, 0.23, 0.04, 0.03);
    const blueRight = placeStud(0x30a8ff, 0.23, -0.035, 0.028);
    const greenRight = placeStud(0x36ff64, 0.305, -0.035, 0.028);

    addBrick(panelFace, null, -0.19, -0.045, 0.016, 0.11, 0.06, 0.015, matBlack);
    addBrick(panelFace, null, 0.155, -0.045, 0.016, 0.05, 0.055, 0.015, matLightGrey);

    // Center Brick Flight Stick
    this.flightStickPivot.position.set(0, -0.56, -0.56);
    this.root.add(this.flightStickPivot);
    addBrick(this.flightStickPivot, null, 0, 0.02, 0, 0.12, 0.05, 0.12, this.matDarkFrame);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.18, 12), matMidGrey);
    shaft.position.y = 0.12;
    this.flightStickPivot.add(shaft);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.028, 0.095, 14), matBlack);
    grip.position.y = 0.23;
    this.flightStickPivot.add(grip);
    const fireCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.018, 12),
      createTranslucentGlowMaterial(0xff4422, 1.4),
    );
    fireCap.position.y = 0.285;
    this.flightStickPivot.add(fireCap);

    // Left Brick Throttle Lever
    addBrick(this.root, null, -0.28, -0.53, -0.58, 0.13, 0.11, 0.22, matMidGrey);
    this.throttlePivot.position.set(-0.28, -0.49, -0.58);
    this.root.add(this.throttlePivot);
    addBrick(this.throttlePivot, null, 0, 0.07, 0, 0.025, 0.14, 0.03, this.matDarkFrame);
    addBrick(this.throttlePivot, null, 0, 0.14, 0, 0.11, 0.038, 0.05, matBlack);

    // Right Brick S-Foil Lever
    addBrick(this.root, null, 0.28, -0.53, -0.58, 0.13, 0.11, 0.22, matMidGrey);
    this.sfoilLeverPivot.position.set(0.28, -0.49, -0.58);
    this.root.add(this.sfoilLeverPivot);
    addBrick(this.sfoilLeverPivot, null, 0, 0.07, 0, 0.025, 0.14, 0.03, this.matDarkFrame);
    addBrick(this.sfoilLeverPivot, null, 0, 0.14, 0, 0.095, 0.036, 0.048, this.matPrimary);

    return {
      greenLeft,
      redLeft,
      amberLeft,
      redRight,
      yellowRight,
      blueRight,
      greenRight,
    };
  }

  private buildCanopyFrame(batcher: StudBatcher): void {
    const strutMat = this.matDarkFrame;
    const addStrut = (a: THREE.Vector3, b: THREE.Vector3, thickness = 0.055) => {
      const dir = new THREE.Vector3().subVectors(b, a);
      const len = dir.length();
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(thickness, thickness, len), strutMat);
      beam.position.copy(mid);
      beam.lookAt(b);
      this.root.add(beam);
    };

    const frontBL = new THREE.Vector3(-0.46, -0.18, -0.84);
    const frontBR = new THREE.Vector3(0.46, -0.18, -0.84);
    const topFL = new THREE.Vector3(-0.34, 0.42, -0.52);
    const topFR = new THREE.Vector3(0.34, 0.42, -0.52);
    const topRL = new THREE.Vector3(-0.42, 0.46, 0.34);
    const topRR = new THREE.Vector3(0.42, 0.46, 0.34);
    const sideRL = new THREE.Vector3(-0.56, -0.22, 0.25);
    const sideRR = new THREE.Vector3(0.56, -0.22, 0.25);

    addStrut(frontBL, topFL, 0.058);
    addStrut(frontBR, topFR, 0.058);
    addStrut(topFL, topFR, 0.062);
    addStrut(topFL, topRL, 0.052);
    addStrut(topFR, topRR, 0.052);
    addStrut(topRL, topRR, 0.062);
    addStrut(topRL, sideRL, 0.055);
    addStrut(topRR, sideRR, 0.055);

    batcher.addStudGrid(this.matDarkFrame, 0, 0.45, -0.52, 0.62, 0.06, STUD_UNIT, 0.85);
  }

  private buildNoseCone(batcher: StudBatcher): void {
    const yBase = -0.28;
    addBrick(this.root, batcher, 0, yBase + 0.04, -1.25, 0.78, 0.22, 0.7, this.matPrimary, {
      studs: true,
      studPitch: 0.12,
      studScale: 1.25,
    });
    addBrick(this.root, batcher, -0.44, yBase - 0.02, -1.32, 0.18, 0.18, 0.86, this.matSecondary, {
      studs: true,
      studPitch: 0.12,
      studScale: 1.2,
    });
    addBrick(this.root, batcher, 0.44, yBase - 0.02, -1.32, 0.18, 0.18, 0.86, this.matSecondary, {
      studs: true,
      studPitch: 0.12,
      studScale: 1.2,
    });
    addBrick(this.root, batcher, 0, yBase + 0.01, -1.92, 0.64, 0.2, 0.72, this.matPrimary, {
      studs: true,
      studPitch: 0.12,
      studScale: 1.25,
    });
    addBrick(this.root, batcher, 0, yBase - 0.01, -2.65, 0.54, 0.19, 0.78, this.matSecondary, {
      studs: true,
      studPitch: 0.12,
      studScale: 1.25,
    });
    addBrick(this.root, batcher, 0, yBase + 0.095, -2.65, 0.34, 0.03, 0.22, this.matAccent, {
      studs: true,
      studPitch: 0.11,
      studScale: 1.1,
    });
    addBrick(this.root, batcher, 0, yBase - 0.03, -3.42, 0.42, 0.17, 0.8, this.matSecondary, {
      studs: true,
      studPitch: 0.12,
      studScale: 1.2,
    });
    addBrick(this.root, batcher, 0, yBase - 0.05, -4.12, 0.28, 0.14, 0.65, this.matSecondary, {
      studs: true,
      studPitch: 0.11,
      studScale: 1.15,
    });
    addBrick(this.root, null, 0, yBase - 0.06, -4.6, 0.18, 0.11, 0.35, this.matDarkFrame);
  }

  private buildSFoilWings(): void {
    const configs = [
      { side: -1, vertical: 1 },
      { side: -1, vertical: -1 },
      { side: 1, vertical: 1 },
      { side: 1, vertical: -1 },
    ];

    const engineGlowMat = createTranslucentGlowMaterial(0xff6699, 1.8);
    const cannonShaftMat = createPlasticMaterial(0xc8d0dc, { roughness: 0.25, metalness: 0.18 });

    for (const cfg of configs) {
      const pivot = new THREE.Group();
      pivot.position.set(cfg.side * 0.64, -0.22 + cfg.vertical * 0.08, 0.42);
      this.root.add(pivot);
      this.wingPivots.push(pivot);

      const wingBatcher = new StudBatcher();
      const s = cfg.side;

      const turbine = new THREE.Mesh(
        new THREE.CylinderGeometry(0.25, 0.23, 1.18, 16),
        this.matPrimary,
      );
      turbine.rotation.x = Math.PI * 0.5;
      turbine.position.set(s * 0.34, cfg.vertical * 0.09, 0.08);
      pivot.add(turbine);

      const intakeRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.24, 0.035, 10, 18),
        this.matAccent,
      );
      intakeRing.position.set(s * 0.34, cfg.vertical * 0.09, -0.52);
      pivot.add(intakeRing);

      const intakeDark = new THREE.Mesh(
        new THREE.CylinderGeometry(0.21, 0.21, 0.04, 14),
        this.matDarkFrame,
      );
      intakeDark.rotation.x = Math.PI * 0.5;
      intakeDark.position.set(s * 0.34, cfg.vertical * 0.09, -0.5);
      pivot.add(intakeDark);

      const exhaust = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.16, 0.2, 12),
        engineGlowMat,
      );
      exhaust.rotation.x = Math.PI * 0.5;
      exhaust.position.set(s * 0.34, cfg.vertical * 0.09, 0.72);
      pivot.add(exhaust);

      addBrick(pivot, wingBatcher, s * 0.88, 0, 0.02, 0.88, 0.08, 0.9, this.matPrimary, {
        studs: true,
        studPitch: 0.16,
        studScale: 1.4,
      });

      addBrick(pivot, wingBatcher, s * 1.9, 0, -0.04, 1.24, 0.075, 0.76, this.matSecondary, {
        studs: true,
        studPitch: 0.16,
        studScale: 1.4,
      });

      addBrick(pivot, null, s * 1.72, 0.042, -0.04, 0.13, 0.015, 0.72, this.matAccent);
      addBrick(pivot, null, s * 1.94, 0.042, -0.04, 0.13, 0.015, 0.72, this.matAccent);

      const tipX = s * 2.54;
      const tipY = cfg.vertical * 0.06;
      const cannonBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.085, 0.095, 0.95, 12),
        this.matSecondary,
      );
      cannonBase.rotation.x = Math.PI * 0.5;
      cannonBase.position.set(tipX, tipY, -0.35);
      pivot.add(cannonBase);

      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.045, 2.55, 10),
        cannonShaftMat,
      );
      barrel.rotation.x = Math.PI * 0.5;
      barrel.position.set(tipX, tipY, -2.05);
      pivot.add(barrel);

      const muzzleCone = new THREE.Mesh(
        new THREE.ConeGeometry(0.065, 0.18, 12),
        this.matLaserTip,
      );
      muzzleCone.rotation.x = -Math.PI * 0.5;
      muzzleCone.position.set(tipX, tipY, -3.36);
      pivot.add(muzzleCone);

      const anchor = new THREE.Object3D();
      anchor.position.set(tipX, tipY, -3.46);
      pivot.add(anchor);
      this.muzzleAnchors.push(anchor);

      const flash = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0xffdd99, transparent: true, opacity: 0.92 }),
      );
      flash.position.copy(anchor.position);
      flash.visible = false;
      pivot.add(flash);
      this.muzzleFlashMeshes.push(flash);

      wingBatcher.bakeInto(pivot);
    }
  }

  private buildAstromechDroid(): void {
    const socket = new THREE.Group();
    socket.position.set(0, -0.04, 0.88);
    this.root.add(socket);

    addBrick(socket, null, 0, -0.14, 0, 0.58, 0.24, 0.58, this.matPrimary);
    addBrick(socket, null, 0, -0.01, 0, 0.44, 0.06, 0.44, this.matDarkFrame);

    this.droidHeadPivot.position.set(0, 0.04, 0);
    socket.add(this.droidHeadPivot);

    const domeBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.2, 0.14, 16),
      this.matDroidBody,
    );
    domeBase.position.y = 0.07;
    this.droidHeadPivot.add(domeBase);

    const domeCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.19, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
      this.matDroidBody,
    );
    domeCap.position.y = 0.14;
    this.droidHeadPivot.add(domeCap);

    const trimBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.196, 0.196, 0.04, 16),
      this.matDroidTrim,
    );
    trimBand.position.y = 0.045;
    this.droidHeadPivot.add(trimBand);

    const topStud = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.03, 12),
      this.matDroidTrim,
    );
    topStud.position.y = 0.335;
    this.droidHeadPivot.add(topStud);

    const eyePanel = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.04), this.matDroidTrim);
    eyePanel.position.set(0, 0.15, -0.175);
    this.droidHeadPivot.add(eyePanel);

    const eyeLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 0.025, 12),
      createPlasticMaterial(0x11151d, { roughness: 0.1, metalness: 0.4 }),
    );
    eyeLens.rotation.x = Math.PI * 0.5;
    eyeLens.position.set(0, 0.155, -0.195);
    this.droidHeadPivot.add(eyeLens);

    const holoDot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, 0.02, 10),
      createTranslucentGlowMaterial(0xff3344, 1.8),
    );
    holoDot.rotation.x = Math.PI * 0.5;
    holoDot.position.set(0.08, 0.1, -0.185);
    this.droidHeadPivot.add(holoDot);
  }
}
