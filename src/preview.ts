import {
  CanvasTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshLambertMaterial,
  NearestFilter,
  NoToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';

type FaceName = 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom';

interface FacePatch {
  readonly name: FaceName;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface PreviewBlock {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  /** Centre in the model's 32-pixel-high space (x, y, z). */
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly faces: readonly FacePatch[];
}

const HEAD_FACES: FacePatch[] = [
  { name: 'top', x: 8, y: 0, w: 8, h: 8 },
  { name: 'bottom', x: 16, y: 0, w: 8, h: 8 },
  { name: 'right', x: 0, y: 8, w: 8, h: 8 },
  { name: 'front', x: 8, y: 8, w: 8, h: 8 },
  { name: 'left', x: 16, y: 8, w: 8, h: 8 },
  { name: 'back', x: 24, y: 8, w: 8, h: 8 },
];
const TORSO_FACES: FacePatch[] = [
  { name: 'top', x: 20, y: 16, w: 8, h: 4 },
  { name: 'bottom', x: 28, y: 16, w: 8, h: 4 },
  { name: 'right', x: 16, y: 20, w: 4, h: 12 },
  { name: 'front', x: 20, y: 20, w: 8, h: 12 },
  { name: 'left', x: 28, y: 20, w: 4, h: 12 },
  { name: 'back', x: 32, y: 20, w: 8, h: 12 },
];
function limbFaces(originX: number, originY: number): FacePatch[] {
  return [
    { name: 'top', x: originX + 4, y: originY, w: 4, h: 4 },
    { name: 'bottom', x: originX + 8, y: originY, w: 4, h: 4 },
    { name: 'right', x: originX, y: originY + 4, w: 4, h: 12 },
    { name: 'front', x: originX + 4, y: originY + 4, w: 4, h: 12 },
    { name: 'left', x: originX + 8, y: originY + 4, w: 4, h: 12 },
    { name: 'back', x: originX + 12, y: originY + 4, w: 4, h: 12 },
  ];
}

// The preview faces +Z. Anatomical right is therefore at world -X.
export const PREVIEW_MODEL: readonly PreviewBlock[] = [
  { width: 8, height: 8, depth: 8, cx: 0, cy: 28, cz: 0, faces: HEAD_FACES },
  { width: 8, height: 12, depth: 4, cx: 0, cy: 18, cz: 0, faces: TORSO_FACES },
  { width: 4, height: 12, depth: 4, cx: -6, cy: 18, cz: 0, faces: limbFaces(40, 16) },
  { width: 4, height: 12, depth: 4, cx: 6, cy: 18, cz: 0, faces: limbFaces(32, 48) },
  { width: 4, height: 12, depth: 4, cx: -2, cy: 6, cz: 0, faces: limbFaces(0, 16) },
  { width: 4, height: 12, depth: 4, cx: 2, cy: 6, cz: 0, faces: limbFaces(16, 48) },
];

const TARGET_Y = 16;
// At a 30° vertical FOV this shows about 35.4 model pixels at the target:
// the 32-pixel character fits with a small margin on a phone-sized viewport.
const CAMERA_RADIUS = 68;
const DEFAULT_YAW = 0;
const DEFAULT_PITCH = 0.14;

/**
 * The quad that carries each face must have the box face's real dimensions.
 * In particular, top and bottom span width x depth (not width x height); using
 * the block's height there produces oversized flaps at the neck and crotch.
 */
export function previewPlaneSize(
  width: number,
  height: number,
  depth: number,
  face: FaceName,
): { width: number; height: number } {
  if (face === 'top' || face === 'bottom') return { width, height: depth };
  if (face === 'right' || face === 'left') return { width: depth, height };
  return { width, height };
}

/**
 * Self-contained Fluent-styled viewer. It uses only simple planes and a
 * normalized base-layer canvas; no models or assets from the game mod are
 * included. If WebGL is unavailable it falls back to a flat 64 x 64 canvas.
 */
export class BlockPreview {
  readonly webglAvailable: boolean;
  private renderer?: WebGLRenderer;
  private readonly scene?: Scene;
  private readonly camera?: PerspectiveCamera;
  private readonly character?: Group;
  private readonly textureCanvas?: HTMLCanvasElement;
  private readonly texture?: CanvasTexture;
  private readonly lighting: Array<DirectionalLight | HemisphereLight> = [];
  private resizeObserver?: ResizeObserver;
  private yaw = DEFAULT_YAW;
  private pitch = DEFAULT_PITCH;
  private pointerId: number | null = null;
  private lastX = 0;
  private lastY = 0;

  constructor(
    private readonly viewport: HTMLCanvasElement,
    private readonly fallback: HTMLCanvasElement,
  ) {
    this.webglAvailable = this.initWebGl();
    if (this.webglAvailable) {
      this.viewport.hidden = false;
      this.fallback.hidden = true;
      this.attachControls();
    } else {
      this.viewport.hidden = true;
      this.fallback.hidden = false;
    }
  }

  private initWebGl(): boolean {
    try {
      this.renderer = new WebGLRenderer({
        canvas: this.viewport,
        antialias: true,
        alpha: true,
        powerPreference: 'low-power',
      });
      this.renderer.outputColorSpace = SRGBColorSpace;
      this.renderer.toneMapping = NoToneMapping;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 64;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('2D canvas unavailable');
      context.fillStyle = '#c9d3df';
      context.fillRect(0, 0, 64, 64);
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      texture.magFilter = NearestFilter;
      texture.minFilter = NearestFilter;
      texture.generateMipmaps = false;
      texture.flipY = true;
      Object.assign(this, { textureCanvas: canvas, texture });

      const scene = new Scene();
      const camera = new PerspectiveCamera(30, 1, 0.1, 300);
      camera.position.set(0, TARGET_Y, CAMERA_RADIUS);
      camera.lookAt(0, TARGET_Y, 0);
      Object.assign(this, { scene, camera });

      const material = new MeshLambertMaterial({ map: texture });
      const character = new Group();
      character.scale.setScalar(1);
      for (const block of PREVIEW_MODEL) {
        for (const face of block.faces) {
          const mesh = this.makeFace(block, face, material);
          character.add(mesh);
        }
      }
      character.visible = false;
      scene.add(character);
      Object.assign(this, { character });

      scene.add(new HemisphereLight(0xffffff, 0x6b7683, 2.0));
      const key = new DirectionalLight(0xffffff, 2.2);
      key.position.set(-3, 6, 8);
      scene.add(key);
      this.lighting.push(key);

      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.viewport.parentElement ?? this.viewport);
      this.resize();
      this.applyOrbit();
      this.renderer.render(scene, camera);
      return true;
    } catch {
      this.renderer?.dispose();
      this.renderer = undefined;
      return false;
    }
  }

  private makeFace(block: PreviewBlock, face: FacePatch, material: MeshLambertMaterial): Mesh {
    const plane = previewPlaneSize(block.width, block.height, block.depth, face.name);
    const planeWidth = plane.width;
    const planeHeight = plane.height;
    let x = block.cx;
    let y = block.cy;
    let z = block.cz;
    switch (face.name) {
      case 'front':
        z += block.depth / 2;
        break;
      case 'back':
        z -= block.depth / 2;
        break;
      case 'right':
        x -= block.width / 2;
        break;
      case 'left':
        x += block.width / 2;
        break;
      case 'top':
        y += block.height / 2;
        break;
      case 'bottom':
        y -= block.height / 2;
        break;
    }
    const geometry = new PlaneGeometry(planeWidth, planeHeight);
    const positions = geometry.getAttribute('position');
    const uv = geometry.getAttribute('uv');
    const uLeft = face.x / 64;
    const uRight = (face.x + face.w) / 64;
    const vTop = 1 - face.y / 64;
    const vBottom = 1 - (face.y + face.h) / 64;
    for (let i = 0; i < positions.count; i++) {
      const px = positions.getX(i);
      const py = positions.getY(i);
      const fx = (px + planeWidth / 2) / planeWidth;
      const fy = (planeHeight / 2 - py) / planeHeight;
      uv.setXY(i, uLeft + fx * (uRight - uLeft), vTop - fy * (vTop - vBottom));
    }
    uv.needsUpdate = true;
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    if (face.name === 'back') mesh.rotation.y = Math.PI;
    if (face.name === 'right') mesh.rotation.y = -Math.PI / 2;
    if (face.name === 'left') mesh.rotation.y = Math.PI / 2;
    if (face.name === 'top') mesh.rotation.x = -Math.PI / 2;
    if (face.name === 'bottom') mesh.rotation.x = Math.PI / 2;
    return mesh;
  }

  private attachControls(): void {
    this.viewport.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      this.pointerId = event.pointerId;
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      this.viewport.setPointerCapture(event.pointerId);
      this.viewport.style.cursor = 'grabbing';
    });
    this.viewport.addEventListener('pointermove', (event) => {
      if (this.pointerId !== event.pointerId) return;
      const dx = event.clientX - this.lastX;
      const dy = event.clientY - this.lastY;
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      this.rotateBy(dx, dy);
    });
    const release = (event: PointerEvent) => {
      if (this.pointerId !== event.pointerId) return;
      this.pointerId = null;
      this.viewport.style.cursor = 'grab';
    };
    this.viewport.addEventListener('pointerup', release);
    this.viewport.addEventListener('pointercancel', release);
    this.viewport.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft') this.rotateBy(-18, 0);
      else if (event.key === 'ArrowRight') this.rotateBy(18, 0);
      else if (event.key === 'ArrowUp') this.rotateBy(0, -14);
      else if (event.key === 'ArrowDown') this.rotateBy(0, 14);
      else if (event.key === 'Home') this.front();
      else return;
      event.preventDefault();
    });
    this.viewport.style.cursor = 'grab';
  }

  private rotateBy(dx: number, dy: number): void {
    this.yaw -= dx * 0.011;
    this.pitch = Math.max(-0.35, Math.min(0.75, this.pitch + dy * 0.008));
    this.applyOrbit();
    this.draw();
  }

  private applyOrbit(): void {
    if (!this.camera) return;
    const cosPitch = Math.cos(this.pitch);
    this.camera.position.set(
      Math.sin(this.yaw) * cosPitch * CAMERA_RADIUS,
      TARGET_Y + Math.sin(this.pitch) * CAMERA_RADIUS,
      Math.cos(this.yaw) * cosPitch * CAMERA_RADIUS,
    );
    this.camera.lookAt(0, TARGET_Y, 0);
  }

  private resize(): void {
    if (!this.renderer || !this.camera) return;
    const host = this.viewport.parentElement;
    if (!host) return;
    const width = Math.max(1, Math.floor(host.clientWidth));
    const height = Math.max(1, Math.floor(host.clientHeight));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  private draw(): void {
    if (this.scene && this.camera && this.renderer) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  setSkin(atlas: Uint8Array): void {
    if (this.webglAvailable && this.texture && this.textureCanvas) {
      const context = this.textureCanvas.getContext('2d');
      if (context) {
        const image = context.createImageData(64, 64);
        image.data.set(atlas);
        context.putImageData(image, 0, 0);
        this.texture.needsUpdate = true;
        if (this.character) this.character.visible = true;
        this.draw();
      }
      return;
    }
    if (this.fallback.width !== 64 || this.fallback.height !== 64) {
      this.fallback.width = 64;
      this.fallback.height = 64;
    }
    const context = this.fallback.getContext('2d');
    if (!context) return;
    const image = context.createImageData(64, 64);
    image.data.set(atlas);
    context.putImageData(image, 0, 0);
    this.fallback.hidden = false;
    this.fallback.setAttribute('data-ready', 'true');
  }

  clear(): void {
    if (this.character) this.character.visible = false;
    if (this.fallback) {
      this.fallback.hidden = true;
      this.fallback.removeAttribute('data-ready');
    }
    this.draw();
  }

  front(): void {
    this.yaw = DEFAULT_YAW;
    this.pitch = DEFAULT_PITCH;
    this.applyOrbit();
    this.draw();
  }

  back(): void {
    this.yaw = Math.PI;
    this.pitch = DEFAULT_PITCH;
    this.applyOrbit();
    this.draw();
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    for (const light of this.lighting) light.dispose?.();
    this.texture?.dispose();
    this.renderer?.dispose();
  }
}
