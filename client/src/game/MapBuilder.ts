import * as THREE from 'three';
import {
  ALL_COLLIDERS,
  EXIT_MARKER,
  EXIT_TRIGGER,
  ROOMS,
  type AABB,
} from '@shared/map';

export interface BuiltMap {
  group: THREE.Group;
  colliders: readonly AABB[];
  exitTrigger: AABB;
}

function boxFromAabb(aabb: AABB, material: THREE.Material): THREE.Mesh {
  const w = aabb.maxX - aabb.minX;
  const h = aabb.height;
  const d = aabb.maxZ - aabb.minZ;
  const geo = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set((aabb.minX + aabb.maxX) / 2, h / 2, (aabb.minZ + aabb.maxZ) / 2);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makeLabel(text: string, color = '#ffffff'): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = 'bold 28px sans-serif';
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.6, 0.65, 1);
  return sprite;
}

export function buildMap(scene: THREE.Scene): BuiltMap {
  const group = new THREE.Group();
  group.name = 'school-map';

  // Ground base
  const groundGeo = new THREE.PlaneGeometry(60, 80);
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x8f8a7f, roughness: 0.95, metalness: 0.02 });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.02, 22);
  ground.receiveShadow = true;
  group.add(ground);

  // Room floors
  for (const room of ROOMS) {
    const w = room.bounds.maxX - room.bounds.minX;
    const d = room.bounds.maxZ - room.bounds.minZ;
    const geo = new THREE.PlaneGeometry(w, d);
    const mat = new THREE.MeshStandardMaterial({ color: room.color, roughness: 0.9, metalness: 0.02 });
    const floor = new THREE.Mesh(geo, mat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set((room.bounds.minX + room.bounds.maxX) / 2, 0.01, (room.bounds.minZ + room.bounds.maxZ) / 2);
    floor.receiveShadow = true;
    group.add(floor);

    // Room label
    const label = makeLabel(room.label, '#fff6d5');
    label.position.set((room.bounds.minX + room.bounds.maxX) / 2, 2.8, (room.bounds.minZ + room.bounds.maxZ) / 2);
    group.add(label);
  }

  // Corridor stripe
  const stripeGeo = new THREE.PlaneGeometry(1.2, 38);
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xcfc6b4, roughness: 0.85 });
  const stripe = new THREE.Mesh(stripeGeo, stripeMat);
  stripe.rotation.x = -Math.PI / 2;
  stripe.position.set(0, 0.015, 20);
  stripe.receiveShadow = true;
  group.add(stripe);

  // Walls
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xe7e1d6, roughness: 0.85, metalness: 0.03 });
  const stairMat = new THREE.MeshStandardMaterial({ color: 0x9b948a, roughness: 0.8, metalness: 0.05 });
  for (const c of ALL_COLLIDERS) {
    if (c.tag && c.tag !== 'wall' && c.tag !== 'stair') continue; // walls/stairs only in this pass
    const isStair = c.tag === 'stair';
    const mesh = boxFromAabb(c, isStair ? stairMat : wallMat);
    // make walls slightly off-white by position variation
    if (!isStair) {
      mesh.material = wallMat.clone();
      (mesh.material as THREE.MeshStandardMaterial).color.offsetHSL(0, 0, (Math.random() - 0.5) * 0.03);
    }
    group.add(mesh);
  }

  // Furniture/props visuals
  for (const c of ALL_COLLIDERS) {
    const tag = c.tag;
    if (!tag || tag === 'wall' || tag === 'stair') continue;
    const mesh = createFurnitureMesh(c);
    if (mesh) group.add(mesh);
  }

  // Door frames (visual only) at known gaps
  addDoorFrames(group);

  // Windows (visual only)
  addWindows(group);

  // Ceiling lights
  addLights(group);

  // Exit marker (glowing green)
  addExitMarker(group);

  // Gym markings
  addGymMarkings(group);

  // School posters/clocks
  addDecor(group);

  scene.add(group);

  return {
    group,
    colliders: ALL_COLLIDERS,
    exitTrigger: EXIT_TRIGGER,
  };
}

