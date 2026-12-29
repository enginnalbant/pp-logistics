import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { PortEnvironment3D } from './environment3D';
import { getLightingFXTextures } from './lightingFX';
import type {
  AccessMode,
  ContainerSpec,
  FrameSnapshot,
  FxEvent,
  MetricsSnapshot,
  PalletOrientation,
  PayloadVisual,
  SlotDef,
} from './types';

const FIXED = {
  BOX_H: 50,
  BOX_L: 240,
  BOX_W: 90,
  PALLET_H: 15,
  PALLET_L: 240,
  PALLET_W: 90,
};

interface PalletMeshRecord {
  slotIdx: number;
  boxCount: number;
  orientation: PalletOrientation;
  group: THREE.Group;
  boxes: THREE.Mesh[];
  highlightFrame: THREE.LineSegments;
}

interface FxRing {
  mesh: THREE.Mesh;
  age: number;
  duration: number;
  maxScale: number;
}

interface FxParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  duration: number;
}

interface HudItem {
  el: HTMLDivElement;
  pos: THREE.Vector3;
}

interface AnyRenderer {
  domElement: HTMLCanvasElement;
  setPixelRatio(value: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  shadowMap: { enabled: boolean; type?: THREE.ShadowMapType };
  toneMapping: THREE.ToneMapping;
  toneMappingExposure: number;
  dispose(): void;
}

const easeOutQuint = (t: number) => 1 - Math.pow(1 - t, 5);

export class ThreeSceneManager {
  private scene = new THREE.Scene();
  private camera!: THREE.PerspectiveCamera;
  private renderer!: AnyRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private backend: 'WebGPU' | 'WebGL2' = 'WebGL2';

  private canvas!: HTMLCanvasElement;
  private containerEl!: HTMLElement;
  private hudLayer!: HTMLElement;

  private groundMesh!: THREE.Mesh;
  private gridHelper!: THREE.GridHelper;
  private env3D!: PortEnvironment3D;

  private containerGroup = new THREE.Group();
  private floorMarkGroup = new THREE.Group();
  private cargoGroup = new THREE.Group();
  private stagedGroup = new THREE.Group();
  private dunnageGroup = new THREE.Group();
  private cogGroup = new THREE.Group();
  private fxGroup = new THREE.Group();
  private dragPadsGroup = new THREE.Group();

  private doorPivots: Array<{ pivot: THREE.Group; side: number }> = [];
  private curtainGroups: THREE.Group[] = [];

  private texCartonLong!: THREE.CanvasTexture;
  private texCartonShort!: THREE.CanvasTexture;
  private texWood!: THREE.CanvasTexture;
  private texFloor!: THREE.CanvasTexture;
  private texCorrugated!: THREE.CanvasTexture;

  private liveMap = new Map<number, PalletMeshRecord>();
  private stagedMap = new Map<number, { boxCount: number; orientation: PalletOrientation; group: THREE.Group }>();
  private holoBeamGroup: THREE.Group | null = null;
  private holoScanRing: THREE.Mesh | null = null;
  private holoColorHex = 0;

  private fxRings: FxRing[] = [];
  private fxParticles: FxParticle[] = [];
  private hudElements: HudItem[] = [];

  // Articulated 3D Forklift
  private forkliftRoot = new THREE.Group();
  private forkliftCarriage = new THREE.Group();
  private forkliftInnerMast = new THREE.Group();
  private forkliftPayloadSlot = new THREE.Group();
  private forkliftWheels: Array<{ group: THREE.Group; radius: number }> = [];
  private forkliftBeaconLight!: THREE.PointLight;
  private forkliftBeaconDome!: THREE.Mesh;
  private forkliftBeaconSweep!: THREE.Group;
  private forkliftBeaconHalo!: THREE.Sprite;
  private lastPayloadKey = '';

  // Camera & Pointer state
  private camCtrl = {
    target: new THREE.Vector3(0.4, 1.0, 0),
    spherical: new THREE.Spherical(11.2, Math.PI / 2.85, Math.PI / 4.2),
    desiredSpherical: new THREE.Spherical(11.2, Math.PI / 2.85, Math.PI / 4.2),
    desiredTarget: new THREE.Vector3(0.4, 1.0, 0),
    isDragging: false,
    isPanning: false,
    dragMoved: false,
    prevX: 0,
    prevY: 0,
  };

  private orbit360 = false;
  private followForklift = false;
  private dragModeEnabled = true;
  private isBusy = false;
  private selectedSlotIdx = -1;
  private hoveredSlotIdx = -1;
  private currentOrientation: PalletOrientation = 'lengthwise';
  private currentSlots: SlotDef[] = [];
  private currentSlotCounts: number[] = [];

  private raycaster = new THREE.Raycaster();
  private pointerNDC = new THREE.Vector2(-99, -99);
  private pointerDirty = false;
  private _projVec = new THREE.Vector3();

  private drag3D = {
    active: false,
    sourceSlotIdx: -1,
    targetSlotIdx: -1,
    rec: null as PalletMeshRecord | null,
    plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
    hitPoint: new THREE.Vector3(),
    padMeshes: [] as THREE.Mesh[],
  };

  public onSwapSlots: ((fromIdx: number, toIdx: number) => void) | null = null;
  public onSelectSlot: ((slotIdx: number) => void) | null = null;

  public async init(
    canvas: HTMLCanvasElement,
    containerEl: HTMLElement,
    hudLayer: HTMLElement,
  ): Promise<'WebGPU' | 'WebGL2'> {
    this.canvas = canvas;
    this.containerEl = containerEl;
    this.hudLayer = hudLayer;

    this.scene.background = new THREE.Color(0x0d131f);
    this.scene.fog = new THREE.FogExp2(0x0d131f, 0.0055);

    const w = Math.max(1, containerEl.clientWidth);
    const h = Math.max(1, containerEl.clientHeight);
    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 180);

    let initializedWebGPU = false;
    if (typeof navigator !== 'undefined' && 'gpu' in navigator && (navigator as Navigator & { gpu?: unknown }).gpu) {
      try {
        const webgpuMod = await import('three/webgpu');
        const WebGPURendererCtor = webgpuMod.WebGPURenderer as unknown as new (opts: {
          canvas: HTMLCanvasElement;
          antialias: boolean;
        }) => AnyRenderer & { init: () => Promise<void> };
        const gpuRenderer = new WebGPURendererCtor({ canvas, antialias: true });
        await gpuRenderer.init();
        gpuRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        gpuRenderer.setSize(w, h, false);
        gpuRenderer.shadowMap.enabled = true;
        gpuRenderer.toneMapping = THREE.ACESFilmicToneMapping;
        gpuRenderer.toneMappingExposure = 1.12;
        this.renderer = gpuRenderer;
        this.backend = 'WebGPU';
        initializedWebGPU = true;
      } catch {
        initializedWebGPU = false;
      }
    }

    let maxAniso = 8;
    if (!initializedWebGPU) {
      const glRenderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
      glRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      glRenderer.setSize(w, h, false);
      glRenderer.shadowMap.enabled = true;
      glRenderer.shadowMap.type = THREE.PCFSoftShadowMap;
      glRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      glRenderer.toneMappingExposure = 1.12;
      maxAniso = glRenderer.capabilities.getMaxAnisotropy();
      try {
        const pmrem = new THREE.PMREMGenerator(glRenderer);
        const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        this.scene.environment = envTex;
        pmrem.dispose();
      } catch {
        // Fallback cleanly if PMREM is unavailable
      }
      try {
        const composer = new EffectComposer(glRenderer);
        composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        composer.setSize(w, h);
        composer.addPass(new RenderPass(this.scene, this.camera));
        const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.32, 0.42, 0.90);
        composer.addPass(bloom);
        composer.addPass(new OutputPass());
        this.composer = composer;
        this.bloomPass = bloom;
      } catch {
        this.composer = null;
        this.bloomPass = null;
      }
      this.renderer = glRenderer;
      this.backend = 'WebGL2';
    }

