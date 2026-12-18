import { ShipId } from '../config/themes.js';

/**
 * Procedural Web Audio Starfighter Sound Engine.
 * Zero external audio files required — works instantly on Meta Quest 2 & Desktop!
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private shipProfile: ShipId = 'xwing';

  // Upgraded Starfighter Engine Bus:
  // 1) Smooth filtered jet-whoosh noise (airy cockpit thruster feel!)
  // 2) Deep warm sub-bass sine hum
  // 3) Ship-specific harmonic turbine voice (X-Wing hum, TIE twin-ion howl, A-Wing high whine!)
  private engineMasterGain: GainNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;
  private noiseGain: GainNode | null = null;
  private subOsc: OscillatorNode | null = null;
  private subGain: GainNode | null = null;
  private turbineOsc: OscillatorNode | null = null;
  private turbineOsc2: OscillatorNode | null = null;
  private turbineFilter: BiquadFilterNode | null = null;
  private turbineGain: GainNode | null = null;
  private unlocked = false;

  public setShipProfile(shipId: ShipId): void {
    this.shipProfile = shipId;
  }

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.36;
    this.masterGain.connect(this.ctx.destination);

    // Separate engine bus so engine hum only plays while actively flying (never on launch menu or after exiting VR!)
    this.engineMasterGain = this.ctx.createGain();
    this.engineMasterGain.gain.value = 0;
    this.engineMasterGain.connect(this.masterGain);

    // 1. Looping warm brown/pink-filtered noise for authentic X-Wing jet/ion thruster air whoosh
    const bufferLen = this.ctx.sampleRate * 3;
    const noiseBuf = this.ctx.createBuffer(1, bufferLen, this.ctx.sampleRate);
    const out = noiseBuf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferLen; i++) {
      const white = Math.random() * 2 - 1;
      // Gentle brown-pink smoothing so there's zero harsh static hiss
      lastOut = (lastOut + 0.045 * white) / 1.045;
      out[i] = lastOut * 2.8;
    }

    this.noiseSource = this.ctx.createBufferSource();
    this.noiseSource.buffer = noiseBuf;
    this.noiseSource.loop = true;

    this.noiseFilter = this.ctx.createBiquadFilter();
    this.noiseFilter.type = 'bandpass';
    this.noiseFilter.frequency.value = 175;
    this.noiseFilter.Q.value = 0.85;

    this.noiseGain = this.ctx.createGain();
    this.noiseGain.gain.value = 0.16;

    this.noiseSource.connect(this.noiseFilter);
    this.noiseFilter.connect(this.noiseGain);
    this.noiseGain.connect(this.engineMasterGain);
    this.noiseSource.start();

    // 2. Smooth deep sub-bass cockpit rumble (pure sine — feels plush, never buzzy!)
    this.subOsc = this.ctx.createOscillator();
    this.subOsc.type = 'sine';
    this.subOsc.frequency.value = 54;

    this.subGain = this.ctx.createGain();
    this.subGain.gain.value = 0.075;

    this.subOsc.connect(this.subGain);
    this.subGain.connect(this.engineMasterGain);
    this.subOsc.start();

    // 3. Ship-specific turbine harmonic pair (smooth for X-Wing, iconic twin-ion howl for TIE, high jet for A-Wing!)
    this.turbineOsc = this.ctx.createOscillator();
    this.turbineOsc.type = 'triangle';
    this.turbineOsc.frequency.value = 210;

    this.turbineOsc2 = this.ctx.createOscillator();
    this.turbineOsc2.type = 'sine';
    this.turbineOsc2.frequency.value = 262;

    this.turbineFilter = this.ctx.createBiquadFilter();
    this.turbineFilter.type = 'bandpass';
    this.turbineFilter.frequency.value = 340;
    this.turbineFilter.Q.value = 1.4;

    this.turbineGain = this.ctx.createGain();
    this.turbineGain.gain.value = 0.012;

    this.turbineOsc.connect(this.turbineFilter);
    this.turbineOsc2.connect(this.turbineFilter);
    this.turbineFilter.connect(this.turbineGain);
    this.turbineGain.connect(this.engineMasterGain);
    this.turbineOsc.start();
    this.turbineOsc2.start();

    this.unlocked = true;
  }

  public setEngineActive(active: boolean): void {
    if (!this.ctx || !this.engineMasterGain) return;
    const now = this.ctx.currentTime;
    this.engineMasterGain.gain.setTargetAtTime(active ? 1 : 0, now, active ? 0.15 : 0.06);
  }

  public suspend(): void {
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend();
    }
  }

  public dispose(): void {
    if (!this.ctx) return;
    try {
      this.noiseSource?.stop();
      this.subOsc?.stop();
      this.turbineOsc?.stop();
      this.turbineOsc2?.stop();
    } catch {
      // Ignore already-stopped nodes
    }
    void this.ctx.close();
    this.ctx = null;
    this.unlocked = false;
  }

  public updateEngine(throttle01: number, boosting: boolean): void {
    if (
      !this.ctx ||
      !this.noiseFilter ||
      !this.noiseGain ||
      !this.subOsc ||
      !this.subGain ||
      !this.turbineOsc ||
      !this.turbineOsc2 ||
      !this.turbineFilter ||
      !this.turbineGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const drive = throttle01 + (boosting ? 0.65 : 0);

    if (this.shipProfile === 'tie') {
      // Iconic TIE Fighter Twin-Ion Engine resonant howl (detuned dual harmonic + airy roar!)
      this.noiseFilter.frequency.setTargetAtTime(240 + drive * 420, now, 0.1);
      this.noiseGain.gain.setTargetAtTime(0.11 + drive * 0.15, now, 0.1);
      this.subOsc.frequency.setTargetAtTime(68 + drive * 34, now, 0.1);
      this.subGain.gain.setTargetAtTime(0.04 + drive * 0.035, now, 0.1);

      const baseHowl = 290 + drive * 230;
      this.turbineOsc.frequency.setTargetAtTime(baseHowl, now, 0.1);
      this.turbineOsc2.frequency.setTargetAtTime(baseHowl * 1.19, now, 0.1); // Iconic TIE minor-third beat!
      this.turbineFilter.frequency.setTargetAtTime(baseHowl * 1.25, now, 0.1);
      this.turbineGain.gain.setTargetAtTime(boosting ? 0.068 : 0.028 + throttle01 * 0.025, now, 0.1);
    } else if (this.shipProfile === 'awing') {
      // High-revving sleek A-Wing Interceptor twin jet whine!
      this.noiseFilter.frequency.setTargetAtTime(210 + drive * 360, now, 0.1);
      this.noiseGain.gain.setTargetAtTime(0.12 + drive * 0.17, now, 0.1);
      this.subOsc.frequency.setTargetAtTime(58 + drive * 28, now, 0.1);
      this.subGain.gain.setTargetAtTime(0.048 + drive * 0.04, now, 0.1);

      const whine = 340 + drive * 260;
      this.turbineOsc.frequency.setTargetAtTime(whine, now, 0.12);
      this.turbineOsc2.frequency.setTargetAtTime(whine * 1.5, now, 0.12);
      this.turbineFilter.frequency.setTargetAtTime(whine * 1.1, now, 0.12);
      this.turbineGain.gain.setTargetAtTime(boosting ? 0.048 : 0.015 + throttle01 * 0.018, now, 0.12);
    } else {
      // Warm X-Wing jet-whoosh + deep sub rumble + subtle turbine swell
      this.noiseFilter.frequency.setTargetAtTime(140 + drive * 280, now, 0.12);
      this.noiseGain.gain.setTargetAtTime(0.11 + drive * 0.16, now, 0.12);
      this.subOsc.frequency.setTargetAtTime(48 + drive * 24, now, 0.12);
      this.subGain.gain.setTargetAtTime(0.055 + drive * 0.045, now, 0.12);

      const hum = 185 + drive * 155;
      this.turbineOsc.frequency.setTargetAtTime(hum, now, 0.14);
      this.turbineOsc2.frequency.setTargetAtTime(hum * 1.49, now, 0.14);
      this.turbineFilter.frequency.setTargetAtTime(320 + drive * 240, now, 0.14);
      this.turbineGain.gain.setTargetAtTime(boosting ? 0.032 : 0.008 + throttle01 * 0.012, now, 0.14);
    }
  }

  /** Ship-specific Star Wars laser blaster pew! */
  public playLaser(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();

    if (this.shipProfile === 'tie') {
      // Iconic sharp metallic Imperial TIE Fighter green blaster snap!
      osc.type = 'sawtooth';
      osc2.type = 'triangle';
      const startHz = 1650 + (Math.random() - 0.5) * 140;
      osc.frequency.setValueAtTime(startHz, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.11);
      osc2.frequency.setValueAtTime(startHz * 1.38, now);
      osc2.frequency.exponentialRampToValueAtTime(145, now + 0.11);

      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1450, now);
      filter.frequency.exponentialRampToValueAtTime(380, now + 0.11);
      filter.Q.value = 2.4;

      gain.gain.setValueAtTime(0.3, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    } else if (this.shipProfile === 'awing') {
      // Ultra-snappy rapid A-Wing interceptor twin laser!
      osc.type = 'sawtooth';
      osc2.type = 'square';
      const startHz = 1520 + (Math.random() - 0.5) * 120;
      osc.frequency.setValueAtTime(startHz, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.095);
      osc2.frequency.setValueAtTime(startHz * 0.66, now);
      osc2.frequency.exponentialRampToValueAtTime(140, now + 0.095);

      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1320, now);
      filter.frequency.exponentialRampToValueAtTime(420, now + 0.095);
      filter.Q.value = 1.8;

      gain.gain.setValueAtTime(0.27, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    } else {
      // Classic X-Wing quad laser cannon pew!
      osc.type = 'sawtooth';
      osc2.type = 'square';
      const startHz = 1280 + (Math.random() - 0.5) * 140;
      osc.frequency.setValueAtTime(startHz, now);
      osc.frequency.exponentialRampToValueAtTime(165, now + 0.14);
      osc2.frequency.setValueAtTime(startHz * 0.51, now);
      osc2.frequency.exponentialRampToValueAtTime(95, now + 0.14);

      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1100, now);
      filter.frequency.exponentialRampToValueAtTime(320, now + 0.14);
      filter.Q.value = 1.6;

      gain.gain.setValueAtTime(0.32, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    }

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.16);
    osc2.stop(now + 0.16);
  }

  /** Full 4.6s Star Wars Hyperspace Jump: rising charge -> sustained warp vortex roar -> realspace snap! */
  public playHyperspaceJump(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // 1. Rising hyperdrive spool-up (0.0 - 0.78s)
    const charge = this.ctx.createOscillator();
    const cGain = this.ctx.createGain();
    charge.type = 'sine';
    charge.frequency.setValueAtTime(125, now);
    charge.frequency.exponentialRampToValueAtTime(920, now + 0.76);
    cGain.gain.setValueAtTime(0.01, now);
    cGain.gain.linearRampToValueAtTime(0.3, now + 0.7);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.92);
    charge.connect(cGain);
    cGain.connect(this.masterGain);
    charge.start(now);
    charge.stop(now + 0.95);

    // 2. Massive warp entry BWOOOM + sustained pulsing hyperspace vortex thrumming (0.72 - 3.85s)
    const boom = this.ctx.createOscillator();
    const bGain = this.ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(175, now + 0.72);
    boom.frequency.exponentialRampToValueAtTime(52, now + 1.45);
    boom.frequency.setValueAtTime(52, now + 3.6);
    boom.frequency.exponentialRampToValueAtTime(34, now + 3.9);
    bGain.gain.setValueAtTime(0.001, now + 0.7);
    bGain.gain.linearRampToValueAtTime(0.62, now + 0.8);
    bGain.gain.linearRampToValueAtTime(0.32, now + 1.5);
    bGain.gain.linearRampToValueAtTime(0.35, now + 3.65);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 3.95);
    boom.connect(bGain);
    bGain.connect(this.masterGain);
    boom.start(now + 0.7);
    boom.stop(now + 4.0);

    // Shimmering hyperspace tunnel air-vortex sweep
    const tunnelDur = 3.2;
    const samples = Math.floor(this.ctx.sampleRate * tunnelDur);
    const buf = this.ctx.createBuffer(1, samples, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < samples; i++) {
      last = (last + 0.08 * (Math.random() * 2 - 1)) / 1.08;
      data[i] = last * 3.0;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(620, now + 0.72);
    bp.frequency.linearRampToValueAtTime(340, now + 3.8);
    bp.Q.value = 1.1;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now + 0.72);
    nGain.gain.linearRampToValueAtTime(0.34, now + 0.9);
    nGain.gain.setValueAtTime(0.28, now + 3.5);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 3.9);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now + 0.72);

    // 3. Crisp deceleration snap back into realspace (3.78 - 4.35s)
    const snap = this.ctx.createOscillator();
    const sGain = this.ctx.createGain();
    snap.type = 'triangle';
    snap.frequency.setValueAtTime(740, now + 3.78);
    snap.frequency.exponentialRampToValueAtTime(54, now + 4.25);
    sGain.gain.setValueAtTime(0.45, now + 3.78);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 4.32);
    snap.connect(sGain);
    sGain.connect(this.masterGain);
    snap.start(now + 3.78);
    snap.stop(now + 4.35);
  }

  /** Punchy shield-absorb ripple when bumping an asteroid! */
  public playShieldHit(hullHit = false): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = hullHit ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(hullHit ? 140 : 320, now);
    osc.frequency.exponentialRampToValueAtTime(hullHit ? 42 : 85, now + 0.28);

    gain.gain.setValueAtTime(0.48, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  /** Dramatic glassy energy-shield SHATTER + power-down sweep when shields breach! */
  public playShieldBreach(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // 1. Power-down drop sweep
    const drop = this.ctx.createOscillator();
    const dGain = this.ctx.createGain();
    drop.type = 'sawtooth';
    drop.frequency.setValueAtTime(520, now);
    drop.frequency.exponentialRampToValueAtTime(58, now + 0.55);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1400, now);
    lp.frequency.exponentialRampToValueAtTime(180, now + 0.55);
    dGain.gain.setValueAtTime(0.42, now);
    dGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    drop.connect(lp);
    lp.connect(dGain);
    dGain.connect(this.masterGain);
    drop.start(now);
    drop.stop(now + 0.6);

    // 2. Crystalline energy-shard shatter tinkles!
    for (let i = 0; i < 6; i++) {
      const t = now + i * 0.032;
      const shard = this.ctx.createOscillator();
      const sGain = this.ctx.createGain();
      shard.type = 'sine';
      const f = 1400 + Math.random() * 1800;
      shard.frequency.setValueAtTime(f, t);
      shard.frequency.exponentialRampToValueAtTime(f * 0.65, t + 0.14);
      sGain.gain.setValueAtTime(0.16, t);
      sGain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      shard.connect(sGain);
      sGain.connect(this.masterGain);
      shard.start(t);
      shard.stop(t + 0.16);
    }
  }

  /** Clean ascending sci-fi shimmer when shields come back online! */
  public playShieldOnline(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.25);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  /** Punchy afterburner ignition kick when squeezing Left Trigger! */
  public playBoostIgnite(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(72, now);
    osc.frequency.exponentialRampToValueAtTime(165, now + 0.16);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  /** Soft turbine vent / power-down cue if you run the afterburner completely dry */
  public playBoostOverheat(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.26);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  /** Heavy mechanical blast-door grinding + deep hydraulic SLAM when a Death Star Hangar seals shut! */
  public playHangarDoorSlam(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // 1. Mechanical door grinding rumble (0.0 - 0.95s)
    const grind = this.ctx.createOscillator();
    const gFilter = this.ctx.createBiquadFilter();
    const gGain = this.ctx.createGain();
    grind.type = 'sawtooth';
    grind.frequency.setValueAtTime(68, now);
    grind.frequency.linearRampToValueAtTime(52, now + 0.95);
    gFilter.type = 'lowpass';
    gFilter.frequency.value = 190;
    gGain.gain.setValueAtTime(0.24, now);
    gGain.gain.linearRampToValueAtTime(0.28, now + 0.85);
    gGain.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
    grind.connect(gFilter);
    gFilter.connect(gGain);
    gGain.connect(this.masterGain);
    grind.start(now);
    grind.stop(now + 1.02);

    // 2. Massive metallic CLANK-THUD when the two doors lock shut (t = 0.92s)
    const slam = this.ctx.createOscillator();
    const sGain = this.ctx.createGain();
    slam.type = 'sine';
    slam.frequency.setValueAtTime(140, now + 0.92);
    slam.frequency.exponentialRampToValueAtTime(28, now + 1.28);
    sGain.gain.setValueAtTime(0.65, now + 0.92);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 1.32);
    slam.connect(sGain);
    sGain.connect(this.masterGain);
    slam.start(now + 0.92);
    slam.stop(now + 1.35);
  }

  /** Iconic howling Doppler TIE Fighter flyby screech when an enemy TIE zips past your cockpit! */
  public playTieFlyby(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const dur = 0.72;

    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    // Classic Star Wars TIE Doppler drop: NEEEEEEE-YOOOOWWW!
    osc1.frequency.setValueAtTime(760, now);
    osc1.frequency.exponentialRampToValueAtTime(340, now + dur);
    osc2.frequency.setValueAtTime(910, now);
    osc2.frequency.exponentialRampToValueAtTime(405, now + dur);

    filter.type = 'bandpass';
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(980, now);
    filter.frequency.exponentialRampToValueAtTime(360, now + dur);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + dur + 0.02);
    osc2.stop(now + dur + 0.02);
  }

  /** Monumental Death Star Supernova Explosion + triumphant heroic brass-like synth chord! */
  public playDeathStarExplosion(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // 1. Massive seismic Death Star explosion boom
    this.playBrickExplosion(true, true);

    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(95, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 1.8);
    subG.gain.setValueAtTime(0.75, now);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 1.9);
    sub.connect(subG);
    subG.connect(this.masterGain);
    sub.start(now);
    sub.stop(now + 1.95);

    // 2. Heroic Rebel Victory fanfare chord (starts 0.6s after detonation!)
    const notes = [392.0, 523.25, 659.25, 783.99];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + 0.6 + idx * 0.12;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, start);
      gain.gain.setValueAtTime(0.18, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.95);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 1.0);
    });
  }

  /** Subtle crisp tactical beep when target brackets lock onto a drone */
  public playTargetLock(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.setValueAtTime(1480, now + 0.045);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /** Punchy Star Wars Proton Torpedo launch: pneumatic tube thump + Doppler plasma ignition whoosh! */
  public playTorpedoLaunch(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // 1. Tight pressurized tube launch thump (no cartoon pitch bounce!)
    const punchOsc = this.ctx.createOscillator();
    const punchGain = this.ctx.createGain();
    punchOsc.type = 'sine';
    punchOsc.frequency.setValueAtTime(165, now);
    punchOsc.frequency.exponentialRampToValueAtTime(38, now + 0.18);

    punchGain.gain.setValueAtTime(0.65, now);
    punchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    punchOsc.connect(punchGain);
    punchGain.connect(this.masterGain);
    punchOsc.start(now);
    punchOsc.stop(now + 0.24);

    // 2. Igniting plasma rocket whoosh (bandpass noise sweeping downward like Doppler recede)
    const dur = 0.58;
    const samples = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, samples, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < samples; i++) {
      const env = Math.sin(Math.min(1, i / (this.ctx.sampleRate * 0.04)) * Math.PI * 0.5);
      data[i] = (Math.random() * 2 - 1) * env * Math.pow(1 - i / samples, 1.35);
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(2100, now);
    bp.frequency.exponentialRampToValueAtTime(240, now + dur);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.55, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now);

    // 3. Deep filtered proton thruster tail fading forward away from the cockpit
    const tailOsc = this.ctx.createOscillator();
    const tailFilter = this.ctx.createBiquadFilter();
    const tailGain = this.ctx.createGain();

    tailOsc.type = 'sawtooth';
    tailOsc.frequency.setValueAtTime(135, now + 0.03);
    tailOsc.frequency.exponentialRampToValueAtTime(58, now + 0.5);

    tailFilter.type = 'lowpass';
    tailFilter.frequency.setValueAtTime(420, now + 0.03);
    tailFilter.frequency.exponentialRampToValueAtTime(120, now + 0.5);

    tailGain.gain.setValueAtTime(0.24, now + 0.03);
    tailGain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);

    tailOsc.connect(tailFilter);
    tailFilter.connect(tailGain);
    tailGain.connect(this.masterGain);
    tailOsc.start(now + 0.03);
    tailOsc.stop(now + 0.54);
  }

  /** Subtle crisp cockpit ping when the Proton Torpedo finishes recharging! */
  public playTorpedoReady(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const freqs = [660, 990];
    freqs.forEach((f, i) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + i * 0.08;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, start);
      gain.gain.setValueAtTime(0.14, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.15);
    });
  }

  /** Punchy sci-fi boom + playful LEGO plastic brick-scatter clatter! */
  public playBrickExplosion(big = true, mega = false): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const duration = mega ? 0.95 : big ? 0.52 : 0.24;

    // 1. Filtered noise bass boom
    const sampleCount = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / sampleCount, mega ? 1.25 : 1.5);
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(mega ? 1100 : big ? 780 : 540, now);
    filter.frequency.exponentialRampToValueAtTime(55, now + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(mega ? 0.85 : big ? 0.6 : 0.26, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);

    // Extra deep shockwave thump for Proton Torpedo detonations!
    if (mega) {
      const sub = this.ctx.createOscillator();
      const subG = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(115, now);
      sub.frequency.exponentialRampToValueAtTime(28, now + 0.65);
      subG.gain.setValueAtTime(0.65, now);
      subG.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
      sub.connect(subG);
      subG.connect(this.masterGain);
      sub.start(now);
      sub.stop(now + 0.7);
    }

    // 2. Playful plastic LEGO stud-pop sparkles!
    if (big) {
      const pops = mega ? 8 : 4;
      for (let i = 0; i < pops; i++) {
        const delay = 0.04 + i * 0.045 + Math.random() * 0.025;
        const popOsc = this.ctx.createOscillator();
        const popGain = this.ctx.createGain();
        popOsc.type = 'triangle';
        const f = 520 + Math.random() * 880;
        popOsc.frequency.setValueAtTime(f, now + delay);
        popOsc.frequency.exponentialRampToValueAtTime(f * 1.45, now + delay + 0.045);

        popGain.gain.setValueAtTime(0.14, now + delay);
        popGain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.055);

        popOsc.connect(popGain);
        popGain.connect(this.masterGain);
        popOsc.start(now + delay);
        popOsc.stop(now + delay + 0.06);
      }
    }
  }

  /** Mechanical hydraulic servo whirr when locking S-foils into Attack or Cruise! */
  public playSFoilToggle(opening: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(opening ? 180 : 320, now);
    osc.frequency.exponentialRampToValueAtTime(opening ? 340 : 165, now + 0.26);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 620;

    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.29);
  }

  /** Cute synthesized astromech droid bleep-boop behind the cockpit! */
  public playDroidChirp(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [880, 1320, 1046, 1560];
    const count = 2 + Math.floor(Math.random() * 2);

    for (let i = 0; i < count; i++) {
      const start = now + i * 0.085;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';

      const base = notes[Math.floor(Math.random() * notes.length)];
      const end = base * (Math.random() < 0.5 ? 1.35 : 0.72);
      osc.frequency.setValueAtTime(base, start);
      osc.frequency.exponentialRampToValueAtTime(end, start + 0.07);

      gain.gain.setValueAtTime(0.16, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.075);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.08);
    }
  }

  /** Bright ascending chime for flying through a translucent cyan speed ring! */
  public playSpeedRingChime(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const freqs = [523.25, 659.25, 783.99, 1046.5];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const start = now + idx * 0.055;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, start);
      gain.gain.setValueAtTime(0.2, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.19);
    });
  }
}
