import * as THREE from 'three';
import type { Role } from '@shared/constants';

export interface CharacterRig {
  group: THREE.Group;
  role: Role;
  name: string;
  body: THREE.Mesh;
  head: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  pencil?: THREE.Group;
  nameLabel: THREE.Sprite;
  animTime: number;
  baseY: number;
}

function mat(color: number, rough = 0.7, metal = 0.05): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
}

function box(w: number, h: number, d: number, color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function cylinder(rTop: number, rBot: number, h: number, color: number, radial = 10): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, radial), mat(color, 0.6, 0.08));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makeNameLabel(text: string, role: Role): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const bg = role === 'timofey' ? 'rgba(40,90,160,0.72)' : 'rgba(170,70,35,0.72)';
  ctx.fillStyle = bg;
  roundRect(ctx, 10, 10, canvas.width - 20, canvas.height - 20, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.font = 'bold 34px sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 16), canvas.width / 2, canvas.height / 2 + 1);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(1.7, 0.64, 1);
  sprite.position.set(0, 2.35, 0);
  return sprite;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function buildHumanoid(role: Role, name: string): CharacterRig {
  const group = new THREE.Group();
  group.name = `char-${role}`;

  const mainColor = role === 'timofey' ? 0x3f8fe8 : 0xf07045;
  const pantsColor = role === 'timofey' ? 0x2f4f7a : 0x7a4a3a;
  const skin = 0xf2cfad;
  const shoe = 0x333333;

  // Torso
  const body = box(0.55, 0.7, 0.28, mainColor);
  body.position.set(0, 1.05, 0);
  group.add(body);

  // Belt / detail
  const belt = box(0.56, 0.08, 0.3, 0x3a2e2a);
  belt.position.set(0, 0.74, 0);
  group.add(belt);

  // Head
  const head = box(0.38, 0.38, 0.36, skin);
  head.position.set(0, 1.63, 0);
  group.add(head);

  // Hair / cap
  const hairColor = role === 'timofey' ? 0x5a3a1e : 0x1f1f1f;
  const hair = box(0.4, 0.16, 0.38, hairColor);
  hair.position.set(0, 1.84, 0);
  group.add(hair);

  // Eyes
  const eyeGeo = new THREE.BoxGeometry(0.06, 0.05, 0.02);
  const eyeMat = mat(0x222222);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.09, 1.64, 0.19);
  const eyeR = eyeL.clone();
  eyeR.position.set(0.09, 1.64, 0.19);
  group.add(eyeL, eyeR);

  // Smile / mouth
  const mouth = box(0.14, 0.03, 0.02, 0x8a4a3a);
  mouth.position.set(0, 1.54, 0.19);
  group.add(mouth);

  // Backpack / hoodie detail for Kabiljon, badge for Timofey
  if (role === 'kabiljon') {
    const backpack = box(0.34, 0.42, 0.14, 0xc94a2a);
    backpack.position.set(0, 1.02, -0.2);
    group.add(backpack);
  } else {
    const badge = box(0.12, 0.12, 0.02, 0xfff3a0);
    badge.position.set(0.12, 1.12, 0.15);
    group.add(badge);
  }

  // Arms (pivot groups at shoulder)
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.36, 1.35, 0);
  const leftArmMesh = box(0.16, 0.55, 0.16, mainColor);
  leftArmMesh.position.set(0, -0.25, 0);
  leftArm.add(leftArmMesh);
  const leftHand = box(0.14, 0.12, 0.14, skin);
  leftHand.position.set(0, -0.56, 0);
  leftArm.add(leftHand);
  group.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.36, 1.35, 0);
  const rightArmMesh = box(0.16, 0.55, 0.16, mainColor);
  rightArmMesh.position.set(0, -0.25, 0);
  rightArm.add(rightArmMesh);
  const rightHand = box(0.14, 0.12, 0.14, skin);
  rightHand.position.set(0, -0.56, 0);
  rightArm.add(rightHand);
  group.add(rightArm);

  // Legs (pivot at hip)
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.14, 0.7, 0);
  const leftLegMesh = box(0.18, 0.55, 0.18, pantsColor);
  leftLegMesh.position.set(0, -0.28, 0);
  leftLeg.add(leftLegMesh);
  const leftShoe = box(0.2, 0.12, 0.28, shoe);
  leftShoe.position.set(0, -0.6, 0.04);
  leftLeg.add(leftShoe);
  group.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.14, 0.7, 0);
  const rightLegMesh = box(0.18, 0.55, 0.18, pantsColor);
  rightLegMesh.position.set(0, -0.28, 0);
  rightLeg.add(rightLegMesh);
  const rightShoe = box(0.2, 0.12, 0.28, shoe);
  rightShoe.position.set(0, -0.6, 0.04);
  rightLeg.add(rightShoe);
  group.add(rightLeg);

  // Pencil in Timofey's right hand (very visible)
  let pencil: THREE.Group | undefined;
  if (role === 'timofey') {
    pencil = new THREE.Group();
    pencil.name = 'pencil';
    // Hold point forward/down a bit
    pencil.position.set(0, -0.62, 0.14);
    pencil.rotation.x = Math.PI / 2.4;
    pencil.rotation.z = -0.2;

    const bodyCyl = cylinder(0.055, 0.055, 0.8, 0xffd54a, 12);
    bodyCyl.position.set(0, 0, 0);
    pencil.add(bodyCyl);

    const eraser = cylinder(0.058, 0.058, 0.1, 0xff8fb1, 12);
    eraser.position.set(0, -0.45, 0);
    pencil.add(eraser);

    const ferrule = cylinder(0.058, 0.058, 0.06, 0xd8d8d8, 12);
    ferrule.position.set(0, -0.37, 0);
    pencil.add(ferrule);

    const wood = cylinder(0.055, 0.02, 0.16, 0xf3d7a6, 12);
    wood.position.set(0, 0.48, 0);
    pencil.add(wood);

    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.02, 0.08, 10),
      mat(0x333333, 0.5, 0.1),
    );
    tip.position.set(0, 0.6, 0);
    tip.castShadow = true;
    pencil.add(tip);

    rightArm.add(pencil);
  }

  const nameLabel = makeNameLabel(name, role);
  group.add(nameLabel);

  return {
    group,
    role,
    name,
    body,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    pencil,
    nameLabel,
    animTime: 0,
    baseY: 0,
  };
}

