import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkCatch,
  checkExit,
  clampMoveInput,
  distanceXZ,
  inputToWorldDirection,
  moveWithCollisions,
  resolveCircleAabb,
  speedForInput,
} from './physics.js';
import { CATCH_DIST, PLAYER_RADIUS, RUN_SPEED, WALK_SPEED } from '../shared/constants.js';
import { ALL_COLLIDERS, EXIT_TRIGGER, SPAWNS, getExitTrigger } from '../shared/map.js';

const dt = 0.05; // 20Hz tick

test('speedForInput clamps to walk/run constants (no fake speed)', () => {
  const walk = speedForInput({ dirX: 0, dirZ: 1, run: false, yaw: 0 });
  const run = speedForInput({ dirX: 0, dirZ: 1, run: true, yaw: 0 });
  assert.equal(walk, WALK_SPEED);
  assert.equal(run, RUN_SPEED);
  assert.ok(run > walk);
  assert.ok(run <= RUN_SPEED);
});

test('clampMoveInput rejects out-of-range and NaN values', () => {
  const clamped = clampMoveInput({ dirX: 99, dirZ: -99, run: true, yaw: Number.NaN });
  assert.equal(clamped.dirX, 1);
  assert.equal(clamped.dirZ, -1);
  assert.equal(clamped.run, true);
  assert.equal(clamped.yaw, 0);

  const bad = clampMoveInput({ dirX: Number.NaN, dirZ: Number.POSITIVE_INFINITY, run: false, yaw: 1 });
  assert.equal(bad.dirX, 0);
  assert.equal(bad.dirZ, 0);
  assert.equal(bad.yaw, 1);
});

test('inputToWorldDirection normalizes diagonal movement', () => {
  const dir = inputToWorldDirection({ dirX: 1, dirZ: 1, run: false, yaw: 0 });
  const len = Math.hypot(dir.x, dir.z);
  assert.ok(Math.abs(len - 1) < 1e-6, `expected length 1, got ${len}`);
  // yaw=0 => forward is +Z, right is +X, so diagonal should be (+1,+1) normalized
  assert.ok(Math.abs(dir.x - Math.SQRT1_2) < 1e-6);
  assert.ok(Math.abs(dir.z - Math.SQRT1_2) < 1e-6);
});

test('movement integrates forward by walk speed * dt', () => {
  const start = { x: 0, z: 10 };
  const next = moveWithCollisions(start, { dirX: 0, dirZ: 1, run: false, yaw: 0 }, dt, []);
  assert.ok(Math.abs(next.x - 0) < 1e-6);
  assert.ok(Math.abs(next.z - (10 + WALK_SPEED * dt)) < 1e-6);
});

test('movement respects yaw (forward relative to facing)', () => {
  const start = { x: 0, z: 10 };
  // yaw = PI/2 means facing +X, so forward should increase X
  const next = moveWithCollisions(start, { dirX: 0, dirZ: 1, run: false, yaw: Math.PI / 2 }, dt, []);
  assert.ok(Math.abs(next.x - (WALK_SPEED * dt)) < 1e-5, `x should move by speed*dt, got ${next.x}`);
  assert.ok(Math.abs(next.z - 10) < 1e-5, `z should stay same, got ${next.z}`);
});

test('wall collision prevents passing through corridor west wall', () => {
  // Corridor west wall is at x = -3 (collider spans around -3.25..-3 at z ranges)
  // Place player just inside corridor near wall, try to move left through wall.
  const start = { x: -2.7, z: 4.5 }; // in corridor, near west wall, clear of lockers/doors
  let pos = { ...start };
  for (let i = 0; i < 40; i++) {
    pos = moveWithCollisions(pos, { dirX: -1, dirZ: 0, run: true, yaw: 0 }, dt, ALL_COLLIDERS);
  }
  // Should be stopped before crossing x = -3 + radius boundary (wall is at -3.25..-3)
  assert.ok(pos.x >= -3 + PLAYER_RADIUS - 0.05, `player crossed wall: x=${pos.x}`);
  assert.ok(pos.x <= -2.0, `player moved unexpectedly far right: x=${pos.x}`);
});

