import * as THREE from 'three';

export type ShipId = 'xwing' | 'tie' | 'awing';

export interface ShipTheme {
  id: string;
  shipId: ShipId;
  name: string;
  shortLabel: string;
  swatchHex: string;
  /** Main accent hull color */
  primary: number;
  /** Secondary hull / wing color */
  secondary: number;
  /** Trim rings & squadron stripes */
  accent: number;
  /** Canopy frame, dashboard base, inner mechanics */
  darkFrame: number;
  /** Laser bolt & muzzle glow color */
  laserColor: number;
  /** Astromech droid / cockpit accent */
  droidBody: number;
  droidTrim: number;
}

export interface ShipStats {
  id: ShipId;
  displayName: string;
  role: string;
  minSpeed: number;
  cruiseSpeed: number;
  maxAttackSpeed: number;
  maxCruiseSpeed: number;
  boostSpeed: number;
  /** Seconds of continuous afterburner boost from full */
  boostDuration: number;
  /** Seconds to recharge afterburner from empty to full */
  boostRechargeTime: number;
  pitchRate: number;
  yawRate: number;
  rollRate: number;
  maxShields: number;
  maxHull: number;
  laserFireInterval: number;
  /** Number of cannons fired per trigger pull (1 = alternating, 2 = linked twin blast) */
  lasersPerShot: number;
  torpedoCooldown: number;
  hasSFoils: boolean;
  /** Stat bars (1..5) for Hangar UI */
  uiSpeed: number;
  uiAgility: number;
  uiShields: number;
}

export const SHIP_STATS: Record<ShipId, ShipStats> = {
  xwing: {
    id: 'xwing',
    displayName: 'T-70 X-Wing',
    role: 'Balanced Starfighter',
    minSpeed: 12,
    cruiseSpeed: 42,
    maxAttackSpeed: 74,
    maxCruiseSpeed: 96,
    boostSpeed: 128,
    boostDuration: 2.7,
    boostRechargeTime: 12.0,
    pitchRate: 1.45,
    yawRate: 1.05,
    rollRate: 1.85,
    maxShields: 100,
    maxHull: 100,
    laserFireInterval: 0.14,
    lasersPerShot: 1,
    torpedoCooldown: 12,
    hasSFoils: true,
    uiSpeed: 3,
    uiAgility: 3,
    uiShields: 5,
  },
  tie: {
    id: 'tie',
    displayName: 'TIE Fighter',
    role: 'Agile Imperial Interceptor',
    minSpeed: 16,
    cruiseSpeed: 50,
    maxAttackSpeed: 88,
    maxCruiseSpeed: 88,
    boostSpeed: 140,
    boostDuration: 3.0,
    boostRechargeTime: 11.0,
    pitchRate: 1.85,
    yawRate: 1.38,
    rollRate: 2.35,
    maxShields: 40, // Light tactical deflector so kids still get forgiving bumps
    maxHull: 90,
    laserFireInterval: 0.16,
    lasersPerShot: 2, // Twin linked bright green Imperial blasters!
    torpedoCooldown: 11,
    hasSFoils: false,
    uiSpeed: 4,
    uiAgility: 5,
    uiShields: 2,
  },
  awing: {
    id: 'awing',
    displayName: 'RZ-1 A-Wing',
    role: 'High-Speed Interceptor',
    minSpeed: 18,
    cruiseSpeed: 56,
    maxAttackSpeed: 98,
    maxCruiseSpeed: 98,
    boostSpeed: 158,
    boostDuration: 3.7,
    boostRechargeTime: 9.0,
    pitchRate: 1.75,
    yawRate: 1.3,
    rollRate: 2.2,
    maxShields: 70,
    maxHull: 80,
    laserFireInterval: 0.1, // Blistering rapid-fire twin blasters!
    lasersPerShot: 1,
    torpedoCooldown: 9,
    hasSFoils: false,
    uiSpeed: 5,
    uiAgility: 4,
    uiShields: 3,
  },
};

