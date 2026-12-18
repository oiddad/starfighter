import * as THREE from 'three';

export type LevelId = 'death-star-trench' | 'asteroid-field';
export type DifficultyId = 'padawan' | 'pilot' | 'ace';

export interface DifficultyConfig {
  id: DifficultyId;
  label: string;
  enemyFireRateMul: number;
  enemyDamage: number;
  enemyAccuracySpread: number; // Radians of intentional spread (higher = gentler for kids!)
  turretFireInterval: number;
  turretDamage: number;
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyConfig> = {
  padawan: {
    id: 'padawan',
    label: 'Padawan (Kid-Friendly)',
    enemyFireRateMul: 0.6,
    enemyDamage: 7,
    enemyAccuracySpread: 0.14,
    turretFireInterval: 2.6,
    turretDamage: 8,
  },
  pilot: {
    id: 'pilot',
    label: 'Pilot (Balanced)',
    enemyFireRateMul: 1.0,
    enemyDamage: 12,
    enemyAccuracySpread: 0.085,
    turretFireInterval: 1.75,
    turretDamage: 13,
  },
  ace: {
    id: 'ace',
    label: 'Ace (Intense)',
    enemyFireRateMul: 1.45,
    enemyDamage: 18,
    enemyAccuracySpread: 0.045,
    turretFireInterval: 1.15,
    turretDamage: 18,
  },
};

export interface MissionTarget {
  id: string;
  kind: 'tie-ai' | 'turret' | 'exhaust-port' | 'drone' | 'asteroid';
  position: THREE.Vector3;
  radius: number;
  alive: boolean;
  requiresTorpedo?: boolean;
}

export interface HostileFireEvent {
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  color: number;
  damage: number;
  speed: number;
}