test('wall collision prevents exiting map through north hall wall (outside exit gap)', () => {
  // North hall wall exists at z=46 for x < -1.5 and x > 1.5
  const start = { x: 2.5, z: 45.0 };
  let pos = { ...start };
  for (let i = 0; i < 60; i++) {
    pos = moveWithCollisions(pos, { dirX: 0, dirZ: 1, run: true, yaw: 0 }, dt, ALL_COLLIDERS);
  }
  assert.ok(pos.z <= 46 - PLAYER_RADIUS + 0.05, `player escaped through north wall: z=${pos.z}`);
});

test('axis slide allows moving along a wall', () => {
  // Push into west corridor wall while also moving forward; should slide forward.
  const start = { x: -2.7, z: 4.5 };
  const next = moveWithCollisions(start, { dirX: -1, dirZ: 1, run: true, yaw: 0 }, dt, ALL_COLLIDERS);
  assert.ok(next.z > start.z, `should slide forward along wall, z did not increase: ${next.z}`);
  assert.ok(next.x >= -3 + PLAYER_RADIUS - 0.05, `should not penetrate wall: x=${next.x}`);
});

test('resolveCircleAabb pushes circle out of box', () => {
  const box = { minX: 0, maxX: 2, minZ: 0, maxZ: 2, height: 1 };
  const resolved = resolveCircleAabb(0.1, 1, 0.35, box);
  // Should be pushed left of box
  assert.ok(resolved.x <= 0 - 0.34, `expected pushed left, got x=${resolved.x}`);
});

test('checkCatch is true within CATCH_DIST and false outside', () => {
  const a = { x: 0, z: 0 };
  const near = { x: 0, z: CATCH_DIST - 0.01 };
  const far = { x: 0, z: CATCH_DIST + 0.5 };
  const edge = { x: 0, z: CATCH_DIST };
  assert.equal(checkCatch(a, near), true);
  assert.equal(checkCatch(a, far), false);
  assert.equal(checkCatch(a, edge), true);
  assert.equal(distanceXZ(a, far) > CATCH_DIST, true);
});

test('checkExit detects Kabiljon in exit trigger and not before', () => {
  const trigger = getExitTrigger();
  // Just before exit
  const before = { x: 0, z: 43.5 };
  assert.equal(checkExit(before, trigger, PLAYER_RADIUS), false);

  // Inside exit trigger
  const inside = { x: 0, z: 45.2 };
  assert.equal(checkExit(inside, trigger, PLAYER_RADIUS), true);

  // Outside to the side (wall blocks in real map, but trigger itself is narrow)
  const side = { x: 2.5, z: 45.2 };
  assert.equal(checkExit(side, trigger, PLAYER_RADIUS), false);
});

test('map spawns are not inside colliders and exit is reachable far from kabiljon spawn', () => {
  const k = SPAWNS.kabiljon.position;
  const t = SPAWNS.timofey.position;

  for (const c of ALL_COLLIDERS) {
    const kHit = (k.x >= c.minX - PLAYER_RADIUS && k.x <= c.maxX + PLAYER_RADIUS && k.z >= c.minZ - PLAYER_RADIUS && k.z <= c.maxZ + PLAYER_RADIUS);
    const tHit = (t.x >= c.minX - PLAYER_RADIUS && t.x <= c.maxX + PLAYER_RADIUS && t.z >= c.minZ - PLAYER_RADIUS && t.z <= c.maxZ + PLAYER_RADIUS);
    assert.equal(kHit, false, `Kabiljon spawn intersects collider ${c.tag ?? 'wall'}`);
    assert.equal(tHit, false, `Timofey spawn intersects collider ${c.tag ?? 'wall'}`);
  }

  const distKToExit = Math.hypot(k.x - EXIT_TRIGGER.minX, k.z - EXIT_TRIGGER.minZ);
  const distTToExit = Math.hypot(t.x - EXIT_TRIGGER.minX, t.z - EXIT_TRIGGER.minZ);
  assert.ok(distKToExit > 25, `Kabiljon starts too close to exit: ${distKToExit}`);
  assert.ok(distTToExit > 10, `Timofey starts too close to exit: ${distTToExit}`);
  assert.ok(distKToExit > distTToExit, 'Kabiljon should have longer route than Timofey in this layout? (sanity)');
});
