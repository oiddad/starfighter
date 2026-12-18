import * as THREE from 'three';

export interface ObjectiveWaypoint {
  id: string;
  label: string;
  position: THREE.Vector3;
  colorHex: number;
  /** Subtle pulsing emphasis for primary target */
  pulse?: boolean;
}

interface WaypointSlot {
  group: THREE.Group;
  outerRing: THREE.Mesh;
  outerMat: THREE.MeshBasicMaterial;
  innerRing: THREE.Mesh;
  innerMat: THREE.MeshBasicMaterial;
  labelCanvas: HTMLCanvasElement;
  labelCtx: CanvasRenderingContext2D;
  labelTex: THREE.CanvasTexture;
  labelSprite: THREE.Sprite;
  lastText: string;
}

/**
 * World-space 3D holographic objective trackers visible directly in your view (VR & Desktop!).
 * Renders faint glowing diamond outlines + crisp label & distance readouts through walls/distance
 * so you always know exactly where Shield Generators, Trench Entry, or the Exhaust Port are!
 */
export class ObjectiveWaypointsHud {
  public readonly root = new THREE.Group();
  private slots: WaypointSlot[] = [];
  private readonly maxSlots = 6;
  private pulseClock = 0;

  constructor() {
    const outerGeo = new THREE.RingGeometry(0.86, 1.0, 4);
    const innerGeo = new THREE.RingGeometry(0.46, 0.56, 4);

    for (let i = 0; i < this.maxSlots; i++) {
      const group = new THREE.Group();
      group.visible = false;

      const outerMat = new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
        transparent: true,
        opacity: 0.62,
        depthTest: false,
        side: THREE.DoubleSide,
      });
      const outerRing = new THREE.Mesh(outerGeo, outerMat);
      outerRing.renderOrder = 14;
      group.add(outerRing);

      const innerMat = new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
        transparent: true,
        opacity: 0.42,
        depthTest: false,
        side: THREE.DoubleSide,
      });
      const innerRing = new THREE.Mesh(innerGeo, innerMat);
      innerRing.renderOrder = 14;
      group.add(innerRing);

      const labelCanvas = document.createElement('canvas');
      labelCanvas.width = 256;
      labelCanvas.height = 64;
      const labelCtx = labelCanvas.getContext('2d')!;
      const labelTex = new THREE.CanvasTexture(labelCanvas);
      labelTex.colorSpace = THREE.SRGBColorSpace;

      const labelSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: labelTex,
          transparent: true,
          opacity: 0.86,
          depthTest: false,
        }),
      );
      labelSprite.position.set(0, -1.55, 0);
      labelSprite.scale.set(4.2, 1.05, 1);
      labelSprite.renderOrder = 15;
      group.add(labelSprite);

      this.root.add(group);
      this.slots.push({
        group,
        outerRing,
        outerMat,
        innerRing,
        innerMat,
        labelCanvas,
        labelCtx,
        labelTex,
        labelSprite,
        lastText: '',
      });
    }
  }

  public update(dt: number, shipPos: THREE.Vector3, waypoints: ObjectiveWaypoint[]): void {
    this.pulseClock += dt * 4.5;

    for (let i = 0; i < this.maxSlots; i++) {
      const slot = this.slots[i];
      const wp = waypoints[i];
      if (!wp) {
        slot.group.visible = false;
        continue;
      }

      slot.group.visible = true;
      slot.group.position.copy(wp.position);
      slot.group.lookAt(shipPos);

      const dist = shipPos.distanceTo(wp.position);
      // Maintain a consistent, easy-to-read angular size whether 80m or 2,500m away!
      const pulseFactor = wp.pulse ? 1 + Math.sin(this.pulseClock) * 0.1 : 1;
      const worldScale = Math.max(5.5, dist * 0.038) * pulseFactor;
      slot.group.scale.setScalar(worldScale);

      slot.outerMat.color.setHex(wp.colorHex);
      slot.innerMat.color.setHex(wp.colorHex);
      slot.outerMat.opacity = wp.pulse ? 0.56 + 0.2 * Math.sin(this.pulseClock) : 0.54;
      slot.innerMat.opacity = 0.36;

      // Redraw crisp label + distance text only when rounded distance changes (saves Quest 2 CPU!)
      const distText = dist >= 1000 ? `${(dist / 1000).toFixed(1)}km` : `${Math.round(dist)}m`;
      const fullText = `${wp.label} ${distText}`;
      if (fullText !== slot.lastText) {
        slot.lastText = fullText;
        this.redrawLabel(slot, wp.label, distText, wp.colorHex);
      }
    }
  }

  private redrawLabel(slot: WaypointSlot, label: string, distText: string, colorHex: number): void {
    const ctx = slot.labelCtx;
    ctx.clearRect(0, 0, 256, 64);

    const cssColor = '#' + colorHex.toString(16).padStart(6, '0');
    ctx.fillStyle = 'rgba(6, 14, 28, 0.62)';
    ctx.fillRect(16, 8, 224, 48);
    ctx.strokeStyle = cssColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 8, 224, 48);

    ctx.fillStyle = cssColor;
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, 128, 30);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 17px monospace';
    ctx.fillText(distText, 128, 50);

    slot.labelTex.needsUpdate = true;
  }
}
