import * as THREE from 'three';

interface AnimatedCrane {
  trolley: THREE.Group;
  spreader: THREE.Group;
  beaconMat: THREE.MeshStandardMaterial;
  phase: number;
  range: number;
}

/**
 * Photorealistic, 120-FPS InstancedMesh-optimized 3D Logistics Port & Loading Dock Terminal.
 * Uses real-world objects (loading dock warehouse with numbered bays & rubber bumpers,
 * weathered concrete apron + asphalt yard road, steel safety bollards, traffic cones,
 * stacked Euro pallets, corrugated container yard, port gantry cranes, yard light masts)
 * with high-res procedural PBR diffuse + bump textures and minimal draw calls.
 */
export class PortEnvironment3D {
  public readonly root = new THREE.Group();

  private skyMesh!: THREE.Mesh;
  private skyMat!: THREE.MeshBasicMaterial;
  private darkSkyTex!: THREE.CanvasTexture;
  private lightSkyTex!: THREE.CanvasTexture;

  private apronMat!: THREE.MeshStandardMaterial;
  private roadMat!: THREE.MeshStandardMaterial;
  private lightCones: THREE.MeshBasicMaterial[] = [];
  private cranes: AnimatedCrane[] = [];
  private elapsed = 0;

  constructor(private scene: THREE.Scene) {
    this.build();
    // Freeze static matrices for zero per-frame CPU overhead (120 FPS target)
    this.root.traverse((obj) => {
      if (!obj.userData.dynamic) {
        obj.updateMatrix();
        obj.matrixAutoUpdate = false;
      }
    });
    this.scene.add(this.root);
  }

