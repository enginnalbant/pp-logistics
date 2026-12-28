import * as THREE from 'three';

interface AnimatedCrane {
  trolley: THREE.Group;
  spreader: THREE.Group;
  beaconMat: THREE.MeshStandardMaterial;
  phase: number;
  range: number;
}

interface FloatingMote {
  mesh: THREE.Mesh;
  baseX: number;
  baseZ: number;
  speedY: number;
  swayPhase: number;
  swayAmp: number;
  maxY: number;
}

export class PortEnvironment3D {
  public readonly root = new THREE.Group();

  private skyMesh!: THREE.Mesh;
  private skyMat!: THREE.MeshBasicMaterial;
  private darkSkyTex!: THREE.CanvasTexture;
  private lightSkyTex!: THREE.CanvasTexture;

  private apronMat!: THREE.MeshStandardMaterial;
  private radarRing!: THREE.Mesh;
  private radarSweep!: THREE.Mesh;
  private lightCones: THREE.MeshBasicMaterial[] = [];
  private cranes: AnimatedCrane[] = [];
  private motes: FloatingMote[] = [];
  private elapsed = 0;

  constructor(private scene: THREE.Scene) {
    this.build();
    this.scene.add(this.root);
  }

  private build(): void {
    // 1. Procedural Sky Dome (Dark Twilight Port & Daylight Port)
    this.darkSkyTex = this.createSkyTexture(false);
    this.lightSkyTex = this.createSkyTexture(true);
    this.skyMat = new THREE.MeshBasicMaterial({
      map: this.darkSkyTex,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(115, 32, 20), this.skyMat);
    this.root.add(this.skyMesh);

    // 2. Brushed Concrete Terminal Apron Floor
    const concreteTex = this.createConcreteApronTexture();
    this.apronMat = new THREE.MeshStandardMaterial({
      map: concreteTex,
      color: 0x334155,
      roughness: 0.72,
      metalness: 0.18,
    });
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), this.apronMat);
    apron.rotation.x = -Math.PI / 2;
    apron.position.y = -0.045;
    apron.receiveShadow = true;
    this.root.add(apron);

    // 3. Loading Bay Safety Perimeter & Animated Holographic Floor Radar
    this.buildBayMarkingsAndRadar();

    // 4. Distant Logistics Warehouse / Hangar (PORT PILATES Hub)
    this.buildLogisticsHangar();

    // 5. Maritime Container Yard Stacks (Background Depth)
    this.buildContainerYard();

    // 6. Two Animated Port Gantry Cranes (Moving Trolley + Spreader + Pulsing Beacons)
    this.cranes.push(this.buildGantryCrane(-14, -26, 0.0));
    this.cranes.push(this.buildGantryCrane(16, -28, 2.4));

    // 7. Four Industrial Floodlight Towers with Volumetric Cones
    this.buildFloodlightTower(-18, -14, Math.PI * 0.25);
    this.buildFloodlightTower(18, -14, -Math.PI * 0.25);
    this.buildFloodlightTower(-18, 16, Math.PI * 0.75);
    this.buildFloodlightTower(18, 16, -Math.PI * 0.75);

