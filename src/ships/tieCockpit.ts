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
 * Iconic LEGO Brick-Built Imperial TIE Fighter VR Cockpit!
 * Features the unmistakable octagonal-spoke circular front viewport,
 * massive studded solar-panel twin wings outside your left & right portals,
 * twin Imperial control yoke, and rapid twin green chin lasers!
 */
export class TieFighterCockpit implements StarfighterCockpit {
  public readonly shipId = 'tie' as const;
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

  private yokePivot = new THREE.Group();
  private throttlePivot = new THREE.Group();
  private muzzleAnchors: THREE.Object3D[] = [];
  private muzzleFlashMeshes: THREE.Mesh[] = [];
  private muzzleFlashTimers = [0, 0];
  private torpedoAnchor = new THREE.Object3D();

  private indicatorLights: {
    redLeft: THREE.MeshStandardMaterial;
    greenLeft: THREE.MeshStandardMaterial;
    blueRight: THREE.MeshStandardMaterial;
    redRight: THREE.MeshStandardMaterial;
  };

  constructor(initialTheme: ShipTheme) {
    this.baseLaserColor = initialTheme.laserColor;
    this.matPrimary = createPlasticMaterial(initialTheme.primary, { roughness: 0.24, metalness: 0.12 });
    this.matSecondary = createPlasticMaterial(initialTheme.secondary, { roughness: 0.2, metalness: 0.14 });
    this.matAccent = createPlasticMaterial(initialTheme.accent, { roughness: 0.24, metalness: 0.12 });
    this.matDarkFrame = createPlasticMaterial(initialTheme.darkFrame, { roughness: 0.3, metalness: 0.16 });
    this.matLaserTip = createTranslucentGlowMaterial(initialTheme.laserColor, 1.7);

    this.hud = new CockpitHudHelper(
      {
        radarBg: '#1b0709',
        radarGrid: 'rgba(255, 72, 60, 0.38)',
        radarSweep: 'rgba(255, 90, 65, 0.45)',
        borderHex: '#ff4238',
        accentHex: '#4dff6a',
        modeLabel: (st) => (st.boosting ? 'ION OVERDRIVE!' : 'TWIN ION: ACTIVE'),
      },
      initialTheme.laserColor,
    );

    this.root.add(this.hud.reticleGroup);
    this.root.add(this.hud.shieldFxGroup);

    const batcher = new StudBatcher();
    this.indicatorLights = this.buildTieInterior(batcher);
    this.buildIconicCircularViewport(batcher);
    this.buildSolarWingPanels(batcher);
    this.buildChinCannons();
    batcher.bakeInto(this.root);

    // Subtle Imperial crimson-cool cockpit glow
    const dashLight = new THREE.PointLight(0xff6655, 0.75, 2.2);
    dashLight.position.set(0, -0.1, -0.45);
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
    return true; // TIE Fighter wings are fixed
  }

  public triggerDroidExcitement(): void {
    // No astromech on a TIE Fighter!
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
    this.muzzleFlashTimers[idx] = 0.09;
    this.muzzleFlashMeshes[idx].visible = true;
  }

  public setReticleLocked(locked: boolean): void {
    this.hud.setReticleLocked(locked, this.baseLaserColor);
  }

  public update(dt: number, state: CockpitUpdateState, radarBlips: RadarBlip[]): void {
    // Animate Imperial dual-grip flight yoke
    this.yokePivot.rotation.x = THREE.MathUtils.lerp(
      this.yokePivot.rotation.x,
      -state.pitch * 0.32,
      Math.min(1, dt * 12),
    );
    this.yokePivot.rotation.z = THREE.MathUtils.lerp(
      this.yokePivot.rotation.z,
      -state.roll * 0.45,
      Math.min(1, dt * 12),
    );

    const targetThrottleAngle = THREE.MathUtils.lerp(0.35, -0.45, state.throttle01);
    this.throttlePivot.rotation.x = THREE.MathUtils.lerp(
      this.throttlePivot.rotation.x,
      targetThrottleAngle,
      Math.min(1, dt * 8),
    );

    // Glow stud buttons
    const pulse = 0.85 + 0.3 * Math.sin(performance.now() * 0.007);
    this.indicatorLights.redLeft.emissiveIntensity = state.firing ? 2.8 : 0.7;
    this.indicatorLights.greenLeft.emissiveIntensity = state.boosting ? 2.6 : 1.2 * pulse;
    this.indicatorLights.blueRight.emissiveIntensity =
      state.torpedoReady01 >= 1 ? 2.2 * pulse : 0.25 + state.torpedoReady01 * 0.6;
    this.indicatorLights.redRight.emissiveIntensity = state.firing ? 2.8 : 0.85;

    for (let i = 0; i < this.muzzleFlashTimers.length; i++) {
      if (this.muzzleFlashTimers[i] > 0) {
        this.muzzleFlashTimers[i] -= dt;
        const sc = 0.7 + (this.muzzleFlashTimers[i] / 0.09) * 0.9;
        this.muzzleFlashMeshes[i].scale.setScalar(sc);
        if (this.muzzleFlashTimers[i] <= 0) this.muzzleFlashMeshes[i].visible = false;
      }
    }

    this.hud.update(dt, state, true, radarBlips);
  }