export const SHIP_THEMES: ShipTheme[] = [
  // --- X-Wing Themes (Poe Dameron T-70 is default!) ---
  {
    id: 'poe-t70',
    shipId: 'xwing',
    name: "Poe's T-70 X-Wing",
    shortLabel: 'Poe (Orange/Blue)',
    swatchHex: '#ef6c1b',
    primary: 0xef6c1b,
    secondary: 0xe6eaf0,
    accent: 0x2462d1,
    darkFrame: 0x2d3442,
    laserColor: 0xff3b2f,
    droidBody: 0xf2f5fa,
    droidTrim: 0x1e5cd6,
  },
  {
    id: 'red-five',
    shipId: 'xwing',
    name: 'Red Five Classic',
    shortLabel: 'Red Five',
    swatchHex: '#d6332c',
    primary: 0xe7eaf0,
    secondary: 0xd9dde4,
    accent: 0xd6332c,
    darkFrame: 0x353b47,
    laserColor: 0xff2b2b,
    droidBody: 0xf2f5fa,
    droidTrim: 0x1d5bd6,
  },
  {
    id: 'black-one',
    shipId: 'xwing',
    name: "Poe's Black One",
    shortLabel: 'Black One',
    swatchHex: '#1f232c',
    primary: 0x1e222b,
    secondary: 0x2d3340,
    accent: 0xf26b1d,
    darkFrame: 0x151820,
    laserColor: 0xff5a26,
    droidBody: 0xf4f6f9,
    droidTrim: 0xf26b1d,
  },
  {
    id: 'blue-squadron',
    shipId: 'xwing',
    name: 'Blue Squadron',
    shortLabel: 'Blue Leader',
    swatchHex: '#2567d8',
    primary: 0x2567d8,
    secondary: 0xeaf0f8,
    accent: 0x5cc8ff,
    darkFrame: 0x2a3342,
    laserColor: 0x38d9ff,
    droidBody: 0xf2f5fa,
    droidTrim: 0x2567d8,
  },
  {
    id: 'jedi-custom',
    shipId: 'xwing',
    name: 'Purple Ace Custom',
    shortLabel: 'Purple Ace',
    swatchHex: '#8d3be8',
    primary: 0x7b33d6,
    secondary: 0xebedf5,
    accent: 0xf5b922,
    darkFrame: 0x282438,
    laserColor: 0xc95cff,
    droidBody: 0xf5b922,
    droidTrim: 0x7b33d6,
  },

  // --- TIE Fighter Themes ---
  {
    id: 'tie-imperial',
    shipId: 'tie',
    name: 'Imperial TIE Fighter',
    shortLabel: 'Imperial Grey',
    swatchHex: '#7d8a9c',
    primary: 0x7d8a9c,
    secondary: 0x171b24,
    accent: 0x9aa7ba,
    darkFrame: 0x232833,
    laserColor: 0x3bff4c,
    droidBody: 0x7d8a9c,
    droidTrim: 0x3bff4c,
  },
  {
    id: 'tie-first-order',
    shipId: 'tie',
    name: 'First Order Special Ops',
    shortLabel: 'Special Forces',
    swatchHex: '#d92626',
    primary: 0x222630,
    secondary: 0x12151c,
    accent: 0xd92626,
    darkFrame: 0x181b22,
    laserColor: 0x42ff55,
    droidBody: 0x222630,
    droidTrim: 0xd92626,
  },
  {
    id: 'tie-baron',
    shipId: 'tie',
    name: '181st Baron Ace',
    shortLabel: 'Baron Crimson',
    swatchHex: '#4f5a6e',
    primary: 0x4f5a6e,
    secondary: 0x161922,
    accent: 0xe63b2e,
    darkFrame: 0x202530,
    laserColor: 0x4dff64,
    droidBody: 0x4f5a6e,
    droidTrim: 0xe63b2e,
  },

  // --- A-Wing Themes ---
  {
    id: 'awing-phoenix',
    shipId: 'awing',
    name: 'Phoenix Red A-Wing',
    shortLabel: 'Phoenix Red',
    swatchHex: '#d42c34',
    primary: 0xd42c34,
    secondary: 0xeaeef5,
    accent: 0xf2b929,
    darkFrame: 0x2c3240,
    laserColor: 0xff3b3b,
    droidBody: 0xeaeef5,
    droidTrim: 0xd42c34,
  },
  {
    id: 'awing-blue',
    shipId: 'awing',
    name: 'Resistance Blue A-Wing',
    shortLabel: 'Resistance Blue',
    swatchHex: '#2368d9',
    primary: 0x2368d9,
    secondary: 0xecf1f8,
    accent: 0x5cc8ff,
    darkFrame: 0x252e3d,
    laserColor: 0x38e4ff,
    droidBody: 0xecf1f8,
    droidTrim: 0x2368d9,
  },
  {
    id: 'awing-green',
    shipId: 'awing',
    name: 'Green Squadron A-Wing',
    shortLabel: 'Green Leader',
    swatchHex: '#239e52',
    primary: 0x239e52,
    secondary: 0xe8edf2,
    accent: 0xf5d038,
    darkFrame: 0x24332a,
    laserColor: 0x48ff6a,
    droidBody: 0xe8edf2,
    droidTrim: 0x239e52,
  },
];

export function getThemesForShip(shipId: ShipId): ShipTheme[] {
  return SHIP_THEMES.filter((t) => t.shipId === shipId);
}

/**
 * Easy-to-tweak global combat & world constants
 */
export const FLIGHT_CONFIG = {
  autoLevelStrength: 0, // Pure 6-DOF space flight — ship stays at whatever roll angle you release at!
  laserSpeed: 315,
  laserLifetime: 1.7,
  torpedoSpeed: 155,
  torpedoLifetime: 4.5,
  torpedoBlastRadius: 26,
  shieldRegenDelay: 4.0,
  shieldRegenRate: 14, // Per second
  arenaRadius: 440,
};

export interface RadarBlip {
  dx: number;
  dz: number;
  kind: 'drone' | 'asteroid' | 'ring' | 'enemy' | 'ally' | 'turret' | 'objective';
}

export interface CockpitUpdateState {
  pitch: number;
  roll: number;
  throttle01: number;
  boosting: boolean;
  firing: boolean;
  speed: number;
  score: number;
  shields01: number;
  hull01: number;
  torpedoReady01: number;
  torpedoCooldownRemaining: number;
  boostEnergy01: number;
  boostOverheated: boolean;
  hyperspaceActive: boolean;
  objectiveText?: string;
}

/**
 * Common interface implemented by every playable brick starfighter cockpit!
 */
export interface StarfighterCockpit {
  readonly shipId: ShipId;
  readonly root: THREE.Group;
  readonly cannonCount: number;
  sFoilsOpen: boolean;

  applyTheme(theme: ShipTheme): void;
  toggleSFoils(): boolean;
  triggerDroidExcitement(): void;
  triggerShieldFlash(colorHex?: number): void;
  triggerShieldBreach(): void;
  triggerShieldOnline(): void;
  getLaserMuzzleWorldPosition(cannonIndex: number, out: THREE.Vector3): THREE.Vector3;
  getTorpedoMuzzleWorldPosition(out: THREE.Vector3): THREE.Vector3;
  flashMuzzle(cannonIndex: number): void;
  setReticleLocked(locked: boolean): void;
  update(dt: number, state: CockpitUpdateState, radarBlips: RadarBlip[]): void;
}