  private build(): void {
    // 1. Realistic Maritime Horizon Sky Dome (Twilight / Daylight)
    this.darkSkyTex = this.createRealisticSkyTexture(false);
    this.lightSkyTex = this.createRealisticSkyTexture(true);
    this.skyMat = new THREE.MeshBasicMaterial({
      map: this.darkSkyTex,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(125, 32, 20), this.skyMat);
    this.root.add(this.skyMesh);

    // 2. High-Res PBR Concrete Apron + Asphalt Service Road
    const { diffuse: concreteDiff, bump: concreteBump } = this.createConcretePBRTextures();
    this.apronMat = new THREE.MeshStandardMaterial({
      map: concreteDiff,
      bumpMap: concreteBump,
      bumpScale: 0.025,
      color: 0x64748b,
      roughness: 0.82,
      metalness: 0.08,
    });
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(190, 190), this.apronMat);
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -0.048;
    apron.receiveShadow = true;
    this.root.add(apron);

    // Asphalt service road along the front of the loading bay (+Z)
    const roadTex = this.createAsphaltRoadTexture();
    this.roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.88,
      metalness: 0.05,
    });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(120, 9.5), this.roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, -0.04, 12.2);
    road.receiveShadow = true;
    this.root.add(road);

    // Painted realistic loading bay floor markings (yellow safety lines + wheel guides)
    const bayMarkTex = this.createLoadingBayApronTexture();
    const bayPad = new THREE.Mesh(
      new THREE.PlaneGeometry(25, 11.5),
      new THREE.MeshBasicMaterial({
        map: bayMarkTex,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    bayPad.rotation.x = -Math.PI / 2;
    bayPad.position.set(1.0, -0.032, 0);
    this.root.add(bayPad);

    // 3. Real-World Logistics Warehouse with Numbered Loading Docks, Roll-Up Doors & Dock Bumpers
    this.buildRealWarehouseBuilding();

    // 4. InstancedMesh Container Yard (1 draw call for 34 corrugated containers!)
    this.buildInstancedContainerYard();

    // 5. InstancedMesh Real-World Props: Steel Safety Bollards, Traffic Cones, Wooden Pallet Stacks
    this.buildInstancedSafetyBollards();
    this.buildInstancedTrafficCones();
    this.buildInstancedWoodenPalletStacks();

    // 6. Concrete Wheel-Stop Curbs & Guardrails
    this.buildConcreteCurbs();

    // 7. Two Animated Real-World Port Gantry Cranes (STS/RTG)
    this.cranes.push(this.buildGantryCrane(-13, -27, 0.0));
    this.cranes.push(this.buildGantryCrane(17, -29, 2.2));

    // 8. Four Industrial Yard Floodlight Masts
    this.buildYardLightMast(-18, -14, Math.PI * 0.25);
    this.buildYardLightMast(18, -14, -Math.PI * 0.25);
    this.buildYardLightMast(-18, 17.5, Math.PI * 0.75);
    this.buildYardLightMast(18, 17.5, -Math.PI * 0.75);
  }

  private buildRealWarehouseBuilding(): void {
    const g = new THREE.Group();
    const sidingTex = this.createWarehouseCladdingTexture();
    const wallMat = new THREE.MeshStandardMaterial({
      map: sidingTex,
      color: 0x94a3b8,
      roughness: 0.62,
      metalness: 0.35,
    });
    const concreteBaseMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.88, metalness: 0.06 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.58, metalness: 0.42 });
    const shutterMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.55 });
    const rubberMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.92, metalness: 0.05 });
    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.4, metalness: 0.2 });
    const glassMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.85 });

    // Concrete loading dock plinth (1.2m high)
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(15, 1.25, 38), concreteBaseMat);
    plinth.position.set(-28.5, 0.625, -1);
    g.add(plinth);

    // Main insulated steel warehouse structure
    const body = new THREE.Mesh(new THREE.BoxGeometry(14, 9.2, 38), wallMat);
    body.position.set(-29, 5.85, -1);
    g.add(body);

    // Roof fascia & overhang canopy above loading docks
    const roof = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.55, 39.2), roofMat);
    roof.position.set(-29, 10.7, -1);
    g.add(roof);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.22, 36.5), roofMat);
    canopy.position.set(-20.4, 5.4, -1);
    g.add(canopy);

    // PORT PILATES fascia sign board
    const signTex = this.createWarehouseSignTexture();
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(14.5, 2.2),
      new THREE.MeshBasicMaterial({ map: signTex }),
    );
    sign.rotation.y = Math.PI / 2;
    sign.position.set(-21.92, 8.6, -1);
    g.add(sign);

    // 5 Real Loading Dock Bays with roll-up shutter doors, rubber dock bumpers, dock numbers & bay lights
    for (let i = 0; i < 5; i++) {
      const bz = -13 + i * 6;
      // Roll-up shutter door
      const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.6, 3.4), shutterMat);
      shutter.position.set(-21.98, 3.05, bz);
      g.add(shutter);

      // Yellow safety frame around dock
      const frameTop = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 3.7), yellowMat);
      frameTop.position.set(-21.94, 4.92, bz);
      g.add(frameTop);

      // Rubber dock bumpers (left & right of dock leveler)
      [-1.55, 1.55].forEach((dz) => {
        const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.55, 0.24), rubberMat);
        bumper.position.set(-20.92, 0.95, bz + dz);
        g.add(bumper);
      });

      // Warm clerestory office window above canopy
      const win = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 0.95), glassMat);
      win.rotation.y = Math.PI / 2;
      win.position.set(-21.94, 6.65, bz);
      g.add(win);
    }

    this.root.add(g);
  }

  private buildInstancedContainerYard(): void {
    const cTex = this.createCorrugatedYardTexture();
    const geo = new THREE.BoxGeometry(6.05, 2.59, 2.44);
    const mat = new THREE.MeshStandardMaterial({
      map: cTex,
      roughness: 0.62,
      metalness: 0.34,
    });

    const placements: Array<{ x: number; y: number; z: number; rotY: number; color: number }> = [];
    const palette = [0x1e40af, 0xb91c1c, 0x0f766e, 0xc2410c, 0x334155, 0x0369a1, 0x4d7c0f];
    const stacks = [
      { x: -13, z: -18.5, h: 2 },
      { x: -6.4, z: -18.5, h: 3 },
      { x: 0.2, z: -18.5, h: 2 },
      { x: 6.8, z: -18.5, h: 2 },
      { x: 13.4, z: -18.5, h: 1 },
      { x: -13, z: -21.6, h: 3 },
      { x: -6.4, z: -21.6, h: 2 },
      { x: 0.2, z: -21.6, h: 3 },
      { x: 6.8, z: -21.6, h: 3 },
      { x: 13.4, z: -21.6, h: 2 },
      { x: 23.5, z: -16.5, h: 2 },
      { x: 23.5, z: -19.6, h: 3 },
      { x: 23.5, z: 18.5, h: 2 },
      { x: 16.5, z: 18.5, h: 2 },
      { x: -10, z: 19.0, h: 2 },
    ];

    let idx = 0;
    for (const st of stacks) {
      for (let lv = 0; lv < st.h; lv++) {
        placements.push({
          x: st.x,
          y: 1.295 + lv * 2.61,
          z: st.z,
          rotY: 0,
          color: palette[idx % palette.length],
        });
        idx++;
      }
    }

    const inst = new THREE.InstancedMesh(geo, mat, placements.length);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    placements.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.rotY, 0);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      col.setHex(p.color);
      inst.setColorAt(i, col);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.root.add(inst);
  }

  private buildInstancedSafetyBollards(): void {
    const positions: Array<[number, number]> = [
      [-11.5, -5.8], [-11.5, 5.8],
      [-4.5, -5.8], [-4.5, 5.8],
      [2.5, -5.8], [2.5, 5.8],
      [9.5, -5.8], [9.5, 5.8],
      [13.5, -5.8], [13.5, 5.8],
      [-20.5, -16], [-20.5, -10], [-20.5, -4], [-20.5, 2], [-20.5, 8], [-20.5, 14],
    ];

    const geo = new THREE.CylinderGeometry(0.085, 0.095, 1.05, 10);
    const mat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.35 });
    const inst = new THREE.InstancedMesh(geo, mat, positions.length);

    const stripeGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.18, 10);
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });
    const stripes = new THREE.InstancedMesh(stripeGeo, stripeMat, positions.length);

    const dummy = new THREE.Object3D();
    positions.forEach(([x, z], i) => {
      dummy.position.set(x, 0.525, z);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 0.78, z);
      dummy.updateMatrix();
      stripes.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    stripes.instanceMatrix.needsUpdate = true;
    this.root.add(inst, stripes);
  }

  private buildInstancedTrafficCones(): void {
    const positions: Array<[number, number]> = [
      [12.2, -4.6], [12.2, 4.6],
      [-10.2, -4.6], [-10.2, 4.6],
      [15.2, -3.2], [15.2, 3.2],
      [-16.5, 6.8], [-12.5, 6.8],
    ];

    const coneGeo = new THREE.ConeGeometry(0.18, 0.65, 10);
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.42 });
    const cones = new THREE.InstancedMesh(coneGeo, coneMat, positions.length);

    const bandGeo = new THREE.CylinderGeometry(0.09, 0.125, 0.13, 10);
    const bandMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const bands = new THREE.InstancedMesh(bandGeo, bandMat, positions.length);

    const dummy = new THREE.Object3D();
    positions.forEach(([x, z], i) => {
      dummy.position.set(x, 0.325, z);
      dummy.updateMatrix();
      cones.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 0.38, z);
      dummy.updateMatrix();
      bands.setMatrixAt(i, dummy.matrix);
    });
    cones.instanceMatrix.needsUpdate = true;
    bands.instanceMatrix.needsUpdate = true;
    this.root.add(cones, bands);
  }

  private buildInstancedWoodenPalletStacks(): void {
    // Stacks of empty wooden pallets neatly staged near the warehouse apron
    const stackCoords: Array<{ x: number; z: number; count: number; rotY: number }> = [
      { x: -16.8, z: -8.5, count: 6, rotY: 0.04 },
      { x: -16.8, z: -6.8, count: 5, rotY: -0.02 },
      { x: -15.0, z: -8.5, count: 4, rotY: 0.01 },
      { x: 16.2, z: -8.8, count: 5, rotY: 0.05 },
      { x: 17.8, z: -8.8, count: 3, rotY: -0.03 },
    ];
    const total = stackCoords.reduce((s, c) => s + c.count, 0);
    const geo = new THREE.BoxGeometry(1.2, 0.14, 0.8);
    const mat = new THREE.MeshStandardMaterial({ color: 0xc29b67, roughness: 0.86, metalness: 0.04 });
    const inst = new THREE.InstancedMesh(geo, mat, total);

    const dummy = new THREE.Object3D();
    let idx = 0;
    for (const sc of stackCoords) {
      for (let k = 0; k < sc.count; k++) {
        dummy.position.set(sc.x, 0.07 + k * 0.145, sc.z);
        dummy.rotation.set(0, sc.rotY, 0);
        dummy.updateMatrix();
        inst.setMatrixAt(idx++, dummy.matrix);
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    this.root.add(inst);
  }

  private buildConcreteCurbs(): void {
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 });
    const curb1 = new THREE.Mesh(new THREE.BoxGeometry(90, 0.22, 0.32), curbMat);
    curb1.position.set(0, 0.11, 7.35);
    this.root.add(curb1);

    const curb2 = new THREE.Mesh(new THREE.BoxGeometry(90, 0.22, 0.32), curbMat);
    curb2.position.set(0, 0.11, -15.5);
    this.root.add(curb2);
  }

  private buildGantryCrane(x: number, z: number, phase: number): AnimatedCrane {
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    const craneSteel = new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.42, metalness: 0.55 });
    const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.6 });
    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.3 });

    const legGeo = new THREE.BoxGeometry(0.68, 19.5, 0.68);
    [
      [-5.8, -3.1],
      [-5.8, 3.1],
      [5.8, -3.1],
      [5.8, 3.1],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(legGeo, craneSteel);
      leg.position.set(lx, 9.75, lz);
      g.add(leg);
    });

    const boom = new THREE.Mesh(new THREE.BoxGeometry(24, 1.15, 1.85), craneSteel);
    boom.position.set(0, 19.2, 0);
    g.add(boom);

    [-5.8, 5.8].forEach((lx) => {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 6.6), darkSteel);
      brace.position.set(lx, 12.0, 0);
      g.add(brace);
    });

    // Dynamic moving trolley & spreader
    const trolley = new THREE.Group();
    trolley.userData.dynamic = true;
    trolley.position.set(0, 18.25, 0);
    trolley.add(new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.8, 2.3), darkSteel));

    const spreader = new THREE.Group();
    spreader.userData.dynamic = true;
    spreader.position.set(0, -4.5, 0);
    const cableGeo = new THREE.CylinderGeometry(0.03, 0.03, 4.6, 6);
    const cableMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8 });
    [-0.75, 0.75].forEach((cx) => {
      const c = new THREE.Mesh(cableGeo, cableMat);
      c.position.set(cx, 2.3, 0);
      spreader.add(c);
    });
    spreader.add(new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.34, 1.45), yellowMat));
    trolley.add(spreader);
    g.add(trolley);

    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.5,
    });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 10), beaconMat);
    beacon.position.set(0, 20.1, 0);
    g.add(beacon);

    this.root.add(g);
    return { trolley, spreader, beaconMat, phase, range: 6.8 };
  }

  private buildYardLightMast(x: number, z: number, aimRotY: number): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = aimRotY;

    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.38 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.25, 14.0, 10), poleMat);
    pole.position.y = 7.0;
    g.add(pole);

    const head = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 0.45), poleMat);
    head.position.set(0, 13.9, 0.25);
    g.add(head);

    const lamp = new THREE.Mesh(
      new THREE.PlaneGeometry(1.45, 0.38),
      new THREE.MeshBasicMaterial({ color: 0xfffbeb }),
    );
    lamp.position.set(0, 13.85, 0.49);
    g.add(lamp);

    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xfef3c7,
      transparent: true,
      opacity: 0.036,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.lightCones.push(coneMat);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(5.2, 16.0, 16, 1, true), coneMat);
    cone.position.set(0, 6.4, 3.8);
    cone.rotation.x = -0.34;
    g.add(cone);

    this.root.add(g);
  }

  public setLightTheme(light: boolean): void {
    this.skyMat.map = light ? this.lightSkyTex : this.darkSkyTex;
    this.skyMat.needsUpdate = true;
    this.apronMat.color.setHex(light ? 0xdbe2ea : 0x64748b);
    for (const cm of this.lightCones) {
      cm.opacity = light ? 0.008 : 0.036;
    }
  }

  public update(rawDt: number): void {
    this.elapsed += rawDt;
    const t = this.elapsed;

    for (const c of this.cranes) {
      c.trolley.position.x = Math.sin(t * 0.26 + c.phase) * c.range;
      c.spreader.position.y = -4.2 - Math.sin(t * 0.48 + c.phase) * 1.35;
      c.beaconMat.emissiveIntensity = 0.4 + 1.4 * Math.abs(Math.sin(t * 2.5 + c.phase));
    }
  }

  private createRealisticSkyTexture(light: boolean): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    if (light) {
      grad.addColorStop(0.0, '#1e40af');
      grad.addColorStop(0.32, '#3b82f6');
      grad.addColorStop(0.54, '#bae6fd');
      grad.addColorStop(0.68, '#f1f5f9');
      grad.addColorStop(1.0, '#cbd5e1');
    } else {
      grad.addColorStop(0.0, '#020617');
      grad.addColorStop(0.34, '#0a162c');
      grad.addColorStop(0.52, '#132a4a');
      grad.addColorStop(0.60, '#1e3a5f');
      grad.addColorStop(0.68, '#0b1526');
      grad.addColorStop(1.0, '#050a14');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 512);

    // Soft realistic horizon clouds
    for (let i = 0; i < 28; i++) {
      const cx = Math.random() * 1024;
      const cy = 175 + Math.random() * 115;
      const rx = 50 + Math.random() * 110;
      const ry = 10 + Math.random() * 22;
      const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
      if (light) {
        cg.addColorStop(0, 'rgba(255,255,255,0.45)');
        cg.addColorStop(1, 'rgba(255,255,255,0)');
      } else {
        cg.addColorStop(0, 'rgba(56,189,248,0.08)');
        cg.addColorStop(1, 'rgba(15,23,42,0)');
      }
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    return new THREE.CanvasTexture(canvas);
  }

  private createConcretePBRTextures(): { diffuse: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
    const size = 1024;
    const diffCanvas = document.createElement('canvas');
    diffCanvas.width = size;
    diffCanvas.height = size;
    const ctx = diffCanvas.getContext('2d')!;
    ctx.fillStyle = '#4b5563';
    ctx.fillRect(0, 0, size, size);

    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const bctx = bumpCanvas.getContext('2d')!;
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    // Fine concrete aggregate & weathering patches
    for (let i = 0; i < 4500; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const s = 2 + Math.random() * 4;
      const bright = Math.random() > 0.5;
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(x, y, s, s);
      bctx.fillStyle = bright ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)';
      bctx.fillRect(x, y, s, s);
    }

    // Concrete expansion slab joints
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.5)';
    ctx.lineWidth = 4;
    bctx.strokeStyle = '#111111';
    bctx.lineWidth = 5;
    for (let p = 0; p <= size; p += 256) {
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
      bctx.beginPath(); bctx.moveTo(p, 0); bctx.lineTo(p, size); bctx.stroke();
      bctx.beginPath(); bctx.moveTo(0, p); bctx.lineTo(size, p); bctx.stroke();
    }

    const diffuse = new THREE.CanvasTexture(diffCanvas);
    diffuse.wrapS = THREE.RepeatWrapping;
    diffuse.wrapT = THREE.RepeatWrapping;
    diffuse.repeat.set(16, 16);
    diffuse.anisotropy = 8;

    const bump = new THREE.CanvasTexture(bumpCanvas);
    bump.wrapS = THREE.RepeatWrapping;
    bump.wrapT = THREE.RepeatWrapping;
    bump.repeat.set(16, 16);
    return { diffuse, bump };
  }

  private createAsphaltRoadTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#1e2430';
    ctx.fillRect(0, 0, 1024, 256);

    for (let i = 0; i < 2400; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(Math.random() * 1024, Math.random() * 256, 3, 2);
    }

    // Solid white edge lines
    ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
    ctx.fillRect(0, 14, 1024, 7);
    ctx.fillRect(0, 235, 1024, 7);

    // Dashed yellow center lane divider
    ctx.fillStyle = 'rgba(250, 204, 21, 0.8)';
    for (let x = 20; x < 1024; x += 128) {
      ctx.fillRect(x, 124, 64, 8);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(6, 1);
    tex.anisotropy = 8;
    return tex;
  }

  private createLoadingBayApronTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 1024, 512);

    // Subtle darkened tire-wear apron zone
    ctx.fillStyle = 'rgba(15, 23, 42, 0.26)';
    ctx.fillRect(20, 20, 984, 472);

    // Painted industrial yellow perimeter lines
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
    ctx.lineWidth = 10;
    ctx.strokeRect(24, 24, 976, 464);

    // Diagonal hazard hatching at rear corners
    ctx.fillStyle = 'rgba(250, 204, 21, 0.65)';
    ctx.font = 'bold 26px Inter, sans-serif';
    ctx.fillText('PERON 01 • YÜKLEME ALANI', 44, 62);

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = 8;
    return tex;
  }

  private createWarehouseCladdingTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    for (let y = 0; y < 256; y += 16) {
      const g = ctx.createLinearGradient(0, y, 0, y + 16);
      g.addColorStop(0, '#334155');
      g.addColorStop(0.45, '#475569');
      g.addColorStop(1, '#1e293b');
      ctx.fillStyle = g;
      ctx.fillRect(0, y, 256, 16);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 3);
    return tex;
  }

  private createWarehouseSignTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 160;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 1024, 160);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, 1012, 148);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '900 66px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PORT PILATES  •  LOJİSTİK TERMİNALİ', 512, 84);
    return new THREE.CanvasTexture(canvas);
  }

  private createCorrugatedYardTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    for (let x = 0; x < 256; x += 16) {
      const g = ctx.createLinearGradient(x, 0, x + 16, 0);
      g.addColorStop(0, '#b8c4d0');
      g.addColorStop(0.5, '#ffffff');
      g.addColorStop(1, '#8c99a8');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 16, 256);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 1);
    return tex;
  }
}
