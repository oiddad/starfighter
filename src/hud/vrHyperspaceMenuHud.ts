import * as THREE from 'three';

export type HyperspaceMenuAction = 'replay' | 'asteroids' | 'hangar';

interface MenuButtonRect {
  action: HyperspaceMenuAction;
  label: string;
  accent: string;
  /** Canvas pixel coordinates (W=512, H=340) */
  x: number;
  y: number;
  w: number;
  h: number;
}

const CANVAS_W = 512;
const CANVAS_H = 340;
const PANEL_W = 0.72;
const PANEL_H = 0.478;

/**
 * 3D Holographic Hyperspace Victory Menu shown inside Meta Quest 2 VR!
 * Supports true right-handed WebXR laser-pointer raycasting + Right Trigger click,
 * with glowing hover highlights and a cursor dot on the panel.
 */
export class VrHyperspaceMenuHud {
  public readonly root = new THREE.Group();
  public readonly mesh: THREE.Mesh;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private lastScore = -1;
  private lastHovered: HyperspaceMenuAction | null = null;
  public hoveredAction: HyperspaceMenuAction | null = null;

  // Laser pointer ray & glowing hit dot in world space (added directly to scene!)
  public readonly pointerGroup = new THREE.Group();
  private laserLine: THREE.Line;
  private laserDot: THREE.Mesh;
  private laserPositions: Float32Array;
  private raycaster = new THREE.Raycaster();
  private tmpMat = new THREE.Matrix4();
  private tmpOrigin = new THREE.Vector3();
  private tmpDir = new THREE.Vector3();
  private tmpEnd = new THREE.Vector3();

  private readonly buttons: MenuButtonRect[] = [
    { action: 'replay', label: 'REPLAY DEATH STAR', accent: '#48ff84', x: 46, y: 158, w: 420, h: 48 },
    { action: 'asteroids', label: 'ASTEROID PLAYGROUND', accent: '#38e8ff', x: 46, y: 218, w: 420, h: 48 },
    { action: 'hangar', label: 'RETURN TO HANGAR', accent: '#ffaa58', x: 46, y: 278, w: 420, h: 48 },
  ];

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;

    const mat = new THREE.MeshBasicMaterial({
      map: this.tex,
      transparent: true,
      opacity: 0.94,
      depthTest: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_W, PANEL_H), mat);
    this.mesh.position.set(0, 0.04, -0.86);
    this.mesh.renderOrder = 20;
    this.root.add(this.mesh);
    this.root.visible = false;

