import * as THREE from 'three';

/**
 * World-space 3D floating target-lock brackets that snap around the currently targeted
 * drone or asteroid — stereo-accurate and razor sharp inside Meta Quest 2 VR!
 */
export class TargetLockHud {
  public readonly root = new THREE.Group();
  private bracketMat: THREE.MeshBasicMaterial;
  private pulseTime = 0;

  constructor() {
    this.bracketMat = new THREE.MeshBasicMaterial({
      color: 0xffe042,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
    });

    // Build 4 crisp L-shaped corner brackets around a unit box (-1..1)
    const armLen = 0.42;
    const thick = 0.065;
    const corners = [
      [-1, 1],
      [1, 1],
      [-1, -1],
      [1, -1],
    ];

    for (const [cx, cy] of corners) {
      const hBar = new THREE.Mesh(new THREE.PlaneGeometry(armLen, thick), this.bracketMat);
      hBar.position.set(cx * (1 - armLen * 0.5), cy, 0);
      hBar.renderOrder = 12;
      this.root.add(hBar);

      const vBar = new THREE.Mesh(new THREE.PlaneGeometry(thick, armLen), this.bracketMat);
      vBar.position.set(cx, cy * (1 - armLen * 0.5), 0);
      vBar.renderOrder = 12;
      this.root.add(vBar);
    }

    this.root.visible = false;
  }

  public update(
    dt: number,
    shipPos: THREE.Vector3,
    targetPos: THREE.Vector3 | null,
    targetRadius: number,
    isDrone: boolean,
  ): void {
    if (!targetPos) {
      this.root.visible = false;
      return;
    }

    this.pulseTime += dt * 7;
    this.root.visible = true;
    this.root.position.copy(targetPos);
    this.root.lookAt(shipPos);

    // Keep bracket readable both up close and at long range
    const dist = shipPos.distanceTo(targetPos);
    const pulse = 1 + Math.sin(this.pulseTime) * 0.06;
    const scale = Math.max(targetRadius * 1.15, dist * 0.032) * pulse;
    this.root.scale.setScalar(scale);

    // Bright red-gold for drones, softer amber-cyan for asteroids
    this.bracketMat.color.setHex(isDrone ? 0xffe042 : 0x58e2ff);
  }
}