  private buildTieInterior(batcher: StudBatcher) {
    const matMid = createPlasticMaterial(0x475060, { roughness: 0.28, metalness: 0.14 });
    const matBlack = createPlasticMaterial(0x161922, { roughness: 0.22, metalness: 0.1 });

    // Lower spherical cockpit floor & side consoles (studded LEGO armrests!)
    addBrick(this.root, null, 0, -0.68, -0.25, 1.12, 0.08, 1.35, this.matDarkFrame);
    addBrick(this.root, batcher, -0.56, -0.34, -0.25, 0.18, 0.24, 1.05, this.matPrimary, { studs: true });
    addBrick(this.root, batcher, 0.56, -0.34, -0.25, 0.18, 0.24, 1.05, this.matPrimary, { studs: true });

    // Imperial lower instrument pod — lowered & angled cleanly so NOTHING overlaps the HUD!
    const dashGroup = new THREE.Group();
    dashGroup.position.set(0, -0.44, -0.76);
    this.root.add(dashGroup);

    const panelFace = new THREE.Group();
    panelFace.rotation.x = -0.42;
    dashGroup.add(panelFace);

    addBrick(panelFace, null, 0, 0, -0.04, 0.84, 0.24, 0.1, this.matDarkFrame);
    addBrick(panelFace, null, 0, -0.1, 0.02, 0.88, 0.06, 0.12, matMid);

    // Center Imperial Red Radar Screen (clearly visible below telemetry and above yoke!)
    addBrick(panelFace, null, 0, 0.01, 0.016, 0.21, 0.19, 0.025, matBlack);
    const radarScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.18, 0.165),
      new THREE.MeshBasicMaterial({ map: this.hud.radarTex }),
    );
    radarScreen.position.set(0, 0.01, 0.033);
    panelFace.add(radarScreen);

    // Unobstructed Imperial Telemetry Display + glowing 3D Shield/Hull LED strips!
    // Positioned cleanly in front of the viewport struts (z = -0.72) and well above the dash & yoke!
    const telemetry = this.hud.createTelemetryDisplayAssembly(0.35, 0.175);
    telemetry.position.set(0, -0.21, -0.72);
    telemetry.rotation.x = -0.2;
    this.root.add(telemetry);

    // Glowing Imperial translucent LEGO stud buttons
    const placeStud = (color: number, x: number, y: number) => {
      const btn = createGlowStudButton(color, 0.028);
      btn.group.position.set(x, y, 0.015);
      btn.group.rotation.x = Math.PI * 0.5;
      panelFace.add(btn.group);
      return btn.material;
    };

    const redLeft = placeStud(0xff3322, -0.175, 0.03);
    const greenLeft = placeStud(0x36ff64, -0.255, 0.03);
    const redRight = placeStud(0xff3322, 0.175, 0.03);
    const blueRight = placeStud(0x30d8ff, 0.255, 0.03);

    // Imperial Twin-Handle Flight Yoke (positioned naturally at lap level so it NEVER blocks radar or HUD!)
    this.yokePivot.position.set(0, -0.7, -0.48);
    this.root.add(this.yokePivot);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.15, 12), matMid);
    col.position.y = 0.075;
    this.yokePivot.add(col);
    addBrick(this.yokePivot, null, 0, 0.15, 0, 0.26, 0.042, 0.042, matBlack);
    addBrick(this.yokePivot, null, -0.12, 0.195, 0, 0.036, 0.095, 0.04, matBlack);
    addBrick(this.yokePivot, null, 0.12, 0.195, 0, 0.036, 0.095, 0.04, matBlack);
    const lCap = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.016, 10), this.matLaserTip);
    lCap.position.set(-0.12, 0.25, 0);
    const rCap = lCap.clone();
    rCap.position.set(0.12, 0.25, 0);
    this.yokePivot.add(lCap, rCap);

    // Side Throttle Lever
    this.throttlePivot.position.set(-0.34, -0.5, -0.54);
    this.root.add(this.throttlePivot);
    addBrick(this.throttlePivot, null, 0, 0.07, 0, 0.024, 0.14, 0.03, matMid);
    addBrick(this.throttlePivot, null, 0, 0.14, 0, 0.095, 0.036, 0.048, this.matAccent);

    // Rear bulkhead wall behind seat (Imperial ribbed grey bricks!)
    addBrick(this.root, null, 0, 0.05, 0.72, 1.35, 1.25, 0.14, this.matDarkFrame);
    addBrick(this.root, null, 0, 0.22, 0.64, 0.55, 0.35, 0.05, this.matPrimary);

    return { redLeft, greenLeft, blueRight, redRight };
  }

  private buildIconicCircularViewport(batcher: StudBatcher): void {
    // THE iconic Star Wars TIE Fighter front window:
    // Large outer ring + inner octagonal hub + 8 radial LEGO brick spokes framing space!
    const vpCenter = new THREE.Vector3(0, 0.06, -0.96);

    const outerRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.66, 0.065, 10, 24),
      this.matDarkFrame,
    );
    outerRing.position.copy(vpCenter);
    this.root.add(outerRing);

    // Subtle colored accent ring trim around the outside
    const trimRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.73, 0.028, 8, 24),
      this.matAccent,
    );
    trimRing.position.set(0, 0.06, -0.98);
    this.root.add(trimRing);

    // Inner clear-view octagon ring (wide enough to never clutter your aiming reticle!)
    const innerRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.024, 8, 8),
      this.matDarkFrame,
    );
    innerRing.position.set(0, 0.06, -1.03);
    innerRing.rotation.z = Math.PI / 8;
    this.root.add(innerRing);

    // 8 radial TIE window struts connecting inner octagon to outer circular frame!
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const rMid = 0.49;
      const strut = new THREE.Mesh(
        new THREE.BoxGeometry(0.034, 0.35, 0.045),
        this.matDarkFrame,
      );
      strut.position.set(
        vpCenter.x + Math.cos(ang) * rMid,
        vpCenter.y + Math.sin(ang) * rMid,
        -1.0,
      );
      strut.rotation.z = ang - Math.PI * 0.5;
      this.root.add(strut);
    }

    // Overhead circular top hatch framing (iconic TIE roof window!)
    const topHatch = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.048, 8, 16),
      this.matDarkFrame,
    );
    topHatch.rotation.x = Math.PI * 0.5;
    topHatch.position.set(0, 0.62, -0.05);
    this.root.add(topHatch);

    // Stud accents along the outer upper hull cheek bricks
    addBrick(this.root, batcher, -0.78, 0.14, -0.58, 0.22, 0.16, 0.55, this.matPrimary, {
      studs: true,
      studPitch: 0.1,
      studScale: 1.0,
    });
    addBrick(this.root, batcher, 0.78, 0.14, -0.58, 0.22, 0.16, 0.55, this.matPrimary, {
      studs: true,
      studPitch: 0.1,
      studScale: 1.0,
    });
  }

  private buildSolarWingPanels(batcher: StudBatcher): void {
    // Massive LEGO twin solar panels visible when you glance left & right in VR!
    for (const side of [-1, 1]) {
      // Heavy cylindrical + brick wing strut pylon extending out from the spherical pod
      const pylon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.28, 1.35, 14),
        this.matPrimary,
      );
      pylon.rotation.z = Math.PI * 0.5;
      pylon.position.set(side * 1.45, 0.02, -0.05);
      this.root.add(pylon);

      // Accent stripe collar on pylon
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.26, 0.26, 0.18, 14),
        this.matAccent,
      );
      collar.rotation.z = Math.PI * 0.5;
      collar.position.set(side * 1.65, 0.02, -0.05);
      this.root.add(collar);

      // Huge chunky black LEGO solar array wing!
      const wx = side * 2.18;
      addBrick(this.root, null, wx, 0.05, -0.1, 0.16, 4.4, 3.6, this.matSecondary);

      // Iconic grey/accent horizontal & diagonal LEGO structural wing ribs
      addBrick(this.root, null, wx - side * 0.09, 0.05, -0.1, 0.08, 4.55, 0.24, this.matPrimary);
      addBrick(this.root, null, wx - side * 0.09, 0.05, -0.1, 0.08, 0.24, 3.75, this.matPrimary);
      addBrick(this.root, null, wx - side * 0.09, 2.25, -0.1, 0.14, 0.18, 3.75, this.matAccent);
      addBrick(this.root, null, wx - side * 0.09, -2.15, -0.1, 0.14, 0.18, 3.75, this.matAccent);

      // Studded upper wing rail visible out the top-side view
      addBrick(this.root, batcher, wx, 2.34, -0.1, 0.24, 0.1, 2.8, this.matPrimary, {
        studs: true,
        studPitch: 0.25,
        studScale: 2.0,
      });
    }
  }

  private buildChinCannons(): void {
    // Iconic twin bright-green laser cannons mounted below the circular front viewport
    for (const side of [-1, 1]) {
      const cx = side * 0.34;
      const cy = -0.58;

      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.055, 1.35, 10),
        this.matDarkFrame,
      );
      barrel.rotation.x = Math.PI * 0.5;
      barrel.position.set(cx, cy, -1.55);
      this.root.add(barrel);

      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.15, 10), this.matLaserTip);
      tip.rotation.x = -Math.PI * 0.5;
      tip.position.set(cx, cy, -2.28);
      this.root.add(tip);

      const anchor = new THREE.Object3D();
      anchor.position.set(cx, cy, -2.38);
      this.root.add(anchor);
      this.muzzleAnchors.push(anchor);

      const flash = new THREE.Mesh(
        new THREE.SphereGeometry(0.15, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0xaaffaa, transparent: true, opacity: 0.92 }),
      );
      flash.position.copy(anchor.position);
      flash.visible = false;
      this.root.add(flash);
      this.muzzleFlashMeshes.push(flash);
    }

    this.torpedoAnchor.position.set(0, -0.72, -1.9);
    this.root.add(this.torpedoAnchor);
  }
}
