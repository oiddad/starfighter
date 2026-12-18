import * as THREE from 'three';
import { FLIGHT_CONFIG, SHIP_STATS, ShipStats } from '../config/themes.js';

export interface FlightInputState {
  pitch: number; // -1..1 (positive = pitch up)
  yaw: number;   // -1..1 (positive = yaw left)
  roll: number;  // -1..1 (positive = roll left)
  throttleDelta: number;
  firing: boolean;
  fireTorpedoPressed: boolean;
  boosting: boolean;
  toggleSFoilsPressed: boolean;
  recenterPressed: boolean;
  hyperspacePressed: boolean;
}

/**
 * Handles smooth, kid-friendly Quest 2 WebXR + Desktop Mouse/Keyboard flight physics,
 * controller haptic feedback, and soft arena boundary guidance.
 */
export class FlightController {
  public readonly shipRig = new THREE.Group();
  private stats: ShipStats = SHIP_STATS.xwing;
  public readonly speedState = {
    throttle01: 0.48,
    currentSpeed: SHIP_STATS.xwing.cruiseSpeed,
    ringBoostTimer: 0,
    boostEnergy01: 1.0,
    boostOverheated: false,
    boostRestTimer: 0,
  };
  private wasBoosting = false;

  // Desktop input state
  private keys = new Set<string>();
  private mouseSteerX = 0; // -1..1
  private mouseSteerY = 0; // -1..1
  private mouseFiring = false;
  private desktopActive = false;

  // Edge-detect latches for buttons
  private prevSFoilBtn = false;
  private prevRecenterBtn = false;
  private prevTorpedoBtn = false;
  private prevHyperspaceBtn = false;
  private pendingSFoilKey = false;
  private pendingRecenterKey = false;
  private pendingTorpedoKey = false;
  private pendingHyperspaceKey = false;

  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tmpForward = new THREE.Vector3();

  constructor() {
    this.bindDesktopEvents();
  }

  public setShipStats(stats: ShipStats): void {
    this.stats = stats;
    this.speedState.boostEnergy01 = 1.0;
    this.speedState.boostOverheated = false;
    this.speedState.boostRestTimer = 0;
    this.wasBoosting = false;
  }

  public setDesktopActive(active: boolean): void {
    this.desktopActive = active;
    if (!active) {
      this.mouseSteerX = 0;
      this.mouseSteerY = 0;
      this.mouseFiring = false;
    }
  }

  public triggerRingBoost(): void {
    this.speedState.ringBoostTimer = 2.0;
    this.speedState.boostOverheated = false;
    this.speedState.boostEnergy01 = Math.min(1.0, this.speedState.boostEnergy01 + 0.45);
  }

  public pulseHaptics(renderer: THREE.WebGLRenderer, hand: 'left' | 'right' | 'both', intensity: number, durationMs: number): void {
    const session = renderer.xr.getSession();
    if (!session) return;

    for (const source of session.inputSources) {
      if (hand !== 'both' && source.handedness !== hand) continue;
      const gp = source.gamepad as Gamepad & {
        hapticActuators?: Array<{ pulse?: (value: number, duration: number) => Promise<boolean> }>;
      };
      const actuator = gp?.hapticActuators?.[0];
      if (actuator && typeof actuator.pulse === 'function') {
        void actuator.pulse(THREE.MathUtils.clamp(intensity, 0, 1), durationMs);
      }
    }
  }

  public readInputs(renderer: THREE.WebGLRenderer): FlightInputState {
    const inVR = renderer.xr.isPresenting;
    if (inVR) {
      return this.readVRInputs(renderer);
    }
    return this.readDesktopInputs();
  }