    // 8. Animated Floating Atmospheric Motes
    this.buildFloatingMotes();
  }

  private buildBayMarkingsAndRadar(): void {
    // Painted safety apron pad under loading zone
    const hazardTex = this.createHazardBorderTexture();
    const bayPad = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 11),
      new THREE.MeshBasicMaterial({
        map: hazardTex,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      }),
    );
    bayPad.rotation.x = -Math.PI / 2;
    bayPad.position.set(1.2, -0.025, 0);
    this.root.add(bayPad);

    // Outer holographic terminal ring
    this.radarRing = new THREE.Mesh(
      new THREE.RingGeometry(13.8, 14.05, 64),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.radarRing.rotation.x = -Math.PI / 2;
    this.radarRing.position.set(0.5, -0.022, 0);
    this.root.add(this.radarRing);

    // Rotating radar sweep arc
    this.radarSweep = new THREE.Mesh(
      new THREE.RingGeometry(10.5, 13.8, 48, 1, 0, Math.PI * 0.28),
      new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.11,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.radarSweep.rotation.x = -Math.PI / 2;
    this.radarSweep.position.set(0.5, -0.02, 0);
    this.root.add(this.radarSweep);
  }

  private buildLogisticsHangar(): void {
    const g = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x162238, roughness: 0.65, metalness: 0.35 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55, metalness: 0.45 });
    const glowCyan = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const glowWarm = new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.78 });

    // Main hangar body
    const body = new THREE.Mesh(new THREE.BoxGeometry(12, 9.5, 34), wallMat);
    body.position.set(-28, 4.75, -2);
    g.add(body);

    // Roof overhang
    const roof = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.5, 35.2), roofMat);
    roof.position.set(-28, 9.75, -2);
    g.add(roof);

    // Glowing roofline LED accent strip
    const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 34.4), glowCyan);
    ledStrip.position.set(-21.9, 9.3, -2);
    g.add(ledStrip);

    // Illuminated warehouse dock bays & clerestory windows
    for (let i = 0; i < 5; i++) {
      const bz = -14 + i * 6;
      const win = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.1), glowWarm);
      win.rotation.y = Math.PI / 2;
      win.position.set(-21.95, 7.6, bz);
      g.add(win);

      const dock = new THREE.Mesh(
        new THREE.BoxGeometry(0.15, 3.8, 3.6),
        new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.8 }),
      );
      dock.position.set(-21.96, 1.9, bz);
      g.add(dock);
    }

    this.root.add(g);
  }

  private buildContainerYard(): void {
    const palette = [0x1d4ed8, 0xc2410c, 0x0f766e, 0x334155, 0x991b1b, 0x0369a1];
    const stacks = [
      { x: -12, z: -19, h: 2 },
      { x: -5, z: -19, h: 3 },
      { x: 2, z: -19, h: 2 },
      { x: 9, z: -19, h: 1 },
      { x: -12, z: -22.2, h: 3 },
      { x: -5, z: -22.2, h: 2 },
      { x: 2, z: -22.2, h: 3 },
      { x: 22, z: -16, h: 2 },
      { x: 22, z: -19.2, h: 3 },
      { x: 22, z: 14, h: 2 },
      { x: 15, z: 18, h: 2 },
    ];

    const cGeo = new THREE.BoxGeometry(6.0, 2.55, 2.42);
    let idx = 0;
    for (const st of stacks) {
      for (let level = 0; level < st.h; level++) {
        const mat = new THREE.MeshStandardMaterial({
          color: palette[idx % palette.length],
          roughness: 0.58,
          metalness: 0.32,
        });
        const m = new THREE.Mesh(cGeo, mat);
        m.position.set(st.x, 1.275 + level * 2.58, st.z);
        this.root.add(m);
        idx++;
      }
    }
  }

  private buildGantryCrane(x: number, z: number, phase: number): AnimatedCrane {
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    const steelRed = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.42, metalness: 0.55 });
    const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.6 });
    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.3 });

    // 4 Tall legs
    const legGeo = new THREE.BoxGeometry(0.65, 18.5, 0.65);
    [
      [-5.5, -3.0],
      [-5.5, 3.0],
      [5.5, -3.0],
      [5.5, 3.0],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(legGeo, steelRed);
      leg.position.set(lx, 9.25, lz);
      g.add(leg);
    });

    // Horizontal boom girder
    const boom = new THREE.Mesh(new THREE.BoxGeometry(22, 1.1, 1.8), steelRed);
    boom.position.set(0, 18.2, 0);
    g.add(boom);

    // Cross braces
    [-5.5, 5.5].forEach((lx) => {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 6.4), darkSteel);
      brace.position.set(lx, 11.5, 0);
      g.add(brace);
    });

    // Moving trolley + spreader
    const trolley = new THREE.Group();
    trolley.position.set(0, 17.3, 0);
    const trolleyBox = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.75, 2.2), darkSteel);
    trolley.add(trolleyBox);

    const spreader = new THREE.Group();
    spreader.position.set(0, -4.5, 0);
    const cableGeo = new THREE.CylinderGeometry(0.03, 0.03, 4.5, 6);
    const cableMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8 });
    [-0.7, 0.7].forEach((cx) => {
      const c = new THREE.Mesh(cableGeo, cableMat);
      c.position.set(cx, 2.25, 0);
      spreader.add(c);
    });
    const spreaderBeam = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.32, 1.4), yellowMat);
    spreader.add(spreaderBeam);
    trolley.add(spreader);
    g.add(trolley);

    // Pulsing aviation warning beacon
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.5,
    });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 12), beaconMat);
    beacon.position.set(0, 19.1, 0);
    g.add(beacon);

    this.root.add(g);
    return { trolley, spreader, beaconMat, phase, range: 6.5 };
  }

  private buildFloodlightTower(x: number, z: number, aimRotY: number): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = aimRotY;

    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.38 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 13.5, 10), poleMat);
    pole.position.y = 6.75;
    g.add(pole);

    const head = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.55, 0.45), poleMat);
    head.position.set(0, 13.4, 0.25);
    g.add(head);

    const lamp = new THREE.Mesh(
      new THREE.PlaneGeometry(1.3, 0.4),
      new THREE.MeshBasicMaterial({ color: 0xe0f2fe }),
    );
    lamp.position.set(0, 13.35, 0.49);
    g.add(lamp);

    // Soft volumetric light cone
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.045,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.lightCones.push(coneMat);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(4.8, 15.5, 18, 1, true), coneMat);
    cone.position.set(0, 6.2, 3.8);
    cone.rotation.x = -0.34;
    g.add(cone);

    this.root.add(g);
  }

  private buildFloatingMotes(): void {
    const geo = new THREE.OctahedronGeometry(0.045, 0);
    for (let i = 0; i < 95; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0x38bdf8 : i % 3 === 1 ? 0x34d399 : 0xfde68a,
        transparent: true,
        opacity: 0.22 + Math.random() * 0.32,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      const bx = (Math.random() - 0.5) * 44;
      const bz = (Math.random() - 0.5) * 36;
      const maxY = 5.5 + Math.random() * 8.5;
      mesh.position.set(bx, 0.4 + Math.random() * maxY, bz);
      this.root.add(mesh);
      this.motes.push({
        mesh,
        baseX: bx,
        baseZ: bz,
        speedY: 0.14 + Math.random() * 0.24,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: 0.35 + Math.random() * 0.65,
        maxY,
      });
    }
  }

  public setLightTheme(light: boolean): void {
    this.skyMat.map = light ? this.lightSkyTex : this.darkSkyTex;
    this.skyMat.needsUpdate = true;
    this.apronMat.color.setHex(light ? 0xcbd5e1 : 0x334155);
    for (const cm of this.lightCones) {
      cm.opacity = light ? 0.012 : 0.048;
    }
  }

  public update(rawDt: number): void {
    this.elapsed += rawDt;
    const t = this.elapsed;

    // Rotate holographic radar sweep on terminal floor
    this.radarSweep.rotation.z = -t * 0.55;
    (this.radarRing.material as THREE.MeshBasicMaterial).opacity = 0.18 + 0.08 * Math.sin(t * 2.0);

    // Animate gantry cranes (trolley glide + spreader hoist + pulsing aviation beacon)
    for (const c of this.cranes) {
      c.trolley.position.x = Math.sin(t * 0.28 + c.phase) * c.range;
      c.spreader.position.y = -4.2 - Math.sin(t * 0.52 + c.phase) * 1.4;
      c.beaconMat.emissiveIntensity = 0.4 + 1.4 * Math.abs(Math.sin(t * 2.6 + c.phase));
    }

    // Drift atmospheric motes gently upward
    for (const m of this.motes) {
      m.mesh.position.y += m.speedY * rawDt;
      if (m.mesh.position.y > m.maxY) {
        m.mesh.position.y = 0.3;
      }
      m.mesh.position.x = m.baseX + Math.sin(t * 0.6 + m.swayPhase) * m.swayAmp;
      m.mesh.position.z = m.baseZ + Math.cos(t * 0.5 + m.swayPhase) * m.swayAmp;
    }
  }

  private createSkyTexture(light: boolean): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    if (light) {
      grad.addColorStop(0.0, '#1d4ed8');
      grad.addColorStop(0.35, '#60a5fa');
      grad.addColorStop(0.55, '#bae6fd');
      grad.addColorStop(0.75, '#e2e8f0');
      grad.addColorStop(1.0, '#cbd5e1');
    } else {
      grad.addColorStop(0.0, '#020617');
      grad.addColorStop(0.32, '#071329');
      grad.addColorStop(0.52, '#0c2344');
      grad.addColorStop(0.62, '#133a5e');
      grad.addColorStop(0.74, '#081224');
      grad.addColorStop(1.0, '#040812');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    if (!light) {
      // Subtle twinkling stars in upper sky hemisphere
      for (let i = 0; i < 180; i++) {
        const sx = Math.random() * 512;
        const sy = Math.random() * 210;
        const r = Math.random() * 1.4;
        ctx.fillStyle = `rgba(224, 242, 254, ${0.25 + Math.random() * 0.65})`;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return new THREE.CanvasTexture(canvas);
  }

  private createConcreteApronTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, 512, 512);

    // Concrete grain noise
    for (let i = 0; i < 1800; i++) {
      const v = Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
      ctx.fillStyle = v;
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
    }

    // Concrete slab expansion joints
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.lineWidth = 3;
    for (let p = 0; p <= 512; p += 128) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(512, p);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(22, 22);
    return tex;
  }

  private createHazardBorderTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 1024, 512);

    // Subtle dark apron bay tint
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.fillRect(16, 16, 992, 480);

    // Safety yellow dashed perimeter
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.78)';
    ctx.lineWidth = 10;
    ctx.setLineDash([28, 16]);
    ctx.strokeRect(20, 20, 984, 472);

    // Subtle cyan inner tech frame
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 36, 952, 440);

    return new THREE.CanvasTexture(canvas);
  }
}