export function createCharacter(role: Role, name: string): CharacterRig {
  return buildHumanoid(role, name);
}

export function updateCharacterName(rig: CharacterRig, name: string): void {
  if (rig.name === name) return;
  rig.name = name;
  const parent = rig.group;
  parent.remove(rig.nameLabel);
  const newLabel = makeNameLabel(name, rig.role);
  newLabel.position.copy(rig.nameLabel.position);
  rig.nameLabel = newLabel;
  parent.add(newLabel);
}

export function animateCharacter(rig: CharacterRig, dt: number, speed: number, isWinner: boolean, isLoser: boolean): void {
  rig.animTime += dt;

  const moving = speed > 0.15;
  const runFactor = Math.min(1, Math.max(0, (speed - 3.2) / 2.2));
  const freq = moving ? (4.5 + runFactor * 3.5) : 1.8;
  const amp = moving ? (0.45 + runFactor * 0.25) : 0.05;
  const t = rig.animTime * freq;

  if (isWinner) {
    // Victory animation: arms up and bounce
    const bounce = Math.abs(Math.sin(rig.animTime * 5)) * 0.12;
    rig.group.position.y = rig.baseY + bounce;
    rig.leftArm.rotation.x = -2.6 + Math.sin(rig.animTime * 6) * 0.15;
    rig.rightArm.rotation.x = -2.6 + Math.cos(rig.animTime * 6) * 0.15;
    rig.leftArm.rotation.z = 0.35;
    rig.rightArm.rotation.z = -0.35;
    rig.leftLeg.rotation.x = 0;
    rig.rightLeg.rotation.x = 0;
    rig.body.rotation.y = Math.sin(rig.animTime * 2) * 0.1;
    rig.head.rotation.y = Math.sin(rig.animTime * 2) * 0.1;
    rig.nameLabel.position.y = 2.35 + bounce;
    return;
  }

  if (isLoser) {
    // Defeat slump
    rig.group.position.y = rig.baseY;
    rig.leftArm.rotation.x = 0.2;
    rig.rightArm.rotation.x = 0.2;
    rig.leftArm.rotation.z = 0.05;
    rig.rightArm.rotation.z = -0.05;
    rig.leftLeg.rotation.x = 0;
    rig.rightLeg.rotation.x = 0;
    rig.body.rotation.x = 0.25;
    rig.head.rotation.x = 0.25;
    rig.nameLabel.position.y = 2.25;
    return;
  }

  rig.body.rotation.x = 0;
  rig.head.rotation.x = 0;
  rig.body.rotation.y = 0;
  rig.head.rotation.y = 0;
  rig.group.position.y = rig.baseY + (moving ? Math.abs(Math.sin(t * 2)) * 0.03 : 0);

  rig.leftArm.rotation.x = Math.sin(t) * amp;
  rig.rightArm.rotation.x = -Math.sin(t) * amp;
  rig.leftArm.rotation.z = 0.08;
  rig.rightArm.rotation.z = -0.08;

  // Keep pencil hand a bit forward when moving (still obvious)
  if (rig.role === 'timofey') {
    rig.rightArm.rotation.x += moving ? -0.35 : -0.15;
    rig.rightArm.rotation.z = -0.25;
  }

  rig.leftLeg.rotation.x = -Math.sin(t) * amp;
  rig.rightLeg.rotation.x = Math.sin(t) * amp;
  rig.nameLabel.position.y = 2.35 + (moving ? Math.abs(Math.sin(t * 2)) * 0.02 : 0);
}

export function setCharacterPose(rig: CharacterRig, x: number, y: number, z: number, yaw: number): void {
  rig.group.position.set(x, y, z);
  rig.group.rotation.y = yaw;
}