  public updatePhysics(dt: number, input: FlightInputState, sFoilsOpen: boolean): {
    speed: number;
    throttle01: number;
    boosting: boolean;
    boostEnergy01: number;
    boostOverheated: boolean;
    boostJustStarted: boolean;
    boostJustOverheated: boolean;
  } {
    // 1. Update throttle (0..1)
    this.speedState.throttle01 = THREE.MathUtils.clamp(
      this.speedState.throttle01 + input.throttleDelta * dt * 0.65,
      0,
      1,
    );

    if (this.speedState.ringBoostTimer > 0) {
      this.speedState.ringBoostTimer = Math.max(0, this.speedState.ringBoostTimer - dt);
    }

    // 2. Afterburner energy & overheat cooldown logic
    const ringSurge = this.speedState.ringBoostTimer > 0;
    let manualBoostActive = false;
    let boostJustOverheated = false;

    if (input.boosting && !this.speedState.boostOverheated && this.speedState.boostEnergy01 > 0) {
      manualBoostActive = true;
      this.speedState.boostRestTimer = 0.75; // Brief breather before recharge begins after releasing trigger
      this.speedState.boostEnergy01 -= dt / this.stats.boostDuration;
      if (this.speedState.boostEnergy01 <= 0) {
        this.speedState.boostEnergy01 = 0;
        this.speedState.boostOverheated = true;
        manualBoostActive = false;
        boostJustOverheated = true;
      }
    } else {
      if (this.speedState.boostRestTimer > 0 && !this.speedState.boostOverheated) {
        this.speedState.boostRestTimer = Math.max(0, this.speedState.boostRestTimer - dt);
      } else if (this.speedState.boostEnergy01 < 1.0) {
        this.speedState.boostEnergy01 = Math.min(
          1.0,
          this.speedState.boostEnergy01 + dt / this.stats.boostRechargeTime,
        );
        // Full cooldown complete -> afterburner unlocked again!
        if (this.speedState.boostOverheated && this.speedState.boostEnergy01 >= 1.0) {
          this.speedState.boostOverheated = false;
        }
      }
    }

    const boostJustStarted = manualBoostActive && !this.wasBoosting;
    this.wasBoosting = manualBoostActive;

    const boosting = manualBoostActive || ringSurge;
    const maxNormal = sFoilsOpen ? this.stats.maxAttackSpeed : this.stats.maxCruiseSpeed;
    const targetSpeed = boosting
      ? this.stats.boostSpeed
      : THREE.MathUtils.lerp(this.stats.minSpeed, maxNormal, this.speedState.throttle01);

    this.speedState.currentSpeed = THREE.MathUtils.lerp(
      this.speedState.currentSpeed,
      targetSpeed,
      Math.min(1, dt * 3.8),
    );

    // 2. Apply local pitch, yaw, and roll smoothly using active ship's agility stats
    const pitchStep = input.pitch * this.stats.pitchRate * dt;
    const yawStep = input.yaw * this.stats.yawRate * dt;
    const rollStep = input.roll * this.stats.rollRate * dt;

    this.shipRig.rotateX(pitchStep);
    this.shipRig.rotateY(yawStep);
    this.shipRig.rotateZ(rollStep);

    // 3. Gentle Arcade Horizon Auto-Leveling when not actively rolling (reduces VR motion sickness!)
    if (Math.abs(input.roll) < 0.08) {
      this.tmpEuler.setFromQuaternion(this.shipRig.quaternion, 'YXZ');
      // Only level when not pointing straight vertically (avoid gimbal jumps)
      if (Math.abs(this.tmpEuler.x) < 1.15) {
        this.tmpEuler.z = THREE.MathUtils.lerp(
          this.tmpEuler.z,
          0,
          Math.min(1, dt * FLIGHT_CONFIG.autoLevelStrength),
        );
        this.shipRig.quaternion.setFromEuler(this.tmpEuler);
      }
    }

    // 4. Move ship forward along its local -Z axis
    this.tmpForward.set(0, 0, -1).applyQuaternion(this.shipRig.quaternion);
    this.shipRig.position.addScaledVector(this.tmpForward, this.speedState.currentSpeed * dt);

    // 5. Soft arena return-to-belt guidance if flying too far from the asteroid field
    const distFromOrigin = this.shipRig.position.length();
    if (distFromOrigin > FLIGHT_CONFIG.arenaRadius) {
      const toCenter = this.shipRig.position.clone().negate().normalize();
      const targetQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), toCenter);
      this.shipRig.quaternion.slerp(targetQuat, Math.min(1, dt * 0.95));
    }

    return {
      speed: this.speedState.currentSpeed,
      throttle01: this.speedState.throttle01,
      boosting,
      boostEnergy01: this.speedState.boostEnergy01,
      boostOverheated: this.speedState.boostOverheated,
      boostJustStarted,
      boostJustOverheated,
    };
  }

  private readVRInputs(renderer: THREE.WebGLRenderer): FlightInputState {
    const state: FlightInputState = {
      pitch: 0,
      yaw: 0,
      roll: 0,
      throttleDelta: 0,
      firing: false,
      fireTorpedoPressed: false,
      boosting: false,
      toggleSFoilsPressed: false,
      recenterPressed: false,
      hyperspacePressed: false,
    };

    const session = renderer.xr.getSession();
    if (!session) return state;

    let sFoilBtnDown = false;
    let recenterBtnDown = false;
    let torpedoBtnDown = false;
    let hyperspaceBtnDown = false;

    const deadzone = (v: number) => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86);

    for (const source of session.inputSources) {
      const gp = source.gamepad;
      if (!gp) continue;

      // Quest 2 Touch Controller thumbstick axes are usually [2, 3] (fallback [0, 1])
      const stickX = deadzone(gp.axes.length >= 4 ? gp.axes[2] : gp.axes[0] ?? 0);
      const stickY = deadzone(gp.axes.length >= 4 ? gp.axes[3] : gp.axes[1] ?? 0);
      const triggerPressed = Boolean(gp.buttons[0]?.pressed || (gp.buttons[0]?.value ?? 0) > 0.35);
      // Side grip squeeze button (middle finger!) on either controller fires Proton Torpedoes!
      const gripPressed = Boolean(gp.buttons[1]?.pressed || (gp.buttons[1]?.value ?? 0) > 0.55);
      const thumbstickClicked = Boolean(gp.buttons[3]?.pressed); // Click thumbstick -> Hyperspace Jump!
      const btnA = Boolean(gp.buttons[4]?.pressed); // A (right) / X (left)
      const btnB = Boolean(gp.buttons[5]?.pressed); // B (right) / Y (left)

      if (gripPressed) torpedoBtnDown = true;

      if (source.handedness === 'right') {
        state.pitch = stickY;
        state.roll = -stickX;
        state.yaw += -stickX * 0.42;
        if (triggerPressed) state.firing = true;
        if (btnA) sFoilBtnDown = true;
        if (btnB) recenterBtnDown = true;
      } else if (source.handedness === 'left') {
        state.throttleDelta = -stickY;
        state.yaw += -stickX;
        if (triggerPressed) state.boosting = true;
        if (thumbstickClicked) hyperspaceBtnDown = true;
        if (btnA) sFoilBtnDown = true;
        if (btnB) recenterBtnDown = true;
      }
    }

    state.toggleSFoilsPressed = sFoilBtnDown && !this.prevSFoilBtn;
    state.recenterPressed = recenterBtnDown && !this.prevRecenterBtn;
    state.fireTorpedoPressed = torpedoBtnDown && !this.prevTorpedoBtn;
    state.hyperspacePressed = hyperspaceBtnDown && !this.prevHyperspaceBtn;
    this.prevSFoilBtn = sFoilBtnDown;
    this.prevRecenterBtn = recenterBtnDown;
    this.prevTorpedoBtn = torpedoBtnDown;
    this.prevHyperspaceBtn = hyperspaceBtnDown;

    return state;
  }

  private readDesktopInputs(): FlightInputState {
    const state: FlightInputState = {
      pitch: 0,
      yaw: 0,
      roll: 0,
      throttleDelta: 0,
      firing: false,
      fireTorpedoPressed: this.pendingTorpedoKey,
      boosting: false,
      toggleSFoilsPressed: this.pendingSFoilKey,
      recenterPressed: this.pendingRecenterKey,
      hyperspacePressed: this.pendingHyperspaceKey,
    };
    this.pendingSFoilKey = false;
    this.pendingRecenterKey = false;
    this.pendingTorpedoKey = false;
    this.pendingHyperspaceKey = false;

    if (!this.desktopActive) return state;

    // Gentle screen-relative mouse steering (feels like Star Wars Squadrons / Freelancer!)
    const dz = (v: number) => (Math.abs(v) < 0.07 ? 0 : (v - Math.sign(v) * 0.07) / 0.93);
    state.yaw = -dz(this.mouseSteerX) * 0.95;
    state.pitch = -dz(this.mouseSteerY) * 0.95;
    state.roll = -dz(this.mouseSteerX) * 0.45;

    // Keyboard overrides / extras
    if (this.keys.has('ArrowUp')) state.pitch += 0.85;
    if (this.keys.has('ArrowDown')) state.pitch -= 0.85;
    if (this.keys.has('ArrowLeft')) state.yaw += 0.85;
    if (this.keys.has('ArrowRight')) state.yaw -= 0.85;

    if (this.keys.has('KeyA')) state.roll += 1.0;
    if (this.keys.has('KeyD')) state.roll -= 1.0;
    if (this.keys.has('KeyW')) state.throttleDelta += 1.0;
    if (this.keys.has('KeyS')) state.throttleDelta -= 1.0;

    state.firing = this.mouseFiring || this.keys.has('Space');
    state.boosting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    state.pitch = THREE.MathUtils.clamp(state.pitch, -1, 1);
    state.yaw = THREE.MathUtils.clamp(state.yaw, -1, 1);
    state.roll = THREE.MathUtils.clamp(state.roll, -1, 1);

    return state;
  }

  private bindDesktopEvents(): void {
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'KeyF' && !e.repeat) this.pendingSFoilKey = true;
      if (e.code === 'KeyR' && !e.repeat) this.pendingRecenterKey = true;
      if (e.code === 'KeyE' && !e.repeat) this.pendingTorpedoKey = true;
      if (e.code === 'KeyH' && !e.repeat) this.pendingHyperspaceKey = true;
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.desktopActive) return;
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      this.mouseSteerX = THREE.MathUtils.clamp(nx, -1, 1);
      this.mouseSteerY = THREE.MathUtils.clamp(ny, -1, 1);
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.desktopActive) return;
      if (e.button === 0) this.mouseFiring = true;
      if (e.button === 2) this.pendingTorpedoKey = true;
    });

    window.addEventListener('contextmenu', (e) => {
      if (this.desktopActive) e.preventDefault();
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseFiring = false;
    });
  }
}