function createFurnitureMesh(aabb: AABB): THREE.Object3D | null {
  const tag = aabb.tag ?? '';
  const w = aabb.maxX - aabb.minX;
  const h = aabb.height;
  const d = aabb.maxZ - aabb.minZ;
  const cx = (aabb.minX + aabb.maxX) / 2;
  const cz = (aabb.minZ + aabb.maxZ) / 2;

  const group = new THREE.Group();
  group.position.set(cx, 0, cz);

  const mk = (bw: number, bh: number, bd: number, color: number, x = 0, y = bh / 2, z = 0, rough = 0.75): THREE.Mesh => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(bw, bh, bd),
      new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.05 }),
    );
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };

  switch (tag) {
    case 'table': {
      // top
      group.add(mk(w, 0.08, d, 0xcaa36a, 0, h - 0.04, 0, 0.7));
      // legs
      const legW = 0.08;
      const legH = h - 0.08;
      const dx = w / 2 - 0.1;
      const dz = d / 2 - 0.1;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          group.add(mk(legW, legH, legW, 0x8a6a45, sx * dx, legH / 2, sz * dz));
        }
      }
      return group;
    }
    case 'desk': {
      group.add(mk(w, 0.08, d, 0xd2b07a, 0, h - 0.04, 0, 0.7));
      group.add(mk(w - 0.1, h - 0.08, 0.06, 0xb88e57, 0, (h - 0.08) / 2, -d / 2 + 0.05));
      const legW = 0.07;
      const dx = w / 2 - 0.08;
      const dz = d / 2 - 0.08;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          group.add(mk(legW, h - 0.08, legW, 0x8a6a45, sx * dx, (h - 0.08) / 2, sz * dz));
        }
      }
      return group;
    }
    case 'bench': {
      group.add(mk(w, 0.08, d, 0xb07a4a, 0, h - 0.04, 0));
      const legH = h - 0.08;
      group.add(mk(0.08, legH, d - 0.1, 0x7a5638, -w / 2 + 0.1, legH / 2, 0));
      group.add(mk(0.08, legH, d - 0.1, 0x7a5638, w / 2 - 0.1, legH / 2, 0));
      return group;
    }
    case 'chair': {
      group.add(mk(w, 0.06, d, 0x6f8fb8, 0, 0.42, 0));
      group.add(mk(w, 0.42, 0.06, 0x6f8fb8, 0, 0.63, -d / 2 + 0.03));
      const legH = 0.39;
      const dx = w / 2 - 0.05;
      const dz = d / 2 - 0.05;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          group.add(mk(0.05, legH, 0.05, 0x888888, sx * dx, legH / 2, sz * dz));
        }
      }
      return group;
    }
    case 'board': {
      group.add(mk(w, h, d, 0x2f6b4f, 0, h / 2 + 0.4, 0));
      group.add(mk(w + 0.02, h + 0.1, d + 0.08, 0x8a6a45, 0, h / 2 + 0.4, 0));
      // green surface slightly in front
      const surface = mk(0.02, h - 0.1, d - 0.1, 0x3e8a62, w / 2 + 0.01, h / 2 + 0.4, 0);
      group.add(surface);
      return group;
    }
    case 'locker': {
      const body = mk(w, h, d, 0x8ea0b3, 0, h / 2, 0, 0.5);
      group.add(body);
      // doors lines
      for (let i = 0; i < 4; i++) {
        const door = mk(0.02, h - 0.1, d / 4 - 0.04, 0x75879a, w / 2 + 0.01, h / 2, -d / 2 + d / 8 + i * (d / 4));
        group.add(door);
        const handle = mk(0.03, 0.12, 0.02, 0xcfd8e3, w / 2 + 0.03, h * 0.55, -d / 2 + d / 8 + i * (d / 4) + 0.12);
        group.add(handle);
      }
      return group;
    }
    case 'computer_desk': {
      group.add(mk(w, 0.08, d, 0xcdb68a, 0, h - 0.04, 0));
      const legH = h - 0.08;
      group.add(mk(0.08, legH, 0.08, 0x777777, -w / 2 + 0.1, legH / 2, -d / 2 + 0.1));
      group.add(mk(0.08, legH, 0.08, 0x777777, w / 2 - 0.1, legH / 2, -d / 2 + 0.1));
      group.add(mk(0.08, legH, 0.08, 0x777777, -w / 2 + 0.1, legH / 2, d / 2 - 0.1));
      group.add(mk(0.08, legH, 0.08, 0x777777, w / 2 - 0.1, legH / 2, d / 2 - 0.1));
      // monitor
      group.add(mk(0.5, 0.32, 0.05, 0x222831, 0, h + 0.28, -0.1));
      group.add(mk(0.44, 0.26, 0.02, 0x7fd3ff, 0, h + 0.28, -0.07));
      group.add(mk(0.08, 0.16, 0.08, 0x444444, 0, h + 0.08, -0.1));
      // keyboard
      group.add(mk(0.45, 0.03, 0.16, 0x333333, 0, h + 0.02, 0.15));
      return group;
    }
    case 'cabinet': {
      group.add(mk(w, h, d, 0x8a7f72, 0, h / 2, 0));
      group.add(mk(w * 0.8, h * 0.7, 0.02, 0x6e655a, 0, h * 0.55, d / 2 + 0.01));
      return group;
    }
    case 'plant': {
      // pot
      group.add(mk(w * 0.6, 0.35, d * 0.6, 0xb06445, 0, 0.175, 0));
      // leaves
      const leaves = new THREE.Mesh(
        new THREE.SphereGeometry(Math.min(w, d) * 0.45, 8, 8),
        new THREE.MeshStandardMaterial({ color: 0x4f9a5a, roughness: 0.9 }),
      );
      leaves.position.set(0, 0.75, 0);
      leaves.castShadow = true;
      leaves.receiveShadow = true;
      group.add(leaves);
      return group;
    }
    case 'gym_mat': {
      group.add(mk(w, h, d, 0x3d8fd6, 0, h / 2, 0, 0.95));
      return group;
    }
    default: {
      // generic prop
      group.add(mk(w, h, d, 0x999999, 0, h / 2, 0));
      return group;
    }
  }
}