    // Blue Hour Industrial Lighting Rig
    this.scene.add(new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.68));
    const keyLight = new THREE.DirectionalLight(0xbcd8ff, 0.88);
    keyLight.position.set(14, 20, 12);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 58;
    const d = 20;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    // Subtle warm bounce from dock floodlights toward hero bay
    const dockFill = new THREE.DirectionalLight(0xffd7a8, 0.40);
    dockFill.position.set(-4, 10, -14);
    this.scene.add(dockFill);

    // Cool cyan twilight rim for crisp steel & container silhouette separation
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.46);
    rimLight.position.set(-12, 9, 10);
    this.scene.add(rimLight);

    this.scene.fog = new THREE.FogExp2(0x0d131f, 0.0055);

    this.env3D = new PortEnvironment3D(this.scene, maxAniso);

    this.groundMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(140, 140),
      new THREE.MeshStandardMaterial({ color: 0x0c1424, roughness: 0.46, metalness: 0.22 }),
    );
    this.groundMesh.visible = false;

    this.gridHelper = new THREE.GridHelper(70, 70, 0x1e3a5f, 0x142035);
    this.gridHelper.visible = false;

    this.scene.add(
      this.containerGroup,
      this.floorMarkGroup,
      this.cargoGroup,
      this.stagedGroup,
      this.dunnageGroup,
      this.cogGroup,
      this.fxGroup,
      this.dragPadsGroup,
    );

    this.texCartonLong = this.createCartonTexture(true);
    this.texCartonShort = this.createCartonTexture(false);
    this.texWood = this.createWoodTexture();
    this.texFloor = this.createFloorTexture();
    this.texCorrugated = this.createCorrugatedTexture();
    [this.texCartonLong, this.texCartonShort, this.texWood, this.texFloor, this.texCorrugated].forEach((t) => {
      t.anisotropy = Math.min(16, maxAniso);
    });

    this.buildForklift();
    this.setupPointerControls();
    window.addEventListener('resize', () => this.resize());

    return this.backend;
  }

  public getBackend(): 'WebGPU' | 'WebGL2' {
    return this.backend;
  }

  public captureSnapshotDataUrl(): string {
    try {
      if (this.composer) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
      return this.canvas.toDataURL('image/png');
    } catch {
      return '';
    }
  }

  public setDragMode(enabled: boolean): void {
    this.dragModeEnabled = enabled;
  }

  public setLightTheme(light: boolean): void {
    const bg = light ? 0xe2e8f0 : 0x0d131f;
    this.scene.background = new THREE.Color(bg);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(bg);
      this.scene.fog.density = light ? 0.004 : 0.0055;
    }
    if (this.bloomPass) {
      this.bloomPass.strength = light ? 0.12 : 0.32;
    }
    this.env3D?.setLightTheme(light);
  }

  public setCameraPreset(preset: string, isLong: boolean): void {
    this.orbit360 = preset === 'orbit360';
    this.followForklift = preset === 'follow';
    const dist = isLong ? 17.8 : 11.2;
    this.camCtrl.desiredTarget.set(0.4, 1.0, 0);

    if (preset === 'iso' || preset === 'orbit360' || preset === 'follow') {
      this.camCtrl.desiredSpherical.set(dist, Math.PI / 2.85, Math.PI / 4.2);
    } else if (preset === 'top') {
      this.camCtrl.desiredSpherical.set(dist * 1.15, 0.08, 0);
    } else if (preset === 'side') {
      this.camCtrl.desiredSpherical.set(dist * 1.05, Math.PI / 2.05, 0);
    } else if (preset === 'door') {
      this.camCtrl.desiredSpherical.set(isLong ? 14.5 : 9.0, Math.PI / 2.25, Math.PI / 2);
    }
  }

  public focusSlot(target: [number, number, number] | null): void {
    this.orbit360 = false;
    if (target) {
      this.camCtrl.desiredTarget.set(target[0], target[1], target[2]);
      this.camCtrl.desiredSpherical.radius = 6.8;
    } else {
      this.camCtrl.desiredTarget.set(0.4, 1.0, 0);
    }
  }

  public resize(): void {
    const w = this.containerEl.clientWidth;
    const h = this.containerEl.clientHeight;
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(w, h);
    }
  }

  public setBoxDims(lCm: number, wCm: number, hCm: number): void {
    if (
      Math.abs(FIXED.BOX_L - lCm) < 0.01 &&
      Math.abs(FIXED.BOX_W - wCm) < 0.01 &&
      Math.abs(FIXED.BOX_H - hCm) < 0.01
    ) {
      return;
    }
    FIXED.BOX_L = lCm;
    FIXED.BOX_W = wCm;
    FIXED.BOX_H = hCm;
    FIXED.PALLET_L = lCm;
    FIXED.PALLET_W = wCm;
    // Clear cached pallet/staged/forklift meshes so they recreate with new dimensions
    for (const rec of this.liveMap.values()) {
      this.cargoGroup.remove(rec.group);
    }
    this.liveMap.clear();
    for (const rec of this.stagedMap.values()) {
      this.stagedGroup.remove(rec.group);
    }
    this.stagedMap.clear();
    this.lastPayloadKey = '';
  }

  public rebuildContainer(
    cont: ContainerSpec,
    accessMode: AccessMode,
    orientation: PalletOrientation,
    xray: boolean,
    slots: SlotDef[],
    doorOpenFrac: number,
    curtainOpenFrac: number,
  ): void {
    this.disposeGroup(this.containerGroup);
    this.disposeGroup(this.floorMarkGroup);
    this.doorPivots = [];
    this.curtainGroups = [];
    this.currentSlots = slots;
    this.currentOrientation = orientation;

    const L = cont.length_cm / 100;
    const W = cont.width_cm / 100;
    const H = cont.height_cm / 100;
    const wallT = 0.06;
    const isTenteli = accessMode === 'tenteli';
    const isOpenFlatbed = accessMode === 'open' || cont.body_style === 'open_flatbed';
    const isOpenTop = cont.body_style === 'open_top_container';

    // Floor
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(L, 0.08, W),
      new THREE.MeshStandardMaterial({ map: this.texFloor, roughness: 0.85 }),
    );
    floor.position.set(0, -0.04, 0);
    floor.receiveShadow = true;
    this.containerGroup.add(floor);

    const frameColor = isOpenFlatbed ? 0x475569 : isTenteli ? 0x334155 : 0x1e3a5f;
    const frameMat = new THREE.MeshStandardMaterial({ color: frameColor, metalness: 0.5, roughness: 0.42 });

    // Bottom rails always present
    [
      [-W / 2 - wallT / 2, -0.04],
      [W / 2 + wallT / 2, -0.04],
    ].forEach(([rz, ry]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(L + 0.16, 0.08, 0.08), frameMat);
      m.position.set(0, ry, rz);
      this.containerGroup.add(m);
    });
    [
      [-L / 2 - wallT / 2, -0.04],
      [L / 2 + wallT / 2, -0.04],
    ].forEach(([rx, ry]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, W + 0.16), frameMat);
      m.position.set(rx, ry, 0);
      this.containerGroup.add(m);
    });

    const wallMat = new THREE.MeshStandardMaterial({
      map: this.texCorrugated,
      color: xray ? 0x38bdf8 : 0xffffff,
      transparent: xray,
      opacity: xray ? 0.13 : 0.96,
      metalness: 0.4,
      roughness: 0.5,
      side: THREE.DoubleSide,
      depthWrite: !xray,
    });

    if (isOpenFlatbed) {
      // Open Flatbed / Açık Kasa: front headboard + low 42cm sideboards
      const boardH = 0.42;
      const headH = Math.min(H, 1.45);
      const headBoard = new THREE.Mesh(new THREE.BoxGeometry(0.08, headH, W + 0.08), frameMat);
      headBoard.position.set(-L / 2 - 0.04, headH / 2, 0);
      this.containerGroup.add(headBoard);

      const boardMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: xray ? 0.35 : 0.85,
        metalness: 0.35,
        roughness: 0.5,
      });
      [-1, 1].forEach((side) => {
        const sb = new THREE.Mesh(new THREE.BoxGeometry(L, boardH, 0.04), boardMat);
        sb.position.set(0, boardH / 2, side * (W / 2 + 0.03));
        this.containerGroup.add(sb);
      });
    } else {
      // Corner posts + Top frame
      [
        [-L / 2 - wallT / 2, -W / 2 - wallT / 2],
        [-L / 2 - wallT / 2, W / 2 + wallT / 2],
        [L / 2 + wallT / 2, -W / 2 - wallT / 2],
        [L / 2 + wallT / 2, W / 2 + wallT / 2],
      ].forEach(([px, pz]) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.09, H + 0.12, 0.09), frameMat);
        m.position.set(px, H / 2, pz);
        this.containerGroup.add(m);
      });
      [
        [-W / 2 - wallT / 2, H + 0.03],
        [W / 2 + wallT / 2, H + 0.03],
      ].forEach(([rz, ry]) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(L + 0.16, 0.08, 0.08), frameMat);
        m.position.set(0, ry, rz);
        this.containerGroup.add(m);
      });
      [
        [-L / 2 - wallT / 2, H + 0.03],
        [L / 2 + wallT / 2, H + 0.03],
      ].forEach(([rx, ry]) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, W + 0.16), frameMat);
        m.position.set(rx, ry, 0);
        this.containerGroup.add(m);
      });

      const backWall = new THREE.Mesh(new THREE.BoxGeometry(wallT, H, W), wallMat);
      backWall.position.set(-L / 2 - wallT / 2, H / 2, 0);
      this.containerGroup.add(backWall);

      if (!isOpenTop) {
        const roof = new THREE.Mesh(new THREE.BoxGeometry(L, wallT, W), wallMat);
        roof.position.set(0, H + wallT / 2, 0);
        this.containerGroup.add(roof);
      } else {
        // Open Top cross bows
        const bowCount = Math.max(3, Math.floor(L / 1.5));
        for (let i = 1; i < bowCount; i++) {
          const bx = -L / 2 + (i * L) / bowCount;
          const bow = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, W), frameMat);
          bow.position.set(bx, H + 0.02, 0);
          this.containerGroup.add(bow);
        }
      }

      if (isTenteli) {
        const curtainMat = new THREE.MeshStandardMaterial({
          color: 0x0ea5e9,
          transparent: true,
          opacity: xray ? 0.25 : 0.88,
          roughness: 0.65,
          side: THREE.DoubleSide,
          depthWrite: !xray,
        });
        [-1, 1].forEach((side) => {
          const cGroup = new THREE.Group();
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(L - 0.1, H - 0.08, 0.03), curtainMat);
          mesh.position.set(L / 2 - 0.05, H / 2, 0);
          cGroup.add(mesh);
          cGroup.position.set(-L / 2, 0, side * (W / 2 + 0.04));
          this.containerGroup.add(cGroup);
          this.curtainGroups.push(cGroup);
        });
      } else {
        [-1, 1].forEach((side) => {
          const wMesh = new THREE.Mesh(new THREE.BoxGeometry(L, H, wallT), wallMat);
          wMesh.position.set(0, H / 2, side * (W / 2 + wallT / 2));
          this.containerGroup.add(wMesh);
        });
      }

      // Rear double doors
      const doorW = W / 2 - 0.02;
      const doorMat = new THREE.MeshStandardMaterial({ map: this.texCorrugated, metalness: 0.45, roughness: 0.48 });
      const barMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.22 });
      [-1, 1].forEach((side) => {
        const pivot = new THREE.Group();
        pivot.position.set(L / 2 + wallT / 2, H / 2, side * (W / 2 + wallT / 2));
        const doorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.05, H - 0.06, doorW), doorMat);
        doorMesh.position.set(0, 0, -side * (doorW / 2));
        pivot.add(doorMesh);
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, H - 0.2, 8), barMat);
        bar.position.set(0.04, 0, -side * (doorW * 0.72));
        pivot.add(bar);
        this.containerGroup.add(pivot);
        this.doorPivots.push({ pivot, side });
      });
    }

    const wire = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(L, H, W)),
      new THREE.LineBasicMaterial({
        color: isOpenFlatbed ? 0xf59e0b : isTenteli ? 0x10b981 : 0x38bdf8,
        transparent: true,
        opacity: xray ? 0.58 : 0.28,
      }),
    );
    wire.position.set(0, H / 2, 0);
    this.containerGroup.add(wire);

    // ISO Corner Casting Blocks (8 corners) for industrial container authenticity
    if (!isOpenFlatbed) {
      const castMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.72, roughness: 0.34 });
      const castGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
      [-L / 2 - wallT / 2, L / 2 + wallT / 2].forEach((cx) => {
        [-W / 2 - wallT / 2, W / 2 + wallT / 2].forEach((cz) => {
          [0.02, H + 0.04].forEach((cy) => {
            const c = new THREE.Mesh(castGeo, castMat);
            c.position.set(cx, cy, cz);
            this.containerGroup.add(c);
          });
        });
      });
    }

    // Integrated Overhead Warm-White Container Interior LED Utility Lighting
    if (!isOpenFlatbed) {
      const ledHousingMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.35 });
      const ledEmitMat = new THREE.MeshStandardMaterial({
        color: 0xfffbeb,
        emissive: 0xfff4d6,
        emissiveIntensity: 2.2,
        roughness: 0.15,
      });
      const stripLen = Math.max(1.8, L * 0.72);
      const ledHousing = new THREE.Mesh(new THREE.BoxGeometry(stripLen, 0.025, 0.11), ledHousingMat);
      ledHousing.position.set(0, H - 0.02, 0);
      this.containerGroup.add(ledHousing);

      const ledBar = new THREE.Mesh(new THREE.BoxGeometry(stripLen - 0.08, 0.014, 0.065), ledEmitMat);
      ledBar.position.set(0, H - 0.036, 0);
      this.containerGroup.add(ledBar);

      if (L > 7.5) {
        [-L * 0.25, L * 0.25].forEach((lx) => {
          const interiorLight = new THREE.PointLight(0xfff1d6, 3.2, L * 0.75 + 2.5, 1.35);
          interiorLight.position.set(lx, H - 0.18, 0);
          this.containerGroup.add(interiorLight);
        });
      } else {
        const interiorLight = new THREE.PointLight(0xfff1d6, 3.5, L + 3.0, 1.35);
        interiorLight.position.set(0, H - 0.18, 0);
        this.containerGroup.add(interiorLight);
      }
    }

    // Holographic Digital Twin Laser Perimeter & Amber Corner Clearance Brackets
    const padX = L / 2 + 0.14;
    const padZ = W / 2 + 0.14;
    const holoPerimPts = [
      new THREE.Vector3(-padX, 0.016, -padZ),
      new THREE.Vector3(padX, 0.016, -padZ),
      new THREE.Vector3(padX, 0.016, -padZ),
      new THREE.Vector3(padX, 0.016, padZ),
      new THREE.Vector3(padX, 0.016, padZ),
      new THREE.Vector3(-padX, 0.016, padZ),
      new THREE.Vector3(-padX, 0.016, padZ),
      new THREE.Vector3(-padX, 0.016, -padZ),
    ];
    const holoPerim = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(holoPerimPts),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65 }),
    );
    this.floorMarkGroup.add(holoPerim);

    const tick = 0.42;
    const cornerPts: THREE.Vector3[] = [];
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].forEach(([sx, sz]) => {
      const cx = sx * (padX + 0.08);
      const cz = sz * (padZ + 0.08);
      cornerPts.push(
        new THREE.Vector3(cx, 0.02, cz),
        new THREE.Vector3(cx - sx * tick, 0.02, cz),
        new THREE.Vector3(cx, 0.02, cz),
        new THREE.Vector3(cx, 0.02, cz - sz * tick),
      );
    });
    const amberCorners = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(cornerPts),
      new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.85 }),
    );
    this.floorMarkGroup.add(amberCorners);

    this.updateDoorsAndCurtains(doorOpenFrac, curtainOpenFrac);

    const pL = (orientation === 'crosswise_90' ? FIXED.PALLET_W : FIXED.PALLET_L) / 100;
    const pW = (orientation === 'crosswise_90' ? FIXED.PALLET_L : FIXED.PALLET_W) / 100;

    slots.forEach((s, idx) => {
      const decal = new THREE.Mesh(
        new THREE.PlaneGeometry(pL - 0.02, pW - 0.02),
        new THREE.MeshBasicMaterial({
          map: this.createSlotDecalTexture(idx + 1, s.label, s.lane === 'right'),
          transparent: true,
          depthWrite: false,
        }),
      );
      decal.rotation.x = -Math.PI / 2;
      decal.position.set(s.x, 0.008, s.z);
      this.floorMarkGroup.add(decal);
    });

    const stagePlane = new THREE.Mesh(
      new THREE.PlaneGeometry(2.8, W + 0.3),
      new THREE.MeshBasicMaterial({
        map: this.createStagingBayTexture(),
        transparent: true,
        depthWrite: false,
      }),
    );
    stagePlane.rotation.x = -Math.PI / 2;
    stagePlane.position.set(L / 2 + 2.8, 0.006, 0);
    this.floorMarkGroup.add(stagePlane);
  }

  public syncStaticOverlays(
    metrics: MetricsSnapshot,
    showDunnage: boolean,
    showCoG: boolean,
    showDims: boolean,
  ): void {
    this.currentSlots = metrics.slots;
    this.currentSlotCounts = metrics.slot_contents;
    this.currentOrientation = metrics.orientation;

    // Dunnage airbags placed in the LEFT side clearance (since pallets are flushed right with zero gap)
    this.disposeGroup(this.dunnageGroup);
    if (showDunnage && metrics.occupied.length > 0 && metrics.clearance.side_cm >= 14) {
      const cont = metrics.container;
      const L = cont.length_cm / 100;
      const W = cont.width_cm / 100;
      const gapW = metrics.clearance.side_cm / 100;
      const bagThick = Math.max(0.14, Math.min(gapW - 0.04, 0.48));
      const bagZ = W / 2 - gapW / 2;
      const bagMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.62 });
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });

      const pL = metrics.pallet_l_cm / 100;
      for (let r = 0; r < metrics.nx; r++) {
        const bx = -L / 2 + 0.02 + r * pL + pL / 2;
        const bagGroup = new THREE.Group();
        const bagLen = Math.min(1.0, pL * 0.72);
        const bag = new THREE.Mesh(new THREE.BoxGeometry(bagLen, 1.15, bagThick), bagMat);
        bag.castShadow = true;
        bagGroup.add(bag);
        bagGroup.add(new THREE.Mesh(new THREE.BoxGeometry(bagLen + 0.01, 0.14, bagThick + 0.01), stripeMat));
        bagGroup.position.set(bx, 0.72, bagZ);
        this.dunnageGroup.add(bagGroup);
      }
    }

    // 3D CoG Sphere
    this.disposeGroup(this.cogGroup);
    if (showCoG && metrics.occupied.length > 0) {
      const { x, y, z } = metrics.cog;
      const col = metrics.stability.includes('İdeal') ? 0x10b981 : 0xf59e0b;

      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.15, 24, 24),
        new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.85, roughness: 0.2 }),
      );
      sphere.position.set(x, y, z);
      this.cogGroup.add(sphere);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.26, 0.016, 12, 32),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75 }),
      );
      ring.position.set(x, y, z);
      ring.rotation.x = Math.PI / 2;
      this.cogGroup.add(ring);

      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(x, 0.02, z),
        new THREE.Vector3(x, y, z),
      ]);
      this.cogGroup.add(
        new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.65 })),
      );
    }

    // 3D HUD Labels
    this.hudLayer.innerHTML = '';
    this.hudElements = [];
    if (showDims) {
      for (const p of metrics.occupied) {
        const el = document.createElement('div');
        el.className = 'hud-label';
        el.textContent = `#${p.slot_idx + 1} ${p.label} (${p.box_count}x)`;
        this.hudLayer.appendChild(el);
        this.hudElements.push({
          el,
          pos: new THREE.Vector3(p.x, p.total_h_cm / 100 + 0.24, p.z),
        });
      }
    }
  }

  public applyFrame(frame: FrameSnapshot, fxEvents: FxEvent[], rawDt: number): void {
    this.env3D?.update(rawDt);
    this.isBusy = frame.is_busy;
    this.selectedSlotIdx = frame.selected_slot_idx;
    this.currentOrientation = frame.orientation;

    this.updateDoorsAndCurtains(frame.door_open_frac, frame.curtain_open_frac);

    const fk = frame.forklift;
    this.forkliftRoot.visible = fk.visible;
    this.forkliftRoot.position.set(fk.x, 0, fk.z);
    this.forkliftRoot.rotation.y = fk.rot_y;
    this.forkliftCarriage.position.y = fk.fork_y;
    this.forkliftInnerMast.position.y = fk.inner_mast_y;
    for (const w of this.forkliftWheels) {
      w.group.rotation.z = fk.wheel_angle * (0.26 / w.radius);
    }
    this.forkliftBeaconLight.intensity = fk.beacon_intensity;
    (this.forkliftBeaconDome.material as THREE.MeshStandardMaterial).emissiveIntensity = fk.beacon_intensity;
    if (this.forkliftBeaconSweep) {
      this.forkliftBeaconSweep.rotation.y += rawDt * 8.5;
    }
    if (this.forkliftBeaconHalo) {
      const hs = 0.72 + 0.35 * Math.min(2, fk.beacon_intensity);
      this.forkliftBeaconHalo.scale.set(hs, hs, 1);
    }
    this.syncForkliftPayload(fk.payload, frame.orientation);

    // Reconcile live pallets
    const activeSlotIds = new Set<number>();
    for (const lp of frame.live_pallets) {
      activeSlotIds.add(lp.slot_idx);
      let rec = this.liveMap.get(lp.slot_idx);
      if (!rec || rec.boxCount !== lp.box_count || rec.orientation !== frame.orientation) {
        if (rec) {
          this.cargoGroup.remove(rec.group);
          this.disposeObject(rec.group);
        }
        rec = this.createPalletRecord(lp.slot_idx, lp.box_count, lp.x, lp.z, frame.orientation);
        this.liveMap.set(lp.slot_idx, rec);
      }
      if (!(this.drag3D.active && this.drag3D.sourceSlotIdx === lp.slot_idx)) {
        rec.group.position.set(lp.x, lp.y, lp.z);
      }
    }
    for (const [slotIdx, rec] of this.liveMap.entries()) {
      if (!activeSlotIds.has(slotIdx)) {
        this.cargoGroup.remove(rec.group);
        this.disposeObject(rec.group);
        this.liveMap.delete(slotIdx);
      }
    }

    // Reconcile staged pallets
    const activeStageIds = new Set<number>();
    for (const sp of frame.staged_pallets) {
      activeStageIds.add(sp.id);
      let rec = this.stagedMap.get(sp.id);
      if (!rec || rec.boxCount !== sp.box_count || rec.orientation !== frame.orientation) {
        if (rec) {
          this.stagedGroup.remove(rec.group);
          this.disposeObject(rec.group);
        }
        const built = this.createPalletGroupOnly(sp.slot_idx, sp.box_count, frame.orientation);
        built.position.set(sp.x, 0, sp.z);
        this.stagedGroup.add(built);
        rec = { boxCount: sp.box_count, orientation: frame.orientation, group: built };
        this.stagedMap.set(sp.id, rec);
      }
      rec.group.position.set(sp.x, 0, sp.z);
    }
    for (const [id, rec] of this.stagedMap.entries()) {
      if (!activeStageIds.has(id)) {
        this.stagedGroup.remove(rec.group);
        this.disposeObject(rec.group);
        this.stagedMap.delete(id);
      }
    }

    // Holo-Lift beam
    if (frame.holo_beam) {
      const hb = frame.holo_beam;
      if (!this.holoBeamGroup || this.holoColorHex !== hb.color_hex) {
        if (this.holoBeamGroup) {
          this.fxGroup.remove(this.holoBeamGroup);
          this.disposeObject(this.holoBeamGroup);
        }
        const built = this.createTractorBeam(hb.x, hb.z, hb.height, hb.color_hex);
        this.holoBeamGroup = built.group;
        this.holoScanRing = built.scanRing;
        this.holoColorHex = hb.color_hex;
      }
      this.holoBeamGroup.position.set(hb.x, 0.02, hb.z);
      if (this.holoScanRing) {
        this.holoScanRing.position.y = hb.scan_y;
      }
    } else if (this.holoBeamGroup) {
      this.fxGroup.remove(this.holoBeamGroup);
      this.disposeObject(this.holoBeamGroup);
      this.holoBeamGroup = null;
      this.holoScanRing = null;
    }

    for (const ev of fxEvents) {
      if (ev.type === 'soft_ring') {
        this.spawnSoftRing(ev.x, ev.y, ev.z, ev.color_hex, ev.max_scale);
      } else if (ev.type === 'micro_sparks') {
        this.spawnMicroSparks(ev.x, ev.y, ev.z, ev.color_hex, ev.count);
      }
    }

    if (this.orbit360) {
      this.camCtrl.desiredSpherical.theta += rawDt * 0.22;
    }
    if (this.followForklift && fk.visible) {
      this.camCtrl.desiredTarget.lerp(new THREE.Vector3(fk.x - 0.5, 1.0, fk.z), 0.06);
    }

    const lerpF = 0.09;
    this.camCtrl.spherical.radius += (this.camCtrl.desiredSpherical.radius - this.camCtrl.spherical.radius) * lerpF;
    this.camCtrl.spherical.phi += (this.camCtrl.desiredSpherical.phi - this.camCtrl.spherical.phi) * lerpF;
    this.camCtrl.spherical.theta += (this.camCtrl.desiredSpherical.theta - this.camCtrl.spherical.theta) * lerpF;
    this.camCtrl.target.lerp(this.camCtrl.desiredTarget, lerpF);
    this.camera.position.setFromSpherical(this.camCtrl.spherical).add(this.camCtrl.target);
    this.camera.lookAt(this.camCtrl.target);

    for (let i = this.fxRings.length - 1; i >= 0; i--) {
      const r = this.fxRings[i];
      r.age += rawDt;
      const t = Math.min(1, r.age / r.duration);
      const s = 0.5 + (r.maxScale - 0.5) * easeOutQuint(t);
      r.mesh.scale.set(s, s, 1);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = 0.72 * (1 - t);
      if (t >= 1) {
        this.fxGroup.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.fxRings.splice(i, 1);
      }
    }
    for (let i = this.fxParticles.length - 1; i >= 0; i--) {
      const p = this.fxParticles[i];
      p.age += rawDt;
      const t = Math.min(1, p.age / p.duration);
      p.mesh.position.x += p.vx * rawDt;
      p.mesh.position.y += p.vy * rawDt;
      p.mesh.position.z += p.vz * rawDt;
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - t);
      if (t >= 1) {
        this.fxGroup.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.fxParticles.splice(i, 1);
      }
    }

    if (this.pointerDirty && !this.drag3D.active && !this.camCtrl.isDragging && !this.camCtrl.isPanning) {
      this.pointerDirty = false;
      this.raycaster.setFromCamera(this.pointerNDC, this.camera);
      const allBoxes: THREE.Mesh[] = [];
      for (const r of this.liveMap.values()) allBoxes.push(...r.boxes);
      const hits = this.raycaster.intersectObjects(allBoxes, false);
      const tooltip = document.getElementById('hoverTooltip');
      if (hits.length > 0 && typeof hits[0].object.userData.slotIdx === 'number') {
        this.hoveredSlotIdx = hits[0].object.userData.slotIdx as number;
        const slot = this.currentSlots[this.hoveredSlotIdx];
        const cnt = this.currentSlotCounts[this.hoveredSlotIdx] || 0;
        if (tooltip && slot) {
          tooltip.innerHTML = `<strong class="text-sky">#${this.hoveredSlotIdx + 1} ${slot.label}</strong><br><span style="color:#cbd5e1">${cnt} Ekipman • ${this.dragModeEnabled ? 'Sürükleyip taşıyabilirsiniz' : 'Odaklanmak için tıklayın'}</span>`;
          tooltip.style.opacity = '1';
        }
      } else {
        this.hoveredSlotIdx = -1;
        if (tooltip) tooltip.style.opacity = '0';
      }
    }

    for (const [idx, rec] of this.liveMap.entries()) {
      const mat = rec.highlightFrame.material as THREE.LineBasicMaterial;
      mat.opacity =
        idx === this.selectedSlotIdx ||
        idx === this.hoveredSlotIdx ||
        (this.drag3D.active && this.drag3D.sourceSlotIdx === idx)
          ? 0.95
          : 0;
    }

    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    const w = this.containerEl.clientWidth;
    const h = this.containerEl.clientHeight;
    const projected: Array<{ el: HTMLDivElement; sx: number; sy: number }> = [];
    for (const item of this.hudElements) {
      this._projVec.copy(item.pos).project(this.camera);
      if (this._projVec.z > 1) {
        item.el.style.opacity = '0';
      } else {
        const sx = (this._projVec.x * 0.5 + 0.5) * w;
        const sy = (-this._projVec.y * 0.5 + 0.5) * h;
        if (sx < -40 || sx > w + 40 || sy < -40 || sy > h + 40) {
          item.el.style.opacity = '0';
        } else {
          projected.push({ el: item.el, sx, sy });
        }
      }
    }

    // Vertical collision-avoidance so glassmorphism tags stack cleanly without overlap
    projected.sort((a, b) => a.sy - b.sy);
    const minXGap = 116;
    const minYGap = 24;
    for (let i = 0; i < projected.length; i++) {
      const cur = projected[i];
      for (let j = 0; j < i; j++) {
        const prev = projected[j];
        if (Math.abs(cur.sx - prev.sx) < minXGap && Math.abs(cur.sy - prev.sy) < minYGap) {
          cur.sy = prev.sy - minYGap;
        }
      }
      // Keep within safe viewport bounds
      cur.sy = Math.max(54, Math.min(h - 24, cur.sy));
      cur.el.style.opacity = '1';
      cur.el.style.left = `${cur.sx}px`;
      cur.el.style.top = `${cur.sy}px`;
    }
  }

  private updateDoorsAndCurtains(doorFrac: number, curtainFrac: number): void {
    for (const { pivot, side } of this.doorPivots) {
      pivot.rotation.y = side * doorFrac * (Math.PI * 0.72);
    }
    for (const cg of this.curtainGroups) {
      cg.scale.x = Math.max(0.07, 1 - curtainFrac * 0.93);
    }
  }

  private syncForkliftPayload(payload: PayloadVisual | null, orientation: PalletOrientation): void {
    const key = payload ? `${payload.kind}:${payload.slot_idx}:${payload.box_count}:${orientation}` : '';
    if (key === this.lastPayloadKey) return;
    this.lastPayloadKey = key;
    this.disposeGroup(this.forkliftPayloadSlot);
    if (!payload) return;

    const count = Math.max(1, payload.box_count);
    if (payload.kind === 'delta_boxes') {
      // Exact delta cartons stacked cleanly without pallet base
      const g = new THREE.Group();
      for (let b = 0; b < count; b++) {
        const box = this.createBoxMesh(payload.slot_idx);
        box.position.y = (b * FIXED.BOX_H + FIXED.BOX_H / 2) / 100;
        g.add(box);
      }
      if (orientation === 'crosswise_90') g.rotation.y = Math.PI / 2;
      this.forkliftPayloadSlot.add(g);
    } else if (payload.kind === 'side_box') {
      // Exact delta cartons carried sideways for Tenteli / Open side access
      const g = new THREE.Group();
      for (let b = 0; b < count; b++) {
        const box = this.createBoxMesh(payload.slot_idx);
        box.position.y = (b * FIXED.BOX_H + FIXED.BOX_H / 2) / 100;
        g.add(box);
      }
      g.rotation.y = orientation === 'crosswise_90' ? 0 : Math.PI / 2;
      this.forkliftPayloadSlot.add(g);
    } else {
      const palletGroup = this.createPalletGroupOnly(payload.slot_idx, count, orientation);
      this.forkliftPayloadSlot.add(palletGroup);
    }
  }

  private buildForklift(): void {
    const root = this.forkliftRoot;
    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.25 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.45 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.3, metalness: 0.75 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85, metalness: 0.1 });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.52, 1.06), yellowMat);
    chassis.position.set(0.85, 0.42, 0);
    chassis.castShadow = true;
    root.add(chassis);

    const cw = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.62, 1.04), darkMat);
    cw.position.set(1.68, 0.48, 0);
    cw.castShadow = true;
    root.add(cw);

    const pilGeo = new THREE.CylinderGeometry(0.028, 0.028, 1.28, 8);
    [
      [0.32, -0.45],
      [0.32, 0.45],
      [1.45, -0.45],
      [1.45, 0.45],
    ].forEach(([px, pz]) => {
      const pil = new THREE.Mesh(pilGeo, darkMat);
      pil.position.set(px, 1.28, pz);
      root.add(pil);
    });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.06, 0.98), darkMat);
    roof.position.set(0.88, 1.94, 0);
    root.add(roof);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.44, 0.42), tireMat);
    seat.position.set(1.08, 0.88, 0);
    root.add(seat);

    const fx = getLightingFXTextures();

    // Translucent amber strobe dome + internal rotating reflector mirror + glowing halo (no cone)
    this.forkliftBeaconDome = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.068, 0.13, 14),
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.5,
        transparent: true,
        opacity: 0.76,
        roughness: 0.15,
      }),
    );
    this.forkliftBeaconDome.position.set(1.32, 2.03, 0);
    root.add(this.forkliftBeaconDome);

    this.forkliftBeaconLight = new THREE.PointLight(0xf59e0b, 1.4, 6.5);
    this.forkliftBeaconLight.position.set(1.32, 2.15, 0);
    root.add(this.forkliftBeaconLight);

    this.forkliftBeaconSweep = new THREE.Group();
    this.forkliftBeaconSweep.position.set(1.32, 2.03, 0);
    const beaconReflector = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.08, 0.02),
      new THREE.MeshBasicMaterial({ color: 0xfffbeb }),
    );
    beaconReflector.position.set(0.025, 0, 0);
    this.forkliftBeaconSweep.add(beaconReflector);
    root.add(this.forkliftBeaconSweep);

    this.forkliftBeaconHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: fx.amberHalo,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
    );
    this.forkliftBeaconHalo.position.set(1.32, 2.07, 0);
    this.forkliftBeaconHalo.scale.set(0.95, 0.95, 1);
    root.add(this.forkliftBeaconHalo);

    // Real dynamic SpotLight mounted on forklift mast (illuminates pallets, cartons & container walls)
    const headSpot = new THREE.SpotLight(0xe0f2fe, 5.5, 11.5, Math.PI / 4.0, 0.78, 1.4);
    headSpot.position.set(0.24, 1.7, 0);
    headSpot.target.position.set(-4.2, 0.35, 0);
    root.add(headSpot, headSpot.target);

    // Dual Fresnel LED Work Headlights + Lens Halos + Rear LED Brake/Tail Lights (no cones)
    const ledMat = new THREE.MeshBasicMaterial({ map: fx.headlightLens });
    const hlHaloMat = new THREE.SpriteMaterial({
      map: fx.coolHalo,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const tlMat = new THREE.MeshBasicMaterial({ map: fx.taillightLens });
    const tlHaloMat = new THREE.SpriteMaterial({
      map: fx.redHalo,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    [-0.36, 0.36].forEach((z) => {
      // Front LED work light
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.12), ledMat);
      lamp.position.set(0.28, 1.72, z);
      root.add(lamp);

      const halo = new THREE.Sprite(hlHaloMat);
      halo.position.set(0.2, 1.72, z);
      halo.scale.set(0.68, 0.68, 1);
      root.add(halo);

      // Rear LED brake/tail light
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.14), tlMat);
      tail.position.set(1.9, 0.72, z);
      root.add(tail);

      const tlHalo = new THREE.Sprite(tlHaloMat);
      tlHalo.position.set(1.96, 0.72, z);
      tlHalo.scale.set(0.45, 0.45, 1);
      root.add(tlHalo);
    });

    // Realistic dual-beam floor illumination pattern ahead of the forklift (-X)
    const frontPool = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 2.4),
      new THREE.MeshBasicMaterial({
        map: fx.headlightGroundPattern,
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.36,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    frontPool.rotation.x = -Math.PI / 2;
    frontPool.rotation.z = Math.PI;
    frontPool.position.set(-2.9, 0.025, 0);
    root.add(frontPool);

    // Realistic glowing radial Blue Pedestrian Safety Spot (rear warning projection)
    const blueSpot = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.5),
      new THREE.MeshBasicMaterial({
        map: fx.blueSpotPool,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    blueSpot.rotation.x = -Math.PI / 2;
    blueSpot.position.set(2.95, 0.022, 0);
    root.add(blueSpot);

    const wheelPos = [
      { x: 0.34, z: -0.54, r: 0.26 },
      { x: 0.34, z: 0.54, r: 0.26 },
      { x: 1.52, z: -0.48, r: 0.21 },
      { x: 1.52, z: 0.48, r: 0.21 },
    ];
    this.forkliftWheels = [];
    for (const wp of wheelPos) {
      const wg = new THREE.Group();
      wg.position.set(wp.x, wp.r, wp.z);
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(wp.r, wp.r, 0.18, 18), tireMat);
      tire.rotation.x = Math.PI / 2;
      wg.add(tire);
      wg.add(new THREE.Mesh(new THREE.BoxGeometry(wp.r * 1.1, 0.06, 0.19), yellowMat));
      root.add(wg);
      this.forkliftWheels.push({ group: wg, radius: wp.r });
    }

    [-0.36, 0.36].forEach((z) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.02, 0.08), darkMat);
      rail.position.set(0.05, 1.05, z);
      root.add(rail);
    });

    [-0.3, 0.3].forEach((z) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.9, 0.06), steelMat);
      rail.position.set(0.02, 1.02, z);
      this.forkliftInnerMast.add(rail);
    });
    root.add(this.forkliftInnerMast);

    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.65, 0.88), darkMat);
    backrest.position.set(-0.04, 0.35, 0);
    this.forkliftCarriage.add(backrest);
    [-0.28, 0.28].forEach((z) => {
      const fork = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.04, 0.11), steelMat);
      fork.position.set(-1.12, 0.02, z);
      this.forkliftCarriage.add(fork);
    });

    this.forkliftPayloadSlot.position.set(-1.25, 0.04, 0);
    this.forkliftCarriage.add(this.forkliftPayloadSlot);
    root.add(this.forkliftCarriage);
    this.scene.add(root);
  }

  private getBoxY(boxIndex: number): number {
    return (FIXED.PALLET_H + boxIndex * FIXED.BOX_H + FIXED.BOX_H / 2) / 100;
  }

  private createPalletBaseMesh(): THREE.Group {
    const g = new THREE.Group();
    const l = FIXED.PALLET_L / 100;
    const w = FIXED.PALLET_W / 100;
    const woodH = FIXED.PALLET_H / 100;
    const woodMat = new THREE.MeshStandardMaterial({ map: this.texWood, roughness: 0.85 });
    const topDeck = new THREE.Mesh(new THREE.BoxGeometry(l, 0.03, w), woodMat);
    topDeck.position.y = woodH - 0.015;
    topDeck.castShadow = true;
    topDeck.receiveShadow = true;
    g.add(topDeck);
    const botDeck = new THREE.Mesh(new THREE.BoxGeometry(l, 0.025, w), woodMat);
    botDeck.position.y = 0.0125;
    g.add(botDeck);
    const blockH = woodH - 0.055;
    [-l / 2 + 0.07, 0, l / 2 - 0.07].forEach((bx) => {
      [-w / 2 + 0.07, 0, w / 2 - 0.07].forEach((bz) => {
        const blk = new THREE.Mesh(new THREE.BoxGeometry(0.11, blockH, 0.11), woodMat);
        blk.position.set(bx, 0.025 + blockH / 2, bz);
        g.add(blk);
      });
    });
    return g;
  }

  private createBoxMesh(slotIdx: number): THREE.Mesh {
    const l = FIXED.BOX_L / 100;
    const w = FIXED.BOX_W / 100;
    const h = FIXED.BOX_H / 100;
    const geo = new THREE.BoxGeometry(l - 0.01, h - 0.008, w - 0.01);
    const topMat = new THREE.MeshStandardMaterial({ color: 0xb28656, roughness: 0.85 });
    const longMat = new THREE.MeshStandardMaterial({ map: this.texCartonLong, roughness: 0.8 });
    const shortMat = new THREE.MeshStandardMaterial({ map: this.texCartonShort, roughness: 0.8 });
    const mesh = new THREE.Mesh(geo, [shortMat, shortMat, topMat, topMat, longMat, longMat]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.slotIdx = slotIdx;
    return mesh;
  }

  private createStrapsGroup(boxCount: number): THREE.Group {
    const g = new THREE.Group();
    if (boxCount <= 0) return g;
    const l = FIXED.PALLET_L / 100;
    const w = FIXED.PALLET_W / 100;
    const totalH = (FIXED.PALLET_H + boxCount * FIXED.BOX_H) / 100;
    const strapMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3, metalness: 0.15 });
    [-l * 0.28, l * 0.28].forEach((sp) => {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.018, totalH + 0.008, w + 0.008), strapMat);
      strap.position.set(sp, totalH / 2, 0);
      g.add(strap);
    });
    return g;
  }

  private createPalletGroupOnly(
    slotIdx: number,
    boxCount: number,
    orientation: PalletOrientation,
  ): THREE.Group {
    const group = new THREE.Group();
    group.add(this.createPalletBaseMesh());
    for (let b = 0; b < boxCount; b++) {
      const bx = this.createBoxMesh(slotIdx);
      bx.position.y = this.getBoxY(b);
      group.add(bx);
    }
    group.add(this.createStrapsGroup(boxCount));
    if (orientation === 'crosswise_90') {
      group.rotation.y = Math.PI / 2;
    }
    return group;
  }

  private createPalletRecord(
    slotIdx: number,
    boxCount: number,
    x: number,
    z: number,
    orientation: PalletOrientation,
  ): PalletMeshRecord {
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const inner = new THREE.Group();
    inner.add(this.createPalletBaseMesh());
    const boxes: THREE.Mesh[] = [];
    for (let b = 0; b < boxCount; b++) {
      const bx = this.createBoxMesh(slotIdx);
      bx.position.y = this.getBoxY(b);
      inner.add(bx);
      boxes.push(bx);
    }
    inner.add(this.createStrapsGroup(boxCount));
    if (orientation === 'crosswise_90') {
      inner.rotation.y = Math.PI / 2;
    }
    group.add(inner);

    const pL = (orientation === 'crosswise_90' ? FIXED.PALLET_W : FIXED.PALLET_L) / 100;
    const pW = (orientation === 'crosswise_90' ? FIXED.PALLET_L : FIXED.PALLET_W) / 100;
    const hFull = (FIXED.PALLET_H + Math.max(1, boxCount) * FIXED.BOX_H) / 100 + 0.04;
    const highlightFrame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(pL + 0.05, hFull, pW + 0.05)),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0 }),
    );
    highlightFrame.position.y = hFull / 2;
    group.add(highlightFrame);

    this.cargoGroup.add(group);
    return { slotIdx, boxCount, orientation, group, boxes, highlightFrame };
  }

  private createTractorBeam(x: number, z: number, height: number, colorHex: number): { group: THREE.Group; scanRing: THREE.Mesh } {
    const group = new THREE.Group();
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.56, height, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.15,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    cyl.position.y = height / 2;
    group.add(cyl);

    const scanRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.02, 10, 32),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.92 }),
    );
    scanRing.rotation.x = Math.PI / 2;
    group.add(scanRing);
    group.position.set(x, 0.02, z);
    this.fxGroup.add(group);
    return { group, scanRing };
  }

  private spawnSoftRing(x: number, y: number, z: number, colorHex: number, maxScale: number): void {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.52, 36),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, y + 0.015, z);
    ring.scale.set(0.5, 0.5, 1);
    this.fxGroup.add(ring);
    this.fxRings.push({ mesh: ring, age: 0, duration: 0.72, maxScale });
  }

  private spawnMicroSparks(x: number, y: number, z: number, colorHex: number, count: number): void {
    const geo = new THREE.BoxGeometry(0.032, 0.032, 0.032);
    for (let i = 0; i < count; i++) {
      const p = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.8, depthWrite: false }),
      );
      const side = Math.random() > 0.5 ? 1 : -1;
      p.position.set(x + (Math.random() - 0.5) * 2.0, y + 0.02, z + side * (0.42 + Math.random() * 0.08));
      this.fxGroup.add(p);
      this.fxParticles.push({
        mesh: p,
        vx: (Math.random() - 0.5) * 0.22,
        vy: 0.22 + Math.random() * 0.3,
        vz: side * (0.14 + Math.random() * 0.16),
        age: 0,
        duration: 0.85 + Math.random() * 0.4,
      });
    }
  }

  private show3DDragPads(sourceIdx: number): void {
    this.disposeGroup(this.dragPadsGroup);
    this.drag3D.padMeshes = [];
    const pL = (this.currentOrientation === 'crosswise_90' ? FIXED.PALLET_W : FIXED.PALLET_L) / 100;
    const pW = (this.currentOrientation === 'crosswise_90' ? FIXED.PALLET_L : FIXED.PALLET_W) / 100;
    this.currentSlots.forEach((s, idx) => {
      if (idx === sourceIdx) return;
      const isOcc = (this.currentSlotCounts[idx] || 0) > 0;
      const col = isOcc ? 0xa855f7 : 0x10b981;
      const pad = new THREE.Mesh(
        new THREE.PlaneGeometry(pL, pW),
        new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(s.x, 0.025, s.z);
      pad.userData = { slotIdx: idx, isOcc, label: s.label };
      this.dragPadsGroup.add(pad);
      this.drag3D.padMeshes.push(pad);
    });
  }

  private setupPointerControls(): void {
    const canvas = this.canvas;
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    canvas.addEventListener('pointerdown', (e) => {
      this.orbit360 = false;
      this.followForklift = false;
      const rect = canvas.getBoundingClientRect();
      this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (e.button === 0 && this.dragModeEnabled && !this.isBusy) {
        this.raycaster.setFromCamera(this.pointerNDC, this.camera);
        const allBoxes: THREE.Mesh[] = [];
        for (const r of this.liveMap.values()) allBoxes.push(...r.boxes);
        const hits = this.raycaster.intersectObjects(allBoxes, false);
        if (hits.length > 0 && typeof hits[0].object.userData.slotIdx === 'number') {
          const sIdx = hits[0].object.userData.slotIdx as number;
          const rec = this.liveMap.get(sIdx);
          if (rec) {
            this.drag3D.active = true;
            this.drag3D.sourceSlotIdx = sIdx;
            this.drag3D.targetSlotIdx = sIdx;
            this.drag3D.rec = rec;
            rec.group.position.y = 0.28;
            this.show3DDragPads(sIdx);
            canvas.setPointerCapture(e.pointerId);
            return;
          }
        }
      }

      if (e.button === 2) this.camCtrl.isPanning = true;
      else this.camCtrl.isDragging = true;
      this.camCtrl.dragMoved = false;
      this.camCtrl.prevX = e.clientX;
      this.camCtrl.prevY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });

    canvas.addEventListener('pointermove', (e) => {
      const rect = canvas.getBoundingClientRect();
      this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.pointerDirty = true;

      const hoverTip = document.getElementById('hoverTooltip');
      const dragTip = document.getElementById('dragTooltip');
      if (hoverTip) {
        hoverTip.style.left = `${e.clientX + 14}px`;
        hoverTip.style.top = `${e.clientY - 12}px`;
      }
      if (dragTip) {
        dragTip.style.left = `${e.clientX + 16}px`;
        dragTip.style.top = `${e.clientY - 16}px`;
      }

      if (this.drag3D.active && this.drag3D.rec) {
        if (hoverTip) hoverTip.style.opacity = '0';
        this.raycaster.setFromCamera(this.pointerNDC, this.camera);
        if (this.raycaster.ray.intersectPlane(this.drag3D.plane, this.drag3D.hitPoint)) {
          this.drag3D.rec.group.position.x = this.drag3D.hitPoint.x;
          this.drag3D.rec.group.position.z = this.drag3D.hitPoint.z;
        }
        const padHits = this.raycaster.intersectObjects(this.drag3D.padMeshes, false);
        for (const p of this.drag3D.padMeshes) {
          (p.material as THREE.MeshBasicMaterial).opacity = 0.26;
        }
        if (padHits.length > 0) {
          const pad = padHits[0].object as THREE.Mesh;
          (pad.material as THREE.MeshBasicMaterial).opacity = 0.65;
          this.drag3D.targetSlotIdx = pad.userData.slotIdx as number;
          if (dragTip) {
            dragTip.textContent = pad.userData.isOcc
              ? `📍 ${pad.userData.label} ile Yer Değiştir`
              : `📍 ${pad.userData.label} Konumuna Taşı`;
            dragTip.style.opacity = '1';
          }
        } else {
          this.drag3D.targetSlotIdx = this.drag3D.sourceSlotIdx;
          if (dragTip) {
            dragTip.textContent = 'Slot üzerine bırakın...';
            dragTip.style.opacity = '1';
          }
        }
        return;
      }

      if (!this.camCtrl.isDragging && !this.camCtrl.isPanning) return;
      const dx = e.clientX - this.camCtrl.prevX;
      const dy = e.clientY - this.camCtrl.prevY;
      if (Math.abs(dx) + Math.abs(dy) > 3) this.camCtrl.dragMoved = true;
      this.camCtrl.prevX = e.clientX;
      this.camCtrl.prevY = e.clientY;

      if (this.camCtrl.isDragging) {
        this.camCtrl.desiredSpherical.theta -= dx * 0.0065;
        this.camCtrl.desiredSpherical.phi = Math.max(
          0.08,
          Math.min(Math.PI / 2 - 0.04, this.camCtrl.desiredSpherical.phi - dy * 0.0065),
        );
      } else if (this.camCtrl.isPanning) {
        const panSpeed = this.camCtrl.desiredSpherical.radius * 0.0012;
        const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
        const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
        this.camCtrl.desiredTarget.addScaledVector(right, -dx * panSpeed);
        this.camCtrl.desiredTarget.addScaledVector(up, dy * panSpeed);
      }
    });

    canvas.addEventListener('pointerup', (e) => {
      if (this.drag3D.active) {
        const dragTip = document.getElementById('dragTooltip');
        if (dragTip) dragTip.style.opacity = '0';
        this.disposeGroup(this.dragPadsGroup);
        const fromIdx = this.drag3D.sourceSlotIdx;
        const toIdx = this.drag3D.targetSlotIdx;
        const rec = this.drag3D.rec;
        this.drag3D.active = false;
        this.drag3D.rec = null;
        if (fromIdx !== toIdx) {
          this.onSwapSlots?.(fromIdx, toIdx);
        } else if (rec && this.currentSlots[fromIdx]) {
          const s = this.currentSlots[fromIdx];
          rec.group.position.set(s.x, 0, s.z);
        }
        if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
        return;
      }

      if (!this.camCtrl.dragMoved && this.hoveredSlotIdx >= 0) {
        this.onSelectSlot?.(this.hoveredSlotIdx);
      }
      this.camCtrl.isDragging = false;
      this.camCtrl.isPanning = false;
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    });

    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.camCtrl.desiredSpherical.radius = Math.max(
          3.8,
          Math.min(38, this.camCtrl.desiredSpherical.radius * (1 + e.deltaY * 0.001)),
        );
      },
      { passive: false },
    );

    // Native mobile two-finger pinch-to-zoom & pan support
    let lastPinchDist = 0;
    let lastPinchMidX = 0;
    let lastPinchMidY = 0;
    canvas.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 2) {
          e.preventDefault();
          this.camCtrl.isDragging = false;
          this.camCtrl.isPanning = false;
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          lastPinchDist = Math.hypot(dx, dy);
          lastPinchMidX = (e.touches[0].clientX + e.touches[1].clientX) * 0.5;
          lastPinchMidY = (e.touches[0].clientY + e.touches[1].clientY) * 0.5;
        }
      },
      { passive: false },
    );
    canvas.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length === 2 && lastPinchDist > 0) {
          e.preventDefault();
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          const dist = Math.hypot(dx, dy);
          const scale = lastPinchDist / Math.max(10, dist);
          this.camCtrl.desiredSpherical.radius = Math.max(
            3.8,
            Math.min(38, this.camCtrl.desiredSpherical.radius * scale),
          );
          lastPinchDist = dist;

          const midX = (e.touches[0].clientX + e.touches[1].clientX) * 0.5;
          const midY = (e.touches[0].clientY + e.touches[1].clientY) * 0.5;
          const panSpeed = this.camCtrl.desiredSpherical.radius * 0.0014;
          const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
          const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
          this.camCtrl.desiredTarget.addScaledVector(right, -(midX - lastPinchMidX) * panSpeed);
          this.camCtrl.desiredTarget.addScaledVector(up, (midY - lastPinchMidY) * panSpeed);
          lastPinchMidX = midX;
          lastPinchMidY = midY;
        }
      },
      { passive: false },
    );
    canvas.addEventListener('touchend', () => {
      lastPinchDist = 0;
    });
  }

  private createCartonTexture(isLongSide: boolean): THREE.CanvasTexture {
    const w = isLongSide ? 1024 : 512;
    const h = 320;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#c69b6c');
    grad.addColorStop(0.5, '#b68958');
    grad.addColorStop(1, '#9d7142');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(55, 32, 12, 0.045)';
    for (let i = 0; i < 320; i++) ctx.fillRect(Math.random() * w, Math.random() * h, 14, 2);
    ctx.strokeStyle = 'rgba(65, 40, 18, 0.38)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);

    const logoX = isLongSide ? 130 : 48;
    const logoY = 64;
    ctx.strokeStyle = '#1f1b18';
    ctx.lineWidth = 5;
    ctx.strokeRect(logoX, logoY, 84, 84);
    ctx.fillStyle = '#1f1b18';
    ctx.font = 'bold 48px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PP', logoX + 42, logoY + 45);
    ctx.textAlign = 'left';
    ctx.font = isLongSide ? 'bold 72px Georgia, serif' : 'bold 46px Georgia, serif';
    ctx.fillText('PORT PILATES', logoX + 104, logoY + 34);
    ctx.font = isLongSide ? 'italic 24px sans-serif' : 'italic 16px sans-serif';
    ctx.fillStyle = '#2d2620';
    ctx.fillText('"high quality and healthy living"', logoX + 106, logoY + 76);

    const iconY = h - 56;
    const startIX = isLongSide ? w - 340 : w - 220;
    const iconSize = 36;
    const icons = ['↑↑', '☂', '🍷', 'CE', '♻'];
    ctx.strokeStyle = '#1f1b18';
    ctx.fillStyle = '#1f1b18';
    ctx.lineWidth = 2.5;
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    icons.forEach((ic, idx) => {
      const ix = startIX + idx * (iconSize + 8);
      ctx.strokeRect(ix, iconY, iconSize, iconSize);
      ctx.fillText(ic, ix + iconSize / 2, iconY + iconSize / 2 + 1);
    });
    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 4;
    return tex;
  }

  private createWoodTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#d6b685';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(120, 82, 35, 0.28)';
    ctx.lineWidth = 2;
    for (let y = 0; y < 256; y += 8) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y + (Math.random() - 0.5) * 4);
      ctx.stroke();
    }
    return new THREE.CanvasTexture(canvas);
  }

  private createFloorTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#5e4b38';
    ctx.fillRect(0, 0, 512, 256);
    for (let y = 0; y < 256; y += 32) {
      ctx.fillStyle = y % 64 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.03)';
      ctx.fillRect(0, y, 512, 30);
      ctx.fillStyle = 'rgba(20,14,8,0.4)';
      ctx.fillRect(0, y + 30, 512, 2);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 2);
    return tex;
  }

  private createCorrugatedTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    for (let x = 0; x < 256; x += 16) {
      const g = ctx.createLinearGradient(x, 0, x + 16, 0);
      g.addColorStop(0, '#132742');
      g.addColorStop(0.35, '#21426b');
      g.addColorStop(0.5, '#2a5282');
      g.addColorStop(0.85, '#162f4f');
      g.addColorStop(1, '#0f2036');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 16, 256);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 1);
    return tex;
  }

  private createSlotDecalTexture(num: number, label: string, isRight: boolean): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 200;
    const ctx = canvas.getContext('2d')!;
    ctx.strokeStyle = isRight ? 'rgba(52, 211, 153, 0.55)' : 'rgba(56, 189, 248, 0.50)';
    ctx.lineWidth = 6;
    ctx.setLineDash([14, 10]);
    ctx.strokeRect(8, 8, 496, 184);
    ctx.fillStyle = isRight ? 'rgba(16, 185, 129, 0.08)' : 'rgba(56, 189, 248, 0.07)';
    ctx.fillRect(8, 8, 496, 184);
    ctx.fillStyle = isRight ? 'rgba(167, 243, 208, 0.85)' : 'rgba(186, 230, 253, 0.85)';
    ctx.font = 'bold 40px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`#${num} ${label.toUpperCase()}`, 256, 100);
    return new THREE.CanvasTexture(canvas);
  }

  private createStagingBayTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 384;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgba(245, 158, 11, 0.07)';
    ctx.fillRect(0, 0, 512, 384);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
    ctx.lineWidth = 10;
    ctx.setLineDash([22, 14]);
    ctx.strokeRect(10, 10, 492, 364);
    ctx.fillStyle = 'rgba(253, 224, 71, 0.82)';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('GEÇİCİ BEKLEME ALANI', 256, 192);
    return new THREE.CanvasTexture(canvas);
  }

  private disposeObject(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) {
        if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
        else mesh.material.dispose();
      }
    });
  }

  private disposeGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const obj = group.children[0];
      group.remove(obj);
      this.disposeObject(obj);
    }
  }
}