    // Right-hand WebXR laser pointer ray (world space)
    this.laserPositions = new Float32Array(6);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(this.laserPositions, 3));
    this.laserLine = new THREE.Line(
      lineGeo,
      new THREE.LineBasicMaterial({
        color: 0x38e8ff,
        transparent: true,
        opacity: 0.92,
        depthTest: false,
      }),
    );
    this.laserLine.renderOrder = 22;
    this.laserLine.frustumCulled = false;

    this.laserDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.011, 10, 10),
      new THREE.MeshBasicMaterial({
        color: 0xffe042,
        depthTest: false,
      }),
    );
    this.laserDot.renderOrder = 23;
    this.laserDot.visible = false;

    this.pointerGroup.add(this.laserLine, this.laserDot);
    this.pointerGroup.visible = false;
  }

  public setVisible(visible: boolean, score: number): void {
    this.root.visible = visible;
    if (!visible) {
      this.pointerGroup.visible = false;
      this.laserDot.visible = false;
      this.hoveredAction = null;
      this.lastHovered = null;
      return;
    }
    this.redraw(score, this.hoveredAction);
  }

  /**
   * Raycasts the right-handed Quest 2 controller's targetRaySpace against the 3D menu panel.
   * Returns true if the hovered button changed this frame (for subtle haptic tick feedback!).
   */
  public updatePointer(
    renderer: THREE.WebGLRenderer,
    seatOffsetGroup: THREE.Group,
    score: number,
  ): boolean {
    if (!this.root.visible || !renderer.xr.isPresenting) {
      this.pointerGroup.visible = false;
      return false;
    }

    const session = renderer.xr.getSession();
    const frame = renderer.xr.getFrame();
    const refSpace = renderer.xr.getReferenceSpace();
    if (!session || !frame || !refSpace) {
      this.pointerGroup.visible = false;
      return false;
    }

    // Prefer right-handed controller (fallback to any controller with targetRaySpace)
    let rightSource: XRInputSource | null = null;
    for (const src of session.inputSources) {
      if (src.handedness === 'right' && src.targetRaySpace) {
        rightSource = src;
        break;
      }
      if (!rightSource && src.targetRaySpace) {
        rightSource = src;
      }
    }

    if (!rightSource) {
      this.pointerGroup.visible = false;
      return false;
    }

    const pose = frame.getPose(rightSource.targetRaySpace, refSpace);
    if (!pose) {
      this.pointerGroup.visible = false;
      return false;
    }

    // Convert controller ray pose from XR reference space -> world space via seatOffsetGroup
    this.tmpMat.fromArray(pose.transform.matrix);
    seatOffsetGroup.updateMatrixWorld(true);
    this.tmpMat.premultiply(seatOffsetGroup.matrixWorld);

    this.tmpOrigin.setFromMatrixPosition(this.tmpMat);
    // WebXR targetRaySpace points down local -Z
    this.tmpDir.set(0, 0, -1).transformDirection(this.tmpMat).normalize();

    this.mesh.updateMatrixWorld(true);
    this.raycaster.set(this.tmpOrigin, this.tmpDir);
    const hits = this.raycaster.intersectObject(this.mesh, false);

    let newHover: HyperspaceMenuAction | null = null;
    this.tmpEnd.copy(this.tmpOrigin).addScaledVector(this.tmpDir, 1.4);

    if (hits.length > 0) {
      const hit = hits[0];
      this.tmpEnd.copy(hit.point);
      this.laserDot.position.copy(hit.point);
      this.laserDot.visible = true;

      if (hit.uv) {
        const px = hit.uv.x * CANVAS_W;
        const py = (1 - hit.uv.y) * CANVAS_H;
        for (const btn of this.buttons) {
          if (px >= btn.x && px <= btn.x + btn.w && py >= btn.y && py <= btn.y + btn.h) {
            newHover = btn.action;
            break;
          }
        }
      }
    } else {
      this.laserDot.visible = false;
    }

    // Update visible laser beam segment
    this.laserPositions[0] = this.tmpOrigin.x;
    this.laserPositions[1] = this.tmpOrigin.y;
    this.laserPositions[2] = this.tmpOrigin.z;
    this.laserPositions[3] = this.tmpEnd.x;
    this.laserPositions[4] = this.tmpEnd.y;
    this.laserPositions[5] = this.tmpEnd.z;
    this.laserLine.geometry.attributes.position.needsUpdate = true;
    this.pointerGroup.visible = true;

    const changed = newHover !== this.lastHovered;
    this.hoveredAction = newHover;
    if (changed || score !== this.lastScore) {
      this.lastHovered = newHover;
      this.redraw(score, newHover);
    }
    return changed && newHover !== null;
  }

  private redraw(score: number, hovered: HyperspaceMenuAction | null): void {
    this.lastScore = score;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // Translucent cobalt hyperspace glass panel
    ctx.fillStyle = 'rgba(5, 16, 40, 0.9)';
    ctx.fillRect(6, 6, CANVAS_W - 12, CANVAS_H - 12);
    ctx.strokeStyle = '#38e8ff';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, CANVAS_W - 12, CANVAS_H - 12);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe042';
    ctx.font = 'bold 30px monospace';
    ctx.fillText('DEATH STAR DESTROYED!', CANVAS_W * 0.5, 48);

    ctx.fillStyle = '#8eeeff';
    ctx.font = 'bold 17px monospace';
    ctx.fillText('POINT RIGHT CONTROLLER & PULL TRIGGER', CANVAS_W * 0.5, 80);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px monospace';
    ctx.fillText(`SCORE: ${score}`, CANVAS_W * 0.5, 120);

    ctx.strokeStyle = 'rgba(56, 232, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(36, 138);
    ctx.lineTo(CANVAS_W - 36, 138);
    ctx.stroke();

    // Draw interactive buttons with bright hover highlight!
    for (const btn of this.buttons) {
      const isHover = hovered === btn.action;
      ctx.fillStyle = isHover ? 'rgba(255, 224, 66, 0.28)' : 'rgba(20, 42, 82, 0.72)';
      ctx.fillRect(btn.x, btn.y, btn.w, btn.h);

      ctx.strokeStyle = isHover ? '#ffe042' : btn.accent;
      ctx.lineWidth = isHover ? 4 : 2.5;
      ctx.strokeRect(btn.x, btn.y, btn.w, btn.h);

      ctx.fillStyle = isHover ? '#ffffff' : btn.accent;
      ctx.font = isHover ? 'bold 23px monospace' : 'bold 21px monospace';
      ctx.fillText(btn.label, btn.x + btn.w * 0.5, btn.y + 32);
    }

    this.tex.needsUpdate = true;
  }
}