function addDoorFrames(group: THREE.Group): void {
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x9a7a58, roughness: 0.7 });
  const frames: Array<{ x: number; z: number; w: number; d: number; h: number }> = [
    // Canteen door (on x=-3 boundary, gap z 1..2.6)
    { x: -3, z: 1.8, w: 0.35, d: 1.8, h: 2.4 },
    // Class A
    { x: -3, z: 9.8, w: 0.35, d: 1.8, h: 2.4 },
    // Class B
    { x: -3, z: 21.8, w: 0.35, d: 1.8, h: 2.4 },
    // Class C
    { x: -3, z: 33.8, w: 0.35, d: 1.8, h: 2.4 },
    // Gym
    { x: 3, z: 2.8, w: 0.35, d: 1.8, h: 2.4 },
    // Computer lab
    { x: 3, z: 21.8, w: 0.35, d: 1.8, h: 2.4 },
  ];
  for (const f of frames) {
    // left post
    const post1 = new THREE.Mesh(new THREE.BoxGeometry(f.w, f.h, 0.12), frameMat);
    post1.position.set(f.x, f.h / 2, f.z - f.d / 2);
    post1.castShadow = true;
    post1.receiveShadow = true;
    group.add(post1);
    const post2 = post1.clone();
    post2.position.set(f.x, f.h / 2, f.z + f.d / 2);
    group.add(post2);
    const top = new THREE.Mesh(new THREE.BoxGeometry(f.w, 0.12, f.d + 0.12), frameMat);
    top.position.set(f.x, f.h, f.z);
    top.castShadow = true;
    top.receiveShadow = true;
    group.add(top);
  }
}

function addWindows(group: THREE.Group): void {
  const winMat = new THREE.MeshStandardMaterial({
    color: 0xaad7ff,
    emissive: 0x6fb7ff,
    emissiveIntensity: 0.35,
    roughness: 0.2,
    metalness: 0.1,
    transparent: true,
    opacity: 0.75,
  });
  const windows: Array<{ x: number; y: number; z: number; w: number; h: number; d: number }> = [
    // Canteen west
    { x: -12.2, y: 1.7, z: 2.0, w: 0.05, h: 1.1, d: 1.8 },
    { x: -12.2, y: 1.7, z: 6.0, w: 0.05, h: 1.1, d: 1.8 },
    // Class A west
    { x: -10.2, y: 1.7, z: 10.0, w: 0.05, h: 1.1, d: 1.8 },
    // Class B west
    { x: -10.2, y: 1.7, z: 22.0, w: 0.05, h: 1.1, d: 1.8 },
    // Class C west
    { x: -10.2, y: 1.7, z: 34.0, w: 0.05, h: 1.1, d: 1.8 },
    // Gym east
    { x: 12.2, y: 2.0, z: 3.0, w: 0.05, h: 1.4, d: 2.2 },
    { x: 12.2, y: 2.0, z: 7.0, w: 0.05, h: 1.4, d: 2.2 },
    // Computer lab east
    { x: 10.2, y: 1.7, z: 22.0, w: 0.05, h: 1.1, d: 1.8 },
    // Hall north (sides of exit)
    { x: -2.8, y: 1.9, z: 46.2, w: 1.8, h: 1.2, d: 0.05 },
    { x: 2.8, y: 1.9, z: 46.2, w: 1.8, h: 1.2, d: 0.05 },
  ];
  for (const w of windows) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w.w, w.h, w.d), winMat);
    m.position.set(w.x, w.y, w.z);
    group.add(m);
  }
}

