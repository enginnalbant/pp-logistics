import * as THREE from 'three';
import { getLightingFXTextures, type LightingFXTextures } from './lightingFX';

interface AnimatedCrane {
  trolley: THREE.Group;
  spreader: THREE.Group;
  beaconMat: THREE.MeshStandardMaterial;
  phase: number;
  range: number;
}

interface AnimatedYardTruck {
  group: THREE.Group;
  beaconMat: THREE.MeshStandardMaterial;
  beaconSweep: THREE.Group;
  beaconHalo: THREE.Sprite;
  wheels: THREE.Mesh[];
  xMin: number;
  xMax: number;
  speed: number;
  dir: number;
}

interface DockStatusLight {
  mat: THREE.MeshStandardMaterial;
  halo: THREE.Sprite;
  phase: number;
  isGreen: boolean;
}

interface WavingFlag {
  mesh: THREE.Mesh;
  basePositions: Float32Array;
  phase: number;
}

/**
 * Photorealistic "Blue Hour Industrial Digital Twin" 3D Logistics Terminal Environment.
 * Features:
 * - Deep blue-hour twilight sky dome & dark navy horizon atmosphere
 * - Wet brushed industrial concrete (MeshPhysicalMaterial clearcoat + Sobel Normal + Variable Roughness puddles)
 * - Porous rain-sheen asphalt service road with dashed yellow lines & curbs
 * - Detailed Logistics Terminal Building: ribbed dark steel cladding, 5 physical dock shelters
 *   with compression foam seals, rolling sectional doors, warm illuminated upper office windows,
 *   wall-mounted 4000K tungsten floodlights, backlit "PORT PILATES • LOJİSTİK TERMİNALİ" sign
 * - Dual flagpoles with waving Turkish Flag (Ay-Yıldız) and PORT PILATES facility flag
 * - Detailed European Red Tractor-Trailer (grille, windshield, wipers, mirrors, rimmed tires, dual headlights)
 *   pulling a 40ft corrugated blue container trailer
 * - InstancedMesh industrial props (weighted traffic cones, steel bollards, colorful barrels, EUR pallet stacks)
 * - Subtle drifting atmospheric micro-dust particles under floodlights (120 FPS optimized)
 */
export class PortEnvironment3D {
  public readonly root = new THREE.Group();

  private skyMesh!: THREE.Mesh;
  private skyMat!: THREE.MeshBasicMaterial;
  private darkSkyTex!: THREE.CanvasTexture;
  private lightSkyTex!: THREE.CanvasTexture;

  private apronMat!: THREE.MeshPhysicalMaterial;
  private roadMat!: THREE.MeshPhysicalMaterial;
  private lightPools: THREE.MeshBasicMaterial[] = [];
  private wallLights: THREE.PointLight[] = [];
  private cranes: AnimatedCrane[] = [];
  private yardTruck!: AnimatedYardTruck;
  private dockLights: DockStatusLight[] = [];
  private flags: WavingFlag[] = [];
  private dustPoints!: THREE.Points;
  private dustBaseY!: Float32Array;
  private elapsed = 0;
  private maxAniso: number;
  private fx: LightingFXTextures;

  constructor(private scene: THREE.Scene, maxAnisotropy = 8) {
    this.maxAniso = Math.min(16, Math.max(4, maxAnisotropy));
    this.fx = getLightingFXTextures();
    this.build();
    // Freeze static matrices for high FPS
    this.root.traverse((obj) => {
      if (!obj.userData.dynamic) {
        obj.updateMatrix();
        obj.matrixAutoUpdate = false;
      }
    });
    this.scene.add(this.root);
  }

  private build(): void {
    // 1. Blue Hour Twilight Sky Dome
    this.darkSkyTex = this.createRealisticSkyTexture(false);
    this.lightSkyTex = this.createRealisticSkyTexture(true);
    this.skyMat = new THREE.MeshBasicMaterial({
      map: this.darkSkyTex,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(140, 32, 20), this.skyMat);
    this.root.add(this.skyMesh);

    // 2. Wet Brushed Industrial Concrete Yard (MeshPhysicalMaterial + Clearcoat + Variable Roughness Puddles)
    const concretePBR = this.createConcretePBRTextures();
    this.apronMat = new THREE.MeshPhysicalMaterial({
      map: concretePBR.diffuse,
      normalMap: concretePBR.normal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: concretePBR.roughness,
      color: 0x6f7f94,
      roughness: 0.78,
      metalness: 0.08,
      clearcoat: 0.34,
      clearcoatRoughness: 0.24,
    });
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(210, 210), this.apronMat);
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -0.048;
    apron.receiveShadow = true;
    this.root.add(apron);

    // Specular wet puddles reflecting warm dock lights & blue-hour sky
    this.buildReflectivePuddles();

    // 3. Rain-Sheen Porous Asphalt Service Road (+Z)
    const asphaltPBR = this.createAsphaltRoadPBRTextures();
    this.roadMat = new THREE.MeshPhysicalMaterial({
      map: asphaltPBR.diffuse,
      normalMap: asphaltPBR.normal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.52,
      metalness: 0.08,
      clearcoat: 0.42,
      clearcoatRoughness: 0.2,
    });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(145, 9.8), this.roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, -0.04, 12.2);
    road.receiveShadow = true;
    this.root.add(road);

