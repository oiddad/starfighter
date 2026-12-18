import * as THREE from 'three';

/**
 * Glossy LEGO-inspired plastic material factory & GPU-instanced stud builder.
 * Using InstancedMesh for studs keeps Quest 2 WebXR locked at 72-90 FPS
 * even with hundreds of crisp 3D brick studs in the cockpit & exterior.
 */

export const STUD_UNIT = 0.08; // 1 brick stud pitch = 8 cm in cockpit scale
export const STUD_RADIUS = STUD_UNIT * 0.31;
export const STUD_HEIGHT = STUD_UNIT * 0.22;

const sharedStudGeo = new THREE.CylinderGeometry(
  STUD_RADIUS,
  STUD_RADIUS,
  STUD_HEIGHT,
  12,
);

const sharedBoxCache = new Map<string, THREE.BoxGeometry>();

export function getBrickBoxGeometry(w: number, h: number, d: number): THREE.BoxGeometry {
  const key = `${w.toFixed(4)}_${h.toFixed(4)}_${d.toFixed(4)}`;
  let geo = sharedBoxCache.get(key);
  if (!geo) {
    geo = new THREE.BoxGeometry(w, h, d);
    sharedBoxCache.set(key, geo);
  }
  return geo;
}

export function createPlasticMaterial(color: number, options?: {
  roughness?: number;
  metalness?: number;
  emissive?: number;
  emissiveIntensity?: number;
  transparent?: boolean;
  opacity?: number;
}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: options?.roughness ?? 0.24,
    metalness: options?.metalness ?? 0.06,
    emissive: options?.emissive ?? 0x000000,
    emissiveIntensity: options?.emissiveIntensity ?? 0,
    transparent: options?.transparent ?? false,
    opacity: options?.opacity ?? 1,
  });
}

export function createTranslucentGlowMaterial(color: number, intensity = 1.4): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.12,
    metalness: 0.05,
    transparent: true,
    opacity: 0.88,
  });
}

interface StudRecord {
  matrix: THREE.Matrix4;
}

/**
 * Collects top-stud transforms grouped by material, then bakes each group
 * into a single InstancedMesh attached to a parent Object3D.
 */
export class StudBatcher {
  private buckets = new Map<THREE.Material, StudRecord[]>();

  addStud(material: THREE.Material, x: number, y: number, z: number, rotX = 0, rotZ = 0, scale = 1): void {
    let list = this.buckets.get(material);
    if (!list) {
      list = [];
      this.buckets.set(material, list);
    }
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, 0, rotZ));
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      q,
      new THREE.Vector3(scale, scale, scale),
    );
    list.push({ matrix: m });
  }

  /** Adds a grid of circular brick studs along the top face of a brick */
  addStudGrid(
    material: THREE.Material,
    cx: number,
    topY: number,
    cz: number,
    width: number,
    depth: number,
    pitch = STUD_UNIT,
    scale = 1,
  ): void {
    const cols = Math.max(1, Math.floor(width / pitch));
    const rows = Math.max(1, Math.floor(depth / pitch));
    const startX = cx - ((cols - 1) * pitch) * 0.5;
    const startZ = cz - ((rows - 1) * pitch) * 0.5;
    const studY = topY + (STUD_HEIGHT * scale) * 0.5;

    for (let ix = 0; ix < cols; ix++) {
      for (let iz = 0; iz < rows; iz++) {
        this.addStud(material, startX + ix * pitch, studY, startZ + iz * pitch, 0, 0, scale);
      }
    }
  }

  bakeInto(parent: THREE.Object3D): THREE.InstancedMesh[] {
    const meshes: THREE.InstancedMesh[] = [];
    for (const [material, records] of this.buckets.entries()) {
      if (records.length === 0) continue;
      const inst = new THREE.InstancedMesh(sharedStudGeo, material, records.length);
      for (let i = 0; i < records.length; i++) {
        inst.setMatrixAt(i, records[i].matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.frustumCulled = false;
      parent.add(inst);
      meshes.push(inst);
    }
    this.buckets.clear();
    return meshes;
  }
}

export interface AddBrickOptions {
  studs?: boolean;
  studPitch?: number;
  studScale?: number;
  rotX?: number;
  rotY?: number;
  rotZ?: number;
}

/**
 * Helper to create a glossy plastic brick and optionally register its top studs.
 */
export function addBrick(
  parent: THREE.Object3D,
  batcher: StudBatcher | null,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  material: THREE.Material,
  opts: AddBrickOptions = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(getBrickBoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  if (opts.rotX) mesh.rotation.x = opts.rotX;
  if (opts.rotY) mesh.rotation.y = opts.rotY;
  if (opts.rotZ) mesh.rotation.z = opts.rotZ;
  parent.add(mesh);

  if (opts.studs && batcher && !opts.rotX && !opts.rotY && !opts.rotZ) {
    batcher.addStudGrid(
      material,
      x,
      y + h * 0.5,
      z,
      w,
      d,
      opts.studPitch ?? STUD_UNIT,
      opts.studScale ?? 1,
    );
  }

  return mesh;
}

/**
 * Builds a playful rounded-stud translucent glow button for the brick cockpit dashboard.
 */
export function createGlowStudButton(color: number, radius = 0.032): {
  group: THREE.Group;
  material: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  const baseMat = createPlasticMaterial(0x232833, { roughness: 0.35 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.15, radius * 1.2, 0.014, 14), baseMat);
  group.add(base);

  const material = createTranslucentGlowMaterial(color, 1.3);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.024, 16), material);
  cap.position.y = 0.016;
  group.add(cap);

  const topStud = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.55, radius * 0.55, 0.01, 12), material);
  topStud.position.y = 0.031;
  group.add(topStud);

  return { group, material };
}