function addLights(group: THREE.Group): void {
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff2c2, emissive: 0xffe8a0, emissiveIntensity: 1.2 });
  const points: Array<[number, number, number]> = [
    [0, 3.0, 4], [0, 3.0, 12], [0, 3.0, 20], [0, 3.0, 28], [0, 3.0, 36],
    [0, 3.2, 43],
    [-7, 2.9, 3.5], [-7, 2.9, 10], [-7, 2.9, 22], [-7, 2.9, 34],
    [7.5, 3.4, 4.5], [6.5, 2.9, 22],
  ];
  for (const [x, y, z] of points) {
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.08, 12), lampMat);
    lamp.position.set(x, y, z);
    lamp.castShadow = false;
    group.add(lamp);

    const pl = new THREE.PointLight(0xfff1c9, 0.55, 14, 2);
    pl.position.set(x, y - 0.15, z);
    pl.castShadow = false;
    group.add(pl);
  }
}

function addExitMarker(group: THREE.Group): void {
  // Glowing green exit pad
  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(2.8, 0.06, 1.4),
    new THREE.MeshStandardMaterial({ color: 0x6dff8f, emissive: 0x44ff77, emissiveIntensity: 1.1, roughness: 0.4 }),
  );
  pad.position.set(EXIT_MARKER.x, 0.03, EXIT_MARKER.z);
  pad.receiveShadow = true;
  group.add(pad);

  // Exit sign
  const signBoard = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, 0.5, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x1fa34a, emissive: 0x31d86a, emissiveIntensity: 0.8 }),
  );
  signBoard.position.set(0, 2.5, 45.85);
  group.add(signBoard);

  const label = makeLabel('ВЫХОД', '#eaffef');
  label.position.set(0, 2.5, 45.75);
  label.scale.set(1.8, 0.45, 1);
  group.add(label);

  // soft green light
  const light = new THREE.PointLight(0x66ff99, 1.0, 10, 2);
  light.position.set(0, 2.2, 45.2);
  group.add(light);

  // Frame posts
  const postMat = new THREE.MeshStandardMaterial({ color: 0xb0b0b0, roughness: 0.5, metalness: 0.2 });
  for (const sx of [-1.55, 1.55]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.7, 0.12), postMat);
    post.position.set(sx, 1.35, 45.95);
    post.castShadow = true;
    post.receiveShadow = true;
    group.add(post);
  }
  const top = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, 0.12), postMat);
  top.position.set(0, 2.7, 45.95);
  group.add(top);
}

function addGymMarkings(group: THREE.Group): void {
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xf5f2e8, roughness: 0.9 });
  const lines: Array<{ x: number; z: number; w: number; d: number }> = [
    { x: 7.5, z: 5, w: 6.5, d: 0.08 },
    { x: 7.5, z: 5, w: 0.08, d: 6.5 },
    { x: 7.5, z: 1.8, w: 6.5, d: 0.08 },
    { x: 7.5, z: 8.2, w: 6.5, d: 0.08 },
    { x: 4.3, z: 5, w: 0.08, d: 6.5 },
    { x: 10.7, z: 5, w: 0.08, d: 6.5 },
  ];
  for (const l of lines) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(l.w, l.d), lineMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(l.x, 0.02, l.z);
    m.receiveShadow = true;
    group.add(m);
  }

  const circle = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 32), lineMat);
  circle.rotation.x = -Math.PI / 2;
  circle.position.set(7.5, 0.021, 5);
  group.add(circle);
}

function addDecor(group: THREE.Group): void {
  // Wall clock in hall
  const clock = new THREE.Mesh(
    new THREE.CylinderGeometry(0.35, 0.35, 0.06, 20),
    new THREE.MeshStandardMaterial({ color: 0xf7f4ee, roughness: 0.5 }),
  );
  clock.rotation.x = Math.PI / 2;
  clock.position.set(-2.2, 2.4, 40.2);
  group.add(clock);
  const hand = new THREE.Mesh(
    new THREE.BoxGeometry(0.03, 0.22, 0.02),
    new THREE.MeshStandardMaterial({ color: 0x333333 }),
  );
  hand.position.set(-2.2, 2.45, 40.16);
  group.add(hand);

  // Simple posters
  const posterMat1 = new THREE.MeshStandardMaterial({ color: 0xf2c94c, roughness: 0.9 });
  const posterMat2 = new THREE.MeshStandardMaterial({ color: 0x7ec8e3, roughness: 0.9 });
  const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.8, 0.6), posterMat1);
  p1.position.set(-2.95, 1.8, 14.5);
  group.add(p1);
  const p2 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.8, 0.6), posterMat2);
  p2.position.set(2.95, 1.8, 14.5);
  group.add(p2);

  // "School" banner in hall
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, 0.5, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x4a78c2, emissive: 0x244c8e, emissiveIntensity: 0.2 }),
  );
  banner.position.set(0, 2.8, 40.2);
  group.add(banner);
  const bannerLabel = makeLabel('ШКОЛА', '#ffffff');
  bannerLabel.position.set(0, 2.8, 40.15);
  bannerLabel.scale.set(1.8, 0.45, 1);
  group.add(bannerLabel);
}