    // 4. Weathered Yellow Loading Bay Markings (2K Alpha Decal preserving concrete speculars)
    const bayMarkTex = this.createLoadingBayApronTexture();
    const bayPad = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 12.0),
      new THREE.MeshBasicMaterial({
        map: bayMarkTex,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      }),
    );
    bayPad.rotation.x = -Math.PI / 2;
    bayPad.position.set(1.0, -0.032, 0);
    this.root.add(bayPad);

    // 5. Industrial Logistics Terminal Building (Dock Shelters, Sectional Doors, Backlit Sign, 4000K Floodlights)
    this.buildRealWarehouseBuilding();

    // 6. Instanced Corrugated Container Yard
    this.buildInstancedContainerYard();

    // 7. Instanced High-Detail Industrial Props
    this.buildInstancedSafetyBollards();
    this.buildInstancedTrafficCones();
    this.buildInstancedWoodenPalletStacks();
    this.buildInstancedOilDrumsAndIBCTanks();
    this.buildConcreteCurbsAndFence();

    // 8. Parked White Reefer Semi-Truck at Right Dock
    this.buildParkedDockTruck(-14.2, -13.0);

    // 9. Detailed Red European Tractor-Trailer (40ft Blue Container) driving on wet road
    this.yardTruck = this.buildDetailedEuropeanRedTruck();

    // 10. Two Port Gantry Cranes in Background
    this.cranes.push(this.buildGantryCrane(-13, -27, 0.0));
    this.cranes.push(this.buildGantryCrane(17, -29, 2.2));

    // 11. Dual Flagpoles: Waving Turkish Flag & PORT PILATES Facility Flag
    this.buildFlagpole(-18.5, 8.6, this.createTurkishFlagTexture(), 0.0);
    this.buildFlagpole(-16.4, 8.6, this.createFacilityFlagTexture(), 1.5);

    // 12. Four Industrial Yard Floodlight Masts (Warm 4000K LED + Ground Illumination Pools)
    this.buildYardLightMast(-18, -14, Math.PI * 0.25);
    this.buildYardLightMast(18, -14, -Math.PI * 0.25);
    this.buildYardLightMast(-18, 17.5, Math.PI * 0.75);
    this.buildYardLightMast(18, 17.5, -Math.PI * 0.75);

    // 13. Subtle Atmospheric Micro-Dust Particles
    this.buildAtmosphericParticles();
  }

  private buildReflectivePuddles(): void {
    const puddleMat = new THREE.MeshPhysicalMaterial({
      color: 0x0c1628,
      roughness: 0.04,
      metalness: 0.85,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const puddles: Array<[number, number, number, number]> = [
      [8.5, 5.2, 3.2, 1.8],
      [-7.2, 6.1, 2.6, 1.5],
      [14.0, -6.5, 3.6, 2.0],
      [-12.5, 1.8, 2.4, 1.4],
      [3.5, -7.8, 2.9, 1.4],
    ];
    for (const [x, z, sx, sz] of puddles) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(1, 24), puddleMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, -0.036, z);
      m.scale.set(sx, sz, 1);
      this.root.add(m);
    }
  }

  private buildRealWarehouseBuilding(): void {
    const g = new THREE.Group();
    const sidingPBR = this.createWarehouseCladdingPBR();
    const wallMat = new THREE.MeshStandardMaterial({
      map: sidingPBR.diffuse,
      normalMap: sidingPBR.normal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      color: 0x4b5c72,
      roughness: 0.48,
      metalness: 0.52,
    });
    const concreteBaseMat = new THREE.MeshStandardMaterial({ color: 0x3b4758, roughness: 0.85, metalness: 0.08 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x162032, roughness: 0.48, metalness: 0.55 });
    const shelterFoamMat = new THREE.MeshStandardMaterial({ color: 0x0b111c, roughness: 0.92, metalness: 0.05 });
    const shutterMat = new THREE.MeshStandardMaterial({
      map: sidingPBR.diffuse,
      color: 0x64748b,
      roughness: 0.42,
      metalness: 0.55,
    });
    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.36, metalness: 0.28 });
    const officeGlassMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xfde68a,
      emissiveIntensity: 0.65,
      roughness: 0.14,
      metalness: 0.6,
    });
    const hvacMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.52, metalness: 0.5 });

    // Concrete loading dock plinth (1.25m high)
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(15, 1.25, 38), concreteBaseMat);
    plinth.position.set(-28.5, 0.625, -1);
    g.add(plinth);

    // Main insulated dark ribbed steel warehouse structure
    const body = new THREE.Mesh(new THREE.BoxGeometry(14, 9.6, 38), wallMat);
    body.position.set(-29, 6.05, -1);
    g.add(body);

    // Roof fascia & overhang canopy above loading docks
    const roof = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.55, 39.2), roofMat);
    roof.position.set(-29, 11.1, -1);
    g.add(roof);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.24, 37.0), roofMat);
    canopy.position.set(-20.3, 5.45, -1);
    g.add(canopy);

    // Rooftop HVAC & exhaust units
    [-11, -2, 7].forEach((hz) => {
      const unit = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.45, 3.0), hvacMat);
      unit.position.set(-27.5, 12.05, hz);
      g.add(unit);
    });

    // Backlit Warm-Halo Building Sign: "PORT PILATES • LOJİSTİK TERMİNALİ"
    const signTex = this.createWarehouseSignTexture();
    const signBackplate = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 2.55, 16.0),
      new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.35, metalness: 0.7 }),
    );
    signBackplate.position.set(-21.95, 9.1, -1);
    g.add(signBackplate);

    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(15.6, 2.3),
      new THREE.MeshBasicMaterial({ map: signTex }),
    );
    sign.rotation.y = Math.PI / 2;
    sign.position.set(-21.84, 9.1, -1);
    g.add(sign);

    // Soft backlit wall halo behind sign
    const signHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.fx.warmHalo,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      }),
    );
    signHalo.position.set(-21.7, 9.1, -1);
    signHalo.scale.set(16, 4.2, 1);
    g.add(signHalo);

    // 5 Physical Loading Dock Bays with compression foam dock shelters, sectional doors, 4000K wall floodlights & status LEDs
    for (let i = 0; i < 5; i++) {
      const bz = -13 + i * 6;

      // Recessed rolling sectional door
      const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.55, 3.3), shutterMat);
      shutter.position.set(-21.96, 3.05, bz);
      g.add(shutter);

      // Physical Dock Shelter (black compression foam side pads + top header cushion)
      [-1.78, 1.78].forEach((dz) => {
        const pad = new THREE.Mesh(new THREE.BoxGeometry(0.62, 3.7, 0.36), shelterFoamMat);
        pad.position.set(-21.72, 3.08, bz + dz);
        g.add(pad);
        // Yellow guide stripe on foam pad
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.6, 0.08), yellowMat);
        stripe.position.set(-21.4, 2.4, bz + dz);
        g.add(stripe);
      });
      const topPad = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.42, 3.92), shelterFoamMat);
      topPad.position.set(-21.72, 5.05, bz);
      g.add(topPad);

      // Steel dock leveler plate & rubber dock bumpers
      const leveler = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.08, 2.5), roofMat);
      leveler.position.set(-20.85, 1.24, bz);
      g.add(leveler);

      [-1.55, 1.55].forEach((dz) => {
        const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.58, 0.26), shelterFoamMat);
        bumper.position.set(-20.9, 0.95, bz + dz);
        g.add(bumper);
      });

      // Warm 4000K Wall-Mounted Dock Floodlight under canopy + subtle halo
      const fixture = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.55), roofMat);
      fixture.position.set(-21.55, 5.32, bz);
      g.add(fixture);

      const lampHalo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.fx.warmHalo,
          blending: THREE.AdditiveBlending,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        }),
      );
      lampHalo.position.set(-21.35, 5.24, bz);
      lampHalo.scale.set(2.4, 2.4, 1);
      g.add(lampHalo);

      // Warm ground illumination pool on wet concrete below each dock floodlight
      const dockPoolMat = new THREE.MeshBasicMaterial({
        map: this.fx.warmGroundPool,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.lightPools.push(dockPoolMat);
      const dockPool = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 6.4), dockPoolMat);
      dockPool.rotation.x = -Math.PI / 2;
      dockPool.position.set(-18.6, 0.014, bz);
      g.add(dockPool);

      // Add real warm PointLight on alternate bays (2 total for 120 FPS budget)
      if (i === 1 || i === 3) {
        const pt = new THREE.PointLight(0xffdfb0, 5.5, 18, 1.5);
        pt.position.set(-19.5, 4.9, bz);
        this.wallLights.push(pt);
        g.add(pt);
      }

      // Red/Green Dock Traffic Status LED + Halo
      const isGreen = i !== 0;
      const lightColor = isGreen ? 0x22c55e : 0xef4444;
      const statusMat = new THREE.MeshStandardMaterial({
        color: lightColor,
        emissive: lightColor,
        emissiveIntensity: 1.5,
        roughness: 0.2,
      });
      const statusLamp = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 10), statusMat);
      statusLamp.position.set(-21.62, 4.75, bz + 2.15);
      statusLamp.userData.dynamic = true;
      g.add(statusLamp);

      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: isGreen ? this.fx.greenHalo : this.fx.redHalo,
          blending: THREE.AdditiveBlending,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        }),
      );
      halo.position.set(-21.55, 4.75, bz + 2.15);
      halo.scale.set(1.0, 1.0, 1);
      halo.userData.dynamic = true;
      g.add(halo);
      this.dockLights.push({ mat: statusMat, halo, phase: i * 1.1, isGreen });

      // Upper-level warm illuminated office window with mullions
      const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.25, 4.35), roofMat);
      winFrame.position.set(-21.95, 6.95, bz);
      g.add(winFrame);

      const win = new THREE.Mesh(new THREE.PlaneGeometry(4.1, 1.02), officeGlassMat);
      win.rotation.y = Math.PI / 2;
      win.position.set(-21.86, 6.95, bz);
      g.add(win);
    }

    this.root.add(g);
  }

  private buildInstancedContainerYard(): void {
    const cPBR = this.createCorrugatedYardPBR();
    const geo = new THREE.BoxGeometry(6.05, 2.59, 2.44);
    const mat = new THREE.MeshStandardMaterial({
      map: cPBR.diffuse,
      normalMap: cPBR.normal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughness: 0.48,
      metalness: 0.46,
    });

    const placements: Array<{ x: number; y: number; z: number; rotY: number; color: number }> = [];
    const palette = [0x1e3a6e, 0x1e40af, 0x0f5e6e, 0x991b1b, 0x334155, 0x1d4ed8];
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

    const geo = new THREE.CylinderGeometry(0.085, 0.095, 1.05, 12);
    const mat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.3, metalness: 0.42 });
    const inst = new THREE.InstancedMesh(geo, mat, positions.length);

    const stripeGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.2, 12);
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

    const baseGeo = new THREE.BoxGeometry(0.42, 0.06, 0.42);
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.9 });
    const bases = new THREE.InstancedMesh(baseGeo, baseMat, positions.length);

    const coneGeo = new THREE.ConeGeometry(0.17, 0.65, 12);
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.35 });
    const cones = new THREE.InstancedMesh(coneGeo, coneMat, positions.length);

    const bandGeo = new THREE.CylinderGeometry(0.085, 0.12, 0.14, 12);
    const bandMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const bands = new THREE.InstancedMesh(bandGeo, bandMat, positions.length);

    const dummy = new THREE.Object3D();
    positions.forEach(([x, z], i) => {
      dummy.position.set(x, 0.03, z);
      dummy.updateMatrix();
      bases.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 0.36, z);
      dummy.updateMatrix();
      cones.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 0.42, z);
      dummy.updateMatrix();
      bands.setMatrixAt(i, dummy.matrix);
    });
    bases.instanceMatrix.needsUpdate = true;
    cones.instanceMatrix.needsUpdate = true;
    bands.instanceMatrix.needsUpdate = true;
    this.root.add(bases, cones, bands);
  }

  private buildInstancedWoodenPalletStacks(): void {
    const stackCoords: Array<{ x: number; z: number; count: number; rotY: number }> = [
      { x: -16.8, z: -8.5, count: 6, rotY: 0.04 },
      { x: -16.8, z: -6.8, count: 5, rotY: -0.02 },
      { x: -15.0, z: -8.5, count: 4, rotY: 0.01 },
      { x: 16.2, z: -8.8, count: 5, rotY: 0.05 },
      { x: 17.8, z: -8.8, count: 3, rotY: -0.03 },
    ];
    const total = stackCoords.reduce((s, c) => s + c.count, 0);
    const woodTex = this.createWoodPlankTexture();
    const geo = new THREE.BoxGeometry(1.2, 0.14, 0.8);
    const mat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.84, metalness: 0.04 });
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

  private buildInstancedOilDrumsAndIBCTanks(): void {
    const drumCoords: Array<{ x: number; z: number; color: number }> = [
      { x: -18.2, z: 3.2, color: 0x1d4ed8 },
      { x: -18.2, z: 3.9, color: 0xb91c1c },
      { x: -17.5, z: 3.55, color: 0xeab308 },
      { x: -18.2, z: 4.6, color: 0x1d4ed8 },
      { x: 17.2, z: -11.5, color: 0x0f766e },
      { x: 17.9, z: -11.5, color: 0xb91c1c },
      { x: 17.55, z: -12.2, color: 0xeab308 },
    ];
    const drumGeo = new THREE.CylinderGeometry(0.29, 0.29, 0.88, 16);
    const drumMat = new THREE.MeshStandardMaterial({ roughness: 0.34, metalness: 0.68 });
    const drums = new THREE.InstancedMesh(drumGeo, drumMat, drumCoords.length);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    drumCoords.forEach((d, i) => {
      dummy.position.set(d.x, 0.44, d.z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      drums.setMatrixAt(i, dummy.matrix);
      col.setHex(d.color);
      drums.setColorAt(i, col);
    });
    drums.instanceMatrix.needsUpdate = true;
    if (drums.instanceColor) drums.instanceColor.needsUpdate = true;
    this.root.add(drums);

    // IBC Tote Tanks
    const ibcCoords: Array<[number, number]> = [
      [-18.0, -3.2],
      [-18.0, -1.8],
      [16.2, -11.8],
    ];
    const tankGeo = new THREE.BoxGeometry(1.0, 1.0, 1.18);
    const tankMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.32, metalness: 0.12 });
    const tanks = new THREE.InstancedMesh(tankGeo, tankMat, ibcCoords.length);

    const baseGeo = new THREE.BoxGeometry(1.04, 0.16, 1.22);
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.6 });
    const bases = new THREE.InstancedMesh(baseGeo, baseMat, ibcCoords.length);

    ibcCoords.forEach(([x, z], i) => {
      dummy.position.set(x, 0.66, z);
      dummy.updateMatrix();
      tanks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 0.08, z);
      dummy.updateMatrix();
      bases.setMatrixAt(i, dummy.matrix);
    });
    tanks.instanceMatrix.needsUpdate = true;
    bases.instanceMatrix.needsUpdate = true;
    this.root.add(tanks, bases);
  }

  private buildConcreteCurbsAndFence(): void {
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.82 });
    const curb1 = new THREE.Mesh(new THREE.BoxGeometry(100, 0.22, 0.32), curbMat);
    curb1.position.set(0, 0.11, 7.25);
    this.root.add(curb1);

    const curb2 = new THREE.Mesh(new THREE.BoxGeometry(100, 0.22, 0.32), curbMat);
    curb2.position.set(0, 0.11, -15.5);
    this.root.add(curb2);

    const postCount = 24;
    const postGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.45 });
    const posts = new THREE.InstancedMesh(postGeo, postMat, postCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < postCount; i++) {
      dummy.position.set(-22 + i * 2.4, 1.3, -24.5);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);
    }
    posts.instanceMatrix.needsUpdate = true;
    this.root.add(posts);
  }

  private buildParkedDockTruck(x: number, z: number): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    const trailerMat = new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, roughness: 0.36, metalness: 0.25, clearcoat: 0.3 });
    const cabMat = new THREE.MeshPhysicalMaterial({ color: 0x1e293b, roughness: 0.28, metalness: 0.5, clearcoat: 0.6 });
    const chassisMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6, metalness: 0.55 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.9 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.85 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0f172a, roughness: 0.06, metalness: 0.9, clearcoat: 1.0 });

    const trailer = new THREE.Mesh(new THREE.BoxGeometry(9.6, 2.75, 2.52), trailerMat);
    trailer.position.set(-1.6, 2.48, 0);
    g.add(trailer);

    // Reefer refrigeration unit on trailer front
    const reefer = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.4, 1.9), trailerMat);
    reefer.position.set(3.38, 2.95, 0);
    g.add(reefer);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.6, 2.42), cabMat);
    cab.position.set(4.65, 2.08, 0);
    g.add(cab);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.08, 2.15), glassMat);
    windshield.position.set(5.9, 2.48, 0);
    g.add(windshield);

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.38, 1.8), chassisMat);
    chassis.position.set(-0.2, 0.95, 0);
    g.add(chassis);

    const wheelGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.34, 14);
    wheelGeo.rotateX(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.36, 12);
    rimGeo.rotateX(Math.PI / 2);
    [-5.2, -4.0, 2.6, 4.9].forEach((wx) => {
      [-1.12, 1.12].forEach((wz) => {
        const w = new THREE.Mesh(wheelGeo, tireMat);
        w.position.set(wx, 0.5, wz);
        g.add(w);
        const r = new THREE.Mesh(rimGeo, rimMat);
        r.position.set(wx, 0.5, wz);
        g.add(r);
      });
    });

    this.root.add(g);
  }

  /**
   * High-detail European Red Tractor-Trailer (Scania/Volvo inspired cab with grille,
   * side mirrors, windshield, wipers, rimmed wheels, dual Fresnel headlights & wet road reflection)
   * pulling a corrugated 40ft blue container trailer.
   */
  private buildDetailedEuropeanRedTruck(): AnimatedYardTruck {
    const g = new THREE.Group();
    g.userData.dynamic = true;
    g.position.set(-22, 0, 12.2);

    const redCabMat = new THREE.MeshPhysicalMaterial({
      color: 0xb91c1c,
      roughness: 0.22,
      metalness: 0.35,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
    });
    const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.55, metalness: 0.5 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.18, metalness: 0.92 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b1526,
      roughness: 0.05,
      metalness: 0.9,
      clearcoat: 1.0,
    });
    const cPBR = this.createCorrugatedYardPBR();
    const blueContainerMat = new THREE.MeshStandardMaterial({
      map: cPBR.diffuse,
      normalMap: cPBR.normal,
      color: 0x1e3a6e,
      roughness: 0.46,
      metalness: 0.48,
    });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x090d16, roughness: 0.9 });
    const headlightMat = new THREE.MeshBasicMaterial({ map: this.fx.headlightLens });
    const taillightMat = new THREE.MeshBasicMaterial({ map: this.fx.taillightLens });
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.6,
      transparent: true,
      opacity: 0.78,
    });

    // Long 40ft container chassis
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.34, 2.15), darkTrimMat);
    chassis.position.set(-0.6, 0.92, 0);
    g.add(chassis);

    // Corrugated dark blue container on trailer
    const cargo = new THREE.Mesh(new THREE.BoxGeometry(7.6, 2.6, 2.44), blueContainerMat);
    cargo.position.set(-2.2, 2.38, 0);
    g.add(cargo);

    // European Red Tractor Cab
    const cabLower = new THREE.Mesh(new THREE.BoxGeometry(2.55, 1.55, 2.36), redCabMat);
    cabLower.position.set(3.85, 1.72, 0);
    g.add(cabLower);

    const cabUpper = new THREE.Mesh(new THREE.BoxGeometry(2.38, 1.15, 2.3), redCabMat);
    cabUpper.position.set(3.78, 2.95, 0);
    g.add(cabUpper);

    // Aerodynamic roof spoiler
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.52, 2.24), redCabMat);
    spoiler.position.set(3.05, 3.68, 0);
    spoiler.rotation.z = 0.24;
    g.add(spoiler);

    // Front dark grille + horizontal chrome slats (Scania-style)
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.15, 1.72), darkTrimMat);
    grille.position.set(5.12, 1.58, 0);
    g.add(grille);
    for (let gy = 0; gy < 4; gy++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 1.56), chromeMat);
      slat.position.set(5.14, 1.2 + gy * 0.24, 0);
      g.add(slat);
    }

    // Front windshield + side windows + sun visor + side mirrors
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.92, 2.12), glassMat);
    windshield.position.set(4.99, 2.86, 0);
    g.add(windshield);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 2.28), darkTrimMat);
    visor.position.set(5.06, 3.38, 0);
    g.add(visor);

    [-1.28, 1.28].forEach((mz) => {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.52, 0.16), darkTrimMat);
      mirror.position.set(4.85, 2.68, mz);
      g.add(mirror);
    });

    // Dual Fresnel Headlights + Warm Lens Halos + LED Taillights
    const hlHaloMat = new THREE.SpriteMaterial({
      map: this.fx.warmHalo,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const tlHaloMat = new THREE.SpriteMaterial({
      map: this.fx.redHalo,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    [-0.86, 0.86].forEach((lz) => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 0.36), headlightMat);
      hl.position.set(5.14, 1.12, lz);
      g.add(hl);

      const halo = new THREE.Sprite(hlHaloMat);
      halo.position.set(5.26, 1.12, lz);
      halo.scale.set(1.35, 1.35, 1);
      g.add(halo);

      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 0.34), taillightMat);
      tl.position.set(-6.32, 1.05, lz);
      g.add(tl);

      const tlHalo = new THREE.Sprite(tlHaloMat);
      tlHalo.position.set(-6.42, 1.05, lz);
      tlHalo.scale.set(0.85, 0.85, 1);
      g.add(tlHalo);
    });

    // Realistic dual-beam headlight ground throw across wet asphalt
    const roadPool = new THREE.Mesh(
      new THREE.PlaneGeometry(13.0, 5.2),
      new THREE.MeshBasicMaterial({
        map: this.fx.headlightGroundPattern,
        transparent: true,
        opacity: 0.64,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    roadPool.rotation.x = -Math.PI / 2;
    roadPool.position.set(11.4, 0.032, 0);
    g.add(roadPool);

    // Translucent roof amber beacon with internal spinning reflector
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.22, 14), beaconMat);
    beacon.position.set(4.1, 3.62, 0);
    g.add(beacon);

    const beaconSweep = new THREE.Group();
    beaconSweep.userData.dynamic = true;
    beaconSweep.position.set(4.1, 3.62, 0);
    const reflector = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.13, 0.025),
      new THREE.MeshBasicMaterial({ color: 0xfffbeb }),
    );
    reflector.position.set(0.04, 0, 0);
    beaconSweep.add(reflector);
    g.add(beaconSweep);

    const beaconHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.fx.amberHalo,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      }),
    );
    beaconHalo.position.set(4.1, 3.68, 0);
    beaconHalo.scale.set(1.2, 1.2, 1);
    beaconHalo.userData.dynamic = true;
    g.add(beaconHalo);

    // Rimmed wheels
    const wheels: THREE.Mesh[] = [];
    const wheelGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.34, 14);
    wheelGeo.rotateX(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.36, 12);
    rimGeo.rotateX(Math.PI / 2);
    [-4.8, -3.7, 2.3, 4.3].forEach((wx) => {
      [-1.1, 1.1].forEach((wz) => {
        const w = new THREE.Mesh(wheelGeo, tireMat);
        w.position.set(wx, 0.5, wz);
        w.userData.dynamic = true;
        const rim = new THREE.Mesh(rimGeo, chromeMat);
        w.add(rim);
        g.add(w);
        wheels.push(w);
      });
    });

    this.root.add(g);
    return { group: g, beaconMat, beaconSweep, beaconHalo, wheels, xMin: -54, xMax: 54, speed: 4.8, dir: 1 };
  }

  private buildGantryCrane(x: number, z: number, phase: number): AnimatedCrane {
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    const craneSteel = new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.38, metalness: 0.6 });
    const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.48, metalness: 0.62 });
    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.32 });
    const hoistedMat = new THREE.MeshStandardMaterial({ color: 0x1e3a6e, roughness: 0.5, metalness: 0.45 });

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
    spreader.add(new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.34, 1.45), yellowMat));

    const hoistedBox = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.35, 2.3), hoistedMat);
    hoistedBox.position.set(0, -1.35, 0);
    spreader.add(hoistedBox);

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

  private buildFlagpole(x: number, z: number, flagTex: THREE.CanvasTexture, phase: number): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.075, 8.6, 10),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.82, roughness: 0.24 }),
    );
    pole.position.y = 4.3;
    g.add(pole);

    const finial = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.85, roughness: 0.2 }),
    );
    finial.position.y = 8.65;
    g.add(finial);

    const flagGeo = new THREE.PlaneGeometry(1.75, 1.12, 10, 3);
    flagGeo.translate(0.875, 0, 0);
    const flagMat = new THREE.MeshStandardMaterial({
      map: flagTex,
      roughness: 0.58,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const flagMesh = new THREE.Mesh(flagGeo, flagMat);
    flagMesh.position.set(0.04, 7.9, 0);
    flagMesh.userData.dynamic = true;
    g.add(flagMesh);

    const posAttr = flagGeo.attributes.position as THREE.BufferAttribute;
    this.flags.push({
      mesh: flagMesh,
      basePositions: new Float32Array(posAttr.array as Float32Array),
      phase,
    });

    this.root.add(g);
  }

  private buildYardLightMast(x: number, z: number, aimRotY: number): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = aimRotY;

    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.35 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.25, 14.2, 10), poleMat);
    pole.position.y = 7.1;
    g.add(pole);

    const head = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 0.45), poleMat);
    head.position.set(0, 14.1, 0.25);
    g.add(head);

    const lamp = new THREE.Mesh(
      new THREE.PlaneGeometry(1.45, 0.38),
      new THREE.MeshBasicMaterial({ map: this.fx.headlightLens, color: 0xfffbeb }),
    );
    lamp.position.set(0, 14.05, 0.49);
    g.add(lamp);

    const lampHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.fx.warmHalo,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    lampHalo.position.set(0, 14.05, 0.68);
    lampHalo.scale.set(5.4, 5.4, 1);
    g.add(lampHalo);

    const poolMat = new THREE.MeshBasicMaterial({
      map: this.fx.warmGroundPool,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.lightPools.push(poolMat);
    const groundPool = new THREE.Mesh(new THREE.PlaneGeometry(19.0, 19.0), poolMat);
    groundPool.rotation.x = -Math.PI / 2;
    groundPool.position.set(0, 0.015, 7.2);
    g.add(groundPool);

    this.root.add(g);
  }

  private buildAtmosphericParticles(): void {
    const count = 130;
    const positions = new Float32Array(count * 3);
    this.dustBaseY = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 44;
      const y = 0.8 + Math.random() * 10.5;
      positions[i * 3 + 1] = y;
      this.dustBaseY[i] = y;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 32;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xfef3c7,
      size: 0.075,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.dustPoints.userData.dynamic = true;
    this.root.add(this.dustPoints);
  }

  public setLightTheme(light: boolean): void {
    this.skyMat.map = light ? this.lightSkyTex : this.darkSkyTex;
    this.skyMat.needsUpdate = true;
    this.apronMat.color.setHex(light ? 0xdbe2ea : 0x6f7f94);
    for (const pm of this.lightPools) {
      pm.opacity = light ? 0.03 : 0.26;
    }
    for (const wl of this.wallLights) {
      wl.intensity = light ? 1.2 : 5.5;
    }
  }

  public update(rawDt: number): void {
    const dt = Math.min(rawDt, 0.05);
    this.elapsed += dt;
    const t = this.elapsed;

    for (const c of this.cranes) {
      c.trolley.position.x = Math.sin(t * 0.24 + c.phase) * c.range;
      c.spreader.position.y = -4.0 - Math.sin(t * 0.44 + c.phase) * 1.45;
      c.beaconMat.emissiveIntensity = 0.35 + 1.5 * Math.abs(Math.sin(t * 2.6 + c.phase));
    }

    if (this.yardTruck) {
      const yt = this.yardTruck;
      yt.group.position.x += yt.speed * yt.dir * dt;
      if (yt.group.position.x > yt.xMax) {
        yt.group.position.x = yt.xMin;
      }
      const strobe = Math.abs(Math.sin(t * 6.5));
      yt.beaconMat.emissiveIntensity = 0.4 + 2.2 * strobe;
      yt.beaconSweep.rotation.y += dt * 7.5;
      const haloScale = 0.88 + 0.52 * strobe;
      yt.beaconHalo.scale.set(haloScale, haloScale, 1);
      const wheelRot = -(yt.speed * dt) / 0.5;
      for (const w of yt.wheels) {
        w.rotation.z += wheelRot;
      }
    }

    for (const dl of this.dockLights) {
      const pulse = dl.isGreen
        ? 0.75 + 0.25 * Math.sin(t * 1.8 + dl.phase)
        : 0.25 + 0.75 * Math.abs(Math.sin(t * 4.2 + dl.phase));
      dl.mat.emissiveIntensity = 0.4 + 1.8 * pulse;
      const s = 0.7 + 0.65 * pulse;
      dl.halo.scale.set(s, s, 1);
    }

    for (const fl of this.flags) {
      const posAttr = fl.mesh.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const base = fl.basePositions;
      for (let i = 0; i < arr.length; i += 3) {
        const x = base[i];
        arr[i + 2] = Math.sin(x * 3.6 - t * 5.2 + fl.phase) * (x * 0.11);
      }
      posAttr.needsUpdate = true;
    }

    if (this.dustPoints) {
      const posAttr = this.dustPoints.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < this.dustBaseY.length; i++) {
        arr[i * 3 + 1] = this.dustBaseY[i] + Math.sin(t * 0.55 + i * 0.7) * 0.22;
      }
      posAttr.needsUpdate = true;
    }
  }

  private createTurkishFlagTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 170;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, 0, 256, 170);

    // White crescent
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(102, 85, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(114, 85, 30, 0, Math.PI * 2);
    ctx.fill();

    // 5-pointed star
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    const cx = 152, cy = 85, rOut = 15, rIn = 6;
    for (let i = 0; i < 10; i++) {
      const ang = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 === 0 ? rOut : rIn;
      const px = cx + Math.cos(ang) * r;
      const py = cy + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    return new THREE.CanvasTexture(c);
  }

  private createFacilityFlagTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 170;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 256, 170);
    ctx.fillStyle = '#0369a1';
    ctx.fillRect(0, 0, 256, 22);
    ctx.fillRect(0, 148, 256, 22);
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 48px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PP', 128, 78);
    ctx.fillStyle = '#0284c7';
    ctx.font = '800 18px Inter, sans-serif';
    ctx.fillText('PORT PILATES', 128, 120);
    return new THREE.CanvasTexture(c);
  }

  private heightCanvasToNormalTexture(
    heightCanvas: HTMLCanvasElement,
    strength = 2.0,
    repeatX = 1,
    repeatY = 1,
  ): THREE.CanvasTexture {
    const w = heightCanvas.width;
    const h = heightCanvas.height;
    const hCtx = heightCanvas.getContext('2d')!;
    const src = hCtx.getImageData(0, 0, w, h).data;

    const outCanvas = document.createElement('canvas');
    outCanvas.width = w;
    outCanvas.height = h;
    const oCtx = outCanvas.getContext('2d')!;
    const outImg = oCtx.createImageData(w, h);
    const dst = outImg.data;

    for (let y = 0; y < h; y++) {
      const ym = ((y - 1 + h) % h) * w;
      const y0 = y * w;
      const yp = ((y + 1) % h) * w;
      for (let x = 0; x < w; x++) {
        const xm = (x - 1 + w) % w;
        const xp = (x + 1) % w;

        const tl = src[(ym + xm) * 4];
        const t = src[(ym + x) * 4];
        const tr = src[(ym + xp) * 4];
        const l = src[(y0 + xm) * 4];
        const r = src[(y0 + xp) * 4];
        const bl = src[(yp + xm) * 4];
        const b = src[(yp + x) * 4];
        const br = src[(yp + xp) * 4];

        const dX = ((tr + 2 * r + br) - (tl + 2 * l + bl)) * (strength / 255);
        const dY = ((bl + 2 * b + br) - (tl + 2 * t + tr)) * (strength / 255);
        const dZ = 1.0;
        const invLen = 1.0 / Math.sqrt(dX * dX + dY * dY + dZ * dZ);

        const idx = (y0 + x) * 4;
        dst[idx] = ((-dX * invLen) * 0.5 + 0.5) * 255;
        dst[idx + 1] = ((-dY * invLen) * 0.5 + 0.5) * 255;
        dst[idx + 2] = ((dZ * invLen) * 0.5 + 0.5) * 255;
        dst[idx + 3] = 255;
      }
    }
    oCtx.putImageData(outImg, 0, 0);

    const tex = new THREE.CanvasTexture(outCanvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = this.maxAniso;
    return tex;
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
      // Deep Blue Hour Industrial Twilight
      grad.addColorStop(0.0, '#040914');
      grad.addColorStop(0.3, '#0b172c');
      grad.addColorStop(0.5, '#152946');
      grad.addColorStop(0.6, '#1f3b61');
      grad.addColorStop(0.68, '#0d131f');
      grad.addColorStop(1.0, '#070b14');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 512);

    for (let i = 0; i < 32; i++) {
      const cx = Math.random() * 1024;
      const cy = 175 + Math.random() * 115;
      const rx = 55 + Math.random() * 115;
      const ry = 10 + Math.random() * 22;
      const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
      if (light) {
        cg.addColorStop(0, 'rgba(255,255,255,0.45)');
        cg.addColorStop(1, 'rgba(255,255,255,0)');
      } else {
        cg.addColorStop(0, 'rgba(100,150,210,0.08)');
        cg.addColorStop(1, 'rgba(13,19,31,0)');
      }
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    return new THREE.CanvasTexture(canvas);
  }

  private createConcretePBRTextures(): {
    diffuse: THREE.CanvasTexture;
    normal: THREE.CanvasTexture;
    roughness: THREE.CanvasTexture;
  } {
    const size = 512;
    const diffCanvas = document.createElement('canvas');
    diffCanvas.width = size;
    diffCanvas.height = size;
    const ctx = diffCanvas.getContext('2d')!;
    ctx.fillStyle = '#475363';
    ctx.fillRect(0, 0, size, size);

    const heightCanvas = document.createElement('canvas');
    heightCanvas.width = size;
    heightCanvas.height = size;
    const hctx = heightCanvas.getContext('2d')!;
    hctx.fillStyle = '#808080';
    hctx.fillRect(0, 0, size, size);

    const roughCanvas = document.createElement('canvas');
    roughCanvas.width = size;
    roughCanvas.height = size;
    const rctx = roughCanvas.getContext('2d')!;
    rctx.fillStyle = '#b8b8b8'; // ~0.72 base roughness
    rctx.fillRect(0, 0, size, size);

    // Variable wet/damp patches (roughness 0.2 - 0.7 for realistic blue-hour rain sheen)
    for (let i = 0; i < 18; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const rad = 28 + Math.random() * 68;
      const g = ctx.createRadialGradient(x, y, 2, x, y, rad);
      g.addColorStop(0, 'rgba(15, 23, 42, 0.22)');
      g.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);

      const rg = rctx.createRadialGradient(x, y, 2, x, y, rad);
      rg.addColorStop(0, 'rgba(42, 42, 42, 0.85)'); // Glossy wet spot ~0.18 roughness
      rg.addColorStop(1, 'rgba(184, 184, 184, 0)');
      rctx.fillStyle = rg;
      rctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }

    // Fine concrete aggregate grain & micro-texture
    for (let i = 0; i < 3800; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const s = 1.5 + Math.random() * 3;
      const bright = Math.random() > 0.5;
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.038)' : 'rgba(0,0,0,0.065)';
      ctx.fillRect(x, y, s, s);
      hctx.fillStyle = bright ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.16)';
      hctx.fillRect(x, y, s, s);
    }

    // Expansion slab joints
    ctx.strokeStyle = 'rgba(10, 16, 28, 0.62)';
    ctx.lineWidth = 3;
    hctx.strokeStyle = '#141414';
    hctx.lineWidth = 4;
    for (let p = 0; p <= size; p += 128) {
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
      hctx.beginPath(); hctx.moveTo(p, 0); hctx.lineTo(p, size); hctx.stroke();
      hctx.beginPath(); hctx.moveTo(0, p); hctx.lineTo(size, p); hctx.stroke();
    }

    const diffuse = new THREE.CanvasTexture(diffCanvas);
    diffuse.wrapS = THREE.RepeatWrapping;
    diffuse.wrapT = THREE.RepeatWrapping;
    diffuse.repeat.set(18, 18);
    diffuse.anisotropy = this.maxAniso;

    const normal = this.heightCanvasToNormalTexture(heightCanvas, 1.9, 18, 18);

    const roughness = new THREE.CanvasTexture(roughCanvas);
    roughness.wrapS = THREE.RepeatWrapping;
    roughness.wrapT = THREE.RepeatWrapping;
    roughness.repeat.set(18, 18);
    roughness.anisotropy = this.maxAniso;

    return { diffuse, normal, roughness };
  }

  private createAsphaltRoadPBRTextures(): {
    diffuse: THREE.CanvasTexture;
    normal: THREE.CanvasTexture;
  } {
    const w = 512;
    const h = 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#181e29';
    ctx.fillRect(0, 0, w, h);

    const hCanvas = document.createElement('canvas');
    hCanvas.width = w;
    hCanvas.height = h;
    const hctx = hCanvas.getContext('2d')!;
    hctx.fillStyle = '#808080';
    hctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 2400; i++) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      const bright = Math.random() > 0.5;
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.075)';
      ctx.fillRect(x, y, 2, 2);
      hctx.fillStyle = bright ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.18)';
      hctx.fillRect(x, y, 2, 2);
    }

    // Tire tracks
    ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
    ctx.fillRect(0, 52, w, 26);
    ctx.fillRect(0, 178, w, 26);

    // Solid white edge lines
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.fillRect(0, 12, w, 6);
    ctx.fillRect(0, 238, w, 6);

    // Dashed yellow center lane divider
    ctx.fillStyle = 'rgba(234, 179, 8, 0.85)';
    for (let x = 16; x < w; x += 96) {
      ctx.fillRect(x, 124, 48, 7);
    }

    const diffuse = new THREE.CanvasTexture(canvas);
    diffuse.wrapS = THREE.RepeatWrapping;
    diffuse.wrapT = THREE.ClampToEdgeWrapping;
    diffuse.repeat.set(8, 1);
    diffuse.anisotropy = this.maxAniso;

    const normal = this.heightCanvasToNormalTexture(hCanvas, 1.5, 8, 1);
    normal.wrapT = THREE.ClampToEdgeWrapping;
    return { diffuse, normal };
  }

  private createLoadingBayApronTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 2048;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 2048, 1024);

    // Slightly weathered industrial yellow perimeter frame
    ctx.strokeStyle = 'rgba(234, 179, 8, 0.82)';
    ctx.lineWidth = 18;
    ctx.strokeRect(44, 44, 1960, 936);

    // Dashed white truck wheel alignment guides
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.6)';
    ctx.lineWidth = 10;
    ctx.setLineDash([42, 26]);
    ctx.beginPath();
    ctx.moveTo(140, 340); ctx.lineTo(1900, 340);
    ctx.moveTo(140, 684); ctx.lineTo(1900, 684);
    ctx.stroke();
    ctx.setLineDash([]);

    // Crisp weathered pavement stencil text
    ctx.fillStyle = 'rgba(234, 179, 8, 0.84)';
    ctx.font = '800 50px Inter, sans-serif';
    ctx.fillText('PERON 01 • YÜKLEME ALANI', 84, 120);

    ctx.fillStyle = 'rgba(226, 232, 240, 0.62)';
    ctx.font = '700 36px Inter, sans-serif';
    ctx.fillText('HIZ SINIRI MAX 15 KM/H • FORKLİFT GÜVENLİK BÖLGESİ', 84, 940);

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = this.maxAniso;
    return tex;
  }

  private createWarehouseCladdingPBR(): {
    diffuse: THREE.CanvasTexture;
    normal: THREE.CanvasTexture;
  } {
    const size = 256;
    const diff = document.createElement('canvas');
    diff.width = size;
    diff.height = size;
    const ctx = diff.getContext('2d')!;

    const hCanvas = document.createElement('canvas');
    hCanvas.width = size;
    hCanvas.height = size;
    const hctx = hCanvas.getContext('2d')!;

    // Vertical ribbed dark industrial steel panels
    for (let x = 0; x < size; x += 16) {
      const g = ctx.createLinearGradient(x, 0, x + 16, 0);
      g.addColorStop(0, '#273447');
      g.addColorStop(0.45, '#3b4a60');
      g.addColorStop(1, '#1a2433');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 16, size);

      const hg = hctx.createLinearGradient(x, 0, x + 16, 0);
      hg.addColorStop(0, '#282828');
      hg.addColorStop(0.5, '#eaeaea');
      hg.addColorStop(1, '#202020');
      hctx.fillStyle = hg;
      hctx.fillRect(x, 0, 16, size);
    }

    const diffuse = new THREE.CanvasTexture(diff);
    diffuse.wrapS = THREE.RepeatWrapping;
    diffuse.wrapT = THREE.RepeatWrapping;
    diffuse.repeat.set(10, 3);
    diffuse.anisotropy = this.maxAniso;

    const normal = this.heightCanvasToNormalTexture(hCanvas, 2.3, 10, 3);
    return { diffuse, normal };
  }

  private createWarehouseSignTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 160;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#0d1524';
    ctx.fillRect(0, 0, 1024, 160);
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, 1008, 144);
    ctx.shadowColor = 'rgba(254, 243, 199, 0.75)';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 58px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PORT PILATES • LOJİSTİK TERMİNALİ', 512, 82);
    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = this.maxAniso;
    return tex;
  }

  private createCorrugatedYardPBR(): {
    diffuse: THREE.CanvasTexture;
    normal: THREE.CanvasTexture;
  } {
    const size = 256;
    const diff = document.createElement('canvas');
    diff.width = size;
    diff.height = size;
    const ctx = diff.getContext('2d')!;

    const hCanvas = document.createElement('canvas');
    hCanvas.width = size;
    hCanvas.height = size;
    const hctx = hCanvas.getContext('2d')!;

    for (let x = 0; x < size; x += 16) {
      const g = ctx.createLinearGradient(x, 0, x + 16, 0);
      g.addColorStop(0, '#b0becd');
      g.addColorStop(0.5, '#ffffff');
      g.addColorStop(1, '#8493a5');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 16, size);

      const hg = hctx.createLinearGradient(x, 0, x + 16, 0);
      hg.addColorStop(0, '#282828');
      hg.addColorStop(0.5, '#f0f0f0');
      hg.addColorStop(1, '#282828');
      hctx.fillStyle = hg;
      hctx.fillRect(x, 0, 16, size);
    }

    const diffuse = new THREE.CanvasTexture(diff);
    diffuse.wrapS = THREE.RepeatWrapping;
    diffuse.wrapT = THREE.RepeatWrapping;
    diffuse.repeat.set(4, 1);
    diffuse.anisotropy = this.maxAniso;

    const normal = this.heightCanvasToNormalTexture(hCanvas, 2.5, 4, 1);
    return { diffuse, normal };
  }

  private createWoodPlankTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#c49d68';
    ctx.fillRect(0, 0, 256, 256);

    for (let y = 0; y < 256; y += 32) {
      ctx.fillStyle = y % 64 === 0 ? 'rgba(92, 62, 28, 0.16)' : 'rgba(255, 240, 210, 0.08)';
      ctx.fillRect(0, y, 256, 30);
      ctx.fillStyle = 'rgba(40, 24, 10, 0.45)';
      ctx.fillRect(0, y + 30, 256, 2);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = this.maxAniso;
    return tex;
  }
}
