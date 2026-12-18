import * as THREE from 'three';

export interface ChecklistItem {
  text: string;
  status: 'done' | 'active' | 'pending';
}

/**
 * Diegetic semi-transparent Holographic Mission Checklist projected cleanly in the
 * upper-left VR cockpit canopy view (and mirrored on the Desktop overlay!).
 */
export class VrChecklistHud {
  public readonly mesh: THREE.Mesh;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private lastSignature = '';

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 440;
    this.canvas.height = 264;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;

    const mat = new THREE.MeshBasicMaterial({
      map: this.tex,
      transparent: true,
      opacity: 0.88,
      depthTest: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.192), mat);
    // Positioned cleanly in upper-left canopy periphery — readable at a glance without cluttering center aim!
    this.mesh.position.set(-0.34, 0.21, -0.72);
    this.mesh.rotation.y = 0.34;
    this.mesh.rotation.x = 0.12;
    this.mesh.renderOrder = 16;
  }

  public update(title: string, timerText: string, items: ChecklistItem[], visible: boolean): void {
    this.mesh.visible = visible;
    if (!visible) return;

    const sig = `${title}|${timerText}|${items.map((i) => i.status + i.text).join('|')}`;
    if (sig === this.lastSignature) return;
    this.lastSignature = sig;

    const ctx = this.ctx;
    const W = 440;
    const H = 264;
    ctx.clearRect(0, 0, W, H);

    // Translucent sci-fi fighter HUD glass background
    ctx.fillStyle = 'rgba(6, 16, 32, 0.72)';
    ctx.fillRect(4, 4, W - 8, H - 8);
    ctx.strokeStyle = 'rgba(56, 232, 255, 0.75)';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, W - 8, H - 8);

    // Header row: Mission title + bright countdown timer!
    ctx.fillStyle = '#38e8ff';
    ctx.font = 'bold 18px monospace';
    ctx.fillText(title, 16, 30);

    if (timerText) {
      ctx.fillStyle = '#ffe042';
      ctx.font = 'bold 22px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(timerText, W - 16, 31);
      ctx.textAlign = 'left';
    }

    ctx.strokeStyle = 'rgba(56, 232, 255, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(14, 42);
    ctx.lineTo(W - 14, 42);
    ctx.stroke();

    // Checklist rows
    let y = 72;
    for (const item of items) {
      if (item.status === 'done') {
        ctx.fillStyle = '#48ff84';
        ctx.font = 'bold 18px monospace';
        ctx.fillText(`[✓] ${item.text}`, 16, y);
      } else if (item.status === 'active') {
        ctx.fillStyle = 'rgba(255, 224, 66, 0.14)';
        ctx.fillRect(12, y - 20, W - 24, 28);
        ctx.fillStyle = '#ffe45e';
        ctx.font = 'bold 19px monospace';
        ctx.fillText(`[►] ${item.text}`, 16, y);
      } else {
        ctx.fillStyle = 'rgba(175, 200, 235, 0.55)';
        ctx.font = '17px monospace';
        ctx.fillText(`[ ] ${item.text}`, 16, y);
      }
      y += 38;
    }

    this.tex.needsUpdate = true;
  }
}
