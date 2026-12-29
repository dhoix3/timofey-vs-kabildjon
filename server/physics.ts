import { CATCH_DIST, PLAYER_RADIUS, RUN_SPEED, WALK_SPEED } from '../shared/constants.js';
import type { AABB } from '../shared/map.js';

export interface Vec2 {
  x: number;
  z: number;
}

export interface PlayerPose {
  x: number;
  z: number;
}

export interface MoveInputState {
  dirX: number;
  dirZ: number;
  run: boolean;
  yaw: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function length2(x: number, z: number): number {
  return Math.hypot(x, z);
}

export function normalize2(x: number, z: number): Vec2 {
  const len = length2(x, z);
  if (len < 1e-6) return { x: 0, z: 0 };
  return { x: x / len, z: z / len };
}

/**
 * Convert local input direction (dirX strafe right, dirZ forward) into world XZ.
 * yaw is the player's facing yaw in radians where yaw=0 faces +Z, positive yaw rotates toward -X (Three.js style).
 * We use: forward = (sin(yaw), cos(yaw))? Let's be explicit:
 * In our game we define yaw as the camera/player yaw around Y.
 * With yaw=0 looking toward +Z, yaw=PI/2 looking toward +X.
 * forward = (sin(yaw), 0, cos(yaw))
 * right   = (cos(yaw), 0, -sin(yaw))
 */
export function inputToWorldDirection(input: MoveInputState): Vec2 {
  const clampedX = clamp(input.dirX, -1, 1);
  const clampedZ = clamp(input.dirZ, -1, 1);
  const dir = normalize2(clampedX, clampedZ);
  if (dir.x === 0 && dir.z === 0) return { x: 0, z: 0 };

  const sinY = Math.sin(input.yaw);
  const cosY = Math.cos(input.yaw);
  // world = right * dir.x + forward * dir.z
  const worldX = dir.x * cosY + dir.z * sinY;
  const worldZ = dir.x * -sinY + dir.z * cosY;
  return normalize2(worldX, worldZ);
}

export function speedForInput(input: MoveInputState): number {
  return input.run ? RUN_SPEED : WALK_SPEED;
}

/**
 * Integrate player position by velocity * dt, WITHOUT collision.
 */
export function integratePose(pose: PlayerPose, input: MoveInputState, dtSec: number): PlayerPose {
  const dir = inputToWorldDirection(input);
  const speed = speedForInput(input);
  return {
    x: pose.x + dir.x * speed * dtSec,
    z: pose.z + dir.z * speed * dtSec,
  };
}

export function circleIntersectsAabb(px: number, pz: number, radius: number, box: AABB): boolean {
  const nearestX = clamp(px, box.minX, box.maxX);
  const nearestZ = clamp(pz, box.minZ, box.maxZ);
  const dx = px - nearestX;
  const dz = pz - nearestZ;
  return dx * dx + dz * dz < radius * radius;
}

/**
 * Resolve circle-vs-AABB collision by pushing the circle out along the shallowest axis.
 * Returns corrected position. If circle center is inside the box, pushes out to nearest face.
 */
export function resolveCircleAabb(px: number, pz: number, radius: number, box: AABB): PlayerPose {
  const nearestX = clamp(px, box.minX, box.maxX);
  const nearestZ = clamp(pz, box.minZ, box.maxZ);
  let dx = px - nearestX;
  let dz = pz - nearestZ;
  const distSq = dx * dx + dz * dz;

  if (distSq >= radius * radius) {
    return { x: px, z: pz };
  }

  // Center is inside the AABB (or exactly on an edge/corner)
  if (distSq < 1e-9) {
    const left = px - box.minX;
    const right = box.maxX - px;
    const down = pz - box.minZ;
    const up = box.maxZ - pz;
    const minPen = Math.min(left, right, down, up);
    if (minPen === left) return { x: box.minX - radius, z: pz };
    if (minPen === right) return { x: box.maxX + radius, z: pz };
    if (minPen === down) return { x: px, z: box.minZ - radius };
    return { x: px, z: box.maxZ + radius };
  }

  const dist = Math.sqrt(distSq);
  const penetration = radius - dist;
  return {
    x: px + (dx / dist) * penetration,
    z: pz + (dz / dist) * penetration,
  };
}

/**
 * Move with collision resolution against static AABBs.
 * Uses axis-slide: resolve X then Z (two passes) to avoid sticking on corners.
 */
export function moveWithCollisions(
  pose: PlayerPose,
  input: MoveInputState,
  dtSec: number,
  colliders: readonly AABB[],
  radius: number = PLAYER_RADIUS,
): PlayerPose {
  const dir = inputToWorldDirection(input);
  const speed = speedForInput(input);
  let x = pose.x + dir.x * speed * dtSec;
  let z = pose.z;

  // Resolve X axis
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!circleIntersectsAabb(x, z, radius, c)) continue;
    const resolved = resolveCircleAabb(x, z, radius, c);
    x = resolved.x;
    // keep z from this axis pass
  }

  // Apply Z axis
  z = pose.z + dir.z * speed * dtSec;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!circleIntersectsAabb(x, z, radius, c)) continue;
    const resolved = resolveCircleAabb(x, z, radius, c);
    z = resolved.z;
    // keep x from previous axis resolution
  }

  // Final pass to handle corner cases (rare but safe)
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!circleIntersectsAabb(x, z, radius, c)) continue;
    const resolved = resolveCircleAabb(x, z, radius, c);
    x = resolved.x;
    z = resolved.z;
  }

  return { x, z };
}

export function distanceXZ(a: PlayerPose, b: PlayerPose): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function checkCatch(timofey: PlayerPose, kabiljon: PlayerPose, catchDist: number = CATCH_DIST): boolean {
  return distanceXZ(timofey, kabiljon) <= catchDist;
}

export function pointInAabb(x: number, z: number, box: AABB): boolean {
  return x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ;
}

export function circleTouchesAabb(px: number, pz: number, radius: number, box: AABB): boolean {
  const nearestX = clamp(px, box.minX, box.maxX);
  const nearestZ = clamp(pz, box.minZ, box.maxZ);
  const dx = px - nearestX;
  const dz = pz - nearestZ;
  return dx * dx + dz * dz <= radius * radius;
}

/**
 * Exit is triggered when Kabiljon's circle overlaps the exit trigger zone.
 */
export function checkExit(kabiljon: PlayerPose, exitTrigger: AABB, radius: number = PLAYER_RADIUS): boolean {
  return circleTouchesAabb(kabiljon.x, kabiljon.z, radius, exitTrigger);
}

export function clampMoveInput(input: MoveInputState): MoveInputState {
  return {
    dirX: clamp(Number.isFinite(input.dirX) ? input.dirX : 0, -1, 1),
    dirZ: clamp(Number.isFinite(input.dirZ) ? input.dirZ : 0, -1, 1),
    run: Boolean(input.run),
    yaw: Number.isFinite(input.yaw) ? input.yaw : 0,
  };
}
