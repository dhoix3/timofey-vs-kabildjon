import type { Role } from './constants.js';

export interface AABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** visual height hint (meters) */
  height: number;
  tag?: string;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface RoomDef {
  id: string;
  name: string;
  label: string;
  bounds: AABB; // floor bounds (walkable interior)
  color: number;
}

export interface SpawnDef {
  role: Role;
  position: Vec3;
  yaw: number;
}

/**
 * Coordinates: meters, XZ ground plane, Y up.
 * Map layout (top-down, +Z is "forward" toward exit):
 *
 *  CANTEEN        GYM
 *  x[-12,-3]      x[3,12]
 *  z[0,6]         z[0,8]
 *        \        /
 *     [ MAIN CORRIDOR x[-3,3], z[0,40] ]
 *        |        |
 *  CLASS A        |
 *  x[-10,-3]      |
 *  z[8,15]        |
 *        |        |
 *  CLASS B    COMP LAB
 *  x[-10,-3]  x[3,10]
 *  z[18,26]   z[18,26]
 *        |        |
 *  CLASS C   STAIRCASE
 *  x[-10,-3]  x[3,6]
 *  z[29,37]   z[32,38] (landmark, blocked)
 *        \        /
 *        [ HALL x[-4,4], z[40,46] ]
 *        [ EXIT trigger x[-1.5,1.5], z[44.5,46] ]  (green glow)
 */

export const MAP_BOUNDS = {
  minX: -13,
  maxX: 13,
  minZ: -1,
  maxZ: 47,
};

export const ROOMS: RoomDef[] = [
  { id: 'corridor', name: 'corridor', label: 'Коридор', bounds: { minX: -3, maxX: 3, minZ: 0, maxZ: 40, height: 3.2, tag: 'corridor' }, color: 0xd8d2c8 },
  { id: 'hall', name: 'hall', label: 'Холл / Выход', bounds: { minX: -4, maxX: 4, minZ: 40, maxZ: 46, height: 3.4, tag: 'hall' }, color: 0xe8e0d5 },
  { id: 'canteen', name: 'canteen', label: 'Столовая', bounds: { minX: -12, maxX: -3, minZ: 0, maxZ: 6, height: 3.2, tag: 'canteen' }, color: 0xf2e6c9 },
  { id: 'gym', name: 'gym', label: 'Спортзал', bounds: { minX: 3, maxX: 12, minZ: 0, maxZ: 8, height: 3.8, tag: 'gym' }, color: 0xd9ecd9 },
  { id: 'class_a', name: 'class_a', label: 'Класс 1', bounds: { minX: -10, maxX: -3, minZ: 8, maxZ: 15, height: 3.0, tag: 'classroom' }, color: 0xe9dccf },
  { id: 'class_b', name: 'class_b', label: 'Класс 2', bounds: { minX: -10, maxX: -3, minZ: 18, maxZ: 26, height: 3.0, tag: 'classroom' }, color: 0xe6ddd2 },
  { id: 'class_c', name: 'class_c', label: 'Класс 3', bounds: { minX: -10, maxX: -3, minZ: 29, maxZ: 37, height: 3.0, tag: 'classroom' }, color: 0xefe2d4 },
  { id: 'computer_lab', name: 'computer_lab', label: 'Компьютерный класс', bounds: { minX: 3, maxX: 10, minZ: 18, maxZ: 26, height: 3.0, tag: 'computer' }, color: 0xdbe7f2 },
];

export const SPAWNS: Record<Role, SpawnDef> = {
  // Kabiljon starts in canteen (far from exit)
  kabiljon: { role: 'kabiljon', position: { x: -8, y: 0, z: 3 }, yaw: Math.PI * 0.1 },
  // Timofey starts mid corridor
  timofey: { role: 'timofey', position: { x: 0, y: 0, z: 20 }, yaw: Math.PI },
};

// Exit trigger: only Kabiljon wins by entering this AABB.
export const EXIT_TRIGGER: AABB = { minX: -1.5, maxX: 1.5, minZ: 44.5, maxZ: 46.0, height: 2.5, tag: 'exit' };

// Visual exit marker position (center)
export const EXIT_MARKER = { x: 0, y: 0, z: 45.3 };

const WALL_T = 0.25; // wall thickness
const WALL_H = 3.2;

function wall(minX: number, maxX: number, minZ: number, maxZ: number, height = WALL_H, tag = 'wall'): AABB {
  return { minX, maxX, minZ, maxZ, height, tag };
}

// Solid wall segments (with door gaps left open by splitting walls).
// Door gaps (on corridor side walls):
//  - canteen:      x = -3, z [1.8, 3.4]
//  - gym:          x =  3, z [1.8, 3.4]
//  - class A:      x = -3, z [10.5, 12.1]
//  - class B:      x = -3, z [21.0, 22.6]
//  - class C:      x = -3, z [32.0, 33.6]
//  - computer lab: x =  3, z [21.0, 22.6]
export const WALLS: AABB[] = [
  // --- Outer shell / corridor ---
  // Corridor west outer wall segments (x = -3 side), from z=0 up to z=40
  wall(-3 - WALL_T, -3, 0, 1.8),
  wall(-3 - WALL_T, -3, 3.4, 10.5),
  wall(-3 - WALL_T, -3, 12.1, 21.0),
  wall(-3 - WALL_T, -3, 22.6, 32.0),
  wall(-3 - WALL_T, -3, 33.6, 40),

  // Corridor east outer wall segments (x = 3 side)
  wall(3, 3 + WALL_T, 0, 1.8),
  wall(3, 3 + WALL_T, 3.4, 21.0),
  wall(3, 3 + WALL_T, 22.6, 32),
  wall(3, 3 + WALL_T, 32, 40),

  // Corridor south wall (z=0)
  wall(-3 - WALL_T, 3 + WALL_T, -WALL_T, 0),

  // Corridor north wall at z=40 split for hall opening x[-3,3]
  wall(-3 - WALL_T, -3, 40 - WALL_T, 40),
  wall(3, 3 + WALL_T, 40 - WALL_T, 40),

  // Hall outer walls
  wall(-4 - WALL_T, -4, 40, 46, 3.4),
  wall(4, 4 + WALL_T, 40, 46, 3.4),
  wall(-4 - WALL_T, -1.5, 46, 46 + WALL_T, 3.4), // north wall left of exit
  wall(1.5, 4 + WALL_T, 46, 46 + WALL_T, 3.4),   // north wall right of exit
  // Hall side connectors to corridor outer line at z=40
  wall(-4 - WALL_T, -3, 40, 40 + WALL_T, 3.4),
  wall(3, 4 + WALL_T, 40, 40 + WALL_T, 3.4),

  // --- Canteen (x[-12,-3], z[0,6]) ---
  wall(-12 - WALL_T, -12, 0, 6), // west
  wall(-12 - WALL_T, -3, -WALL_T, 0), // south
  wall(-12 - WALL_T, -3, 6, 6 + WALL_T), // north (shared boundary with space before class A)

  // --- Gym (x[3,12], z[0,8]) ---
  wall(12, 12 + WALL_T, 0, 8, 3.8), // east
  wall(3, 12 + WALL_T, -WALL_T, 0, 3.8), // south
  wall(3, 12 + WALL_T, 8, 8 + WALL_T, 3.8), // north

  // --- Class A (x[-10,-3], z[8,15]) ---
  wall(-10 - WALL_T, -10, 8, 15), // west
  wall(-10 - WALL_T, -3, 8 - WALL_T, 8), // south
  wall(-10 - WALL_T, -3, 15, 15 + WALL_T), // north

  // --- Class B (x[-10,-3], z[18,26]) ---
  wall(-10 - WALL_T, -10, 18, 26),
  wall(-10 - WALL_T, -3, 18 - WALL_T, 18),
  wall(-10 - WALL_T, -3, 26, 26 + WALL_T),

  // --- Class C (x[-10,-3], z[29,37]) ---
  wall(-10 - WALL_T, -10, 29, 37),
  wall(-10 - WALL_T, -3, 29 - WALL_T, 29),
  wall(-10 - WALL_T, -3, 37, 37 + WALL_T),

  // --- Computer Lab (x[3,10], z[18,26]) ---
  wall(10, 10 + WALL_T, 18, 26),
  wall(3, 10 + WALL_T, 18 - WALL_T, 18),
  wall(3, 10 + WALL_T, 26, 26 + WALL_T),

  // --- Staircase landmark (x[3,6], z[32,38]) blocking collider ---
  wall(3, 6, 32, 32 + WALL_T, 1.2, 'stair'),
  wall(3, 6, 38 - WALL_T, 38, 1.2, 'stair'),
  wall(6 - WALL_T, 6, 32, 38, 1.2, 'stair'),
  wall(3.05, 5.95, 32.05, 37.95, 1.0, 'stair'),
];

// Furniture / obstacles as AABBs (colliders). Also used for visuals.
// Keep them clear of spawn points and doorways.
export const FURNITURE: AABB[] = [
  // --- Canteen: tables + benches ---
  { minX: -10.5, maxX: -8.8, minZ: 1.0, maxZ: 2.0, height: 0.8, tag: 'table' },
  { minX: -10.5, maxX: -8.8, minZ: 2.2, maxZ: 2.6, height: 0.45, tag: 'bench' },
  { minX: -10.5, maxX: -8.8, minZ: 0.5, maxZ: 0.9, height: 0.45, tag: 'bench' },
  { minX: -10.5, maxX: -8.8, minZ: 4.2, maxZ: 5.2, height: 0.8, tag: 'table' },
  { minX: -10.5, maxX: -8.8, minZ: 5.4, maxZ: 5.8, height: 0.45, tag: 'bench' },
  { minX: -10.5, maxX: -8.8, minZ: 3.8, maxZ: 4.2, height: 0.45, tag: 'bench' },
  { minX: -6.8, maxX: -5.2, minZ: 3.0, maxZ: 4.0, height: 0.8, tag: 'table' },
  { minX: -6.8, maxX: -5.2, minZ: 4.2, maxZ: 4.6, height: 0.45, tag: 'bench' },
  { minX: -6.8, maxX: -5.2, minZ: 2.6, maxZ: 3.0, height: 0.45, tag: 'bench' },

  // --- Class A: desks rows + teacher desk + board ---
  { minX: -9.5, maxX: -8.3, minZ: 8.8, maxZ: 9.6, height: 0.8, tag: 'desk' },
  { minX: -9.2, maxX: -8.2, minZ: 11.0, maxZ: 11.8, height: 0.75, tag: 'desk' },
  { minX: -7.2, maxX: -6.2, minZ: 11.0, maxZ: 11.8, height: 0.75, tag: 'desk' },
  { minX: -5.2, maxX: -4.2, minZ: 11.0, maxZ: 11.8, height: 0.75, tag: 'desk' },
  { minX: -9.2, maxX: -8.2, minZ: 13.0, maxZ: 13.8, height: 0.75, tag: 'desk' },
  { minX: -7.2, maxX: -6.2, minZ: 13.0, maxZ: 13.8, height: 0.75, tag: 'desk' },
  { minX: -5.2, maxX: -4.2, minZ: 13.0, maxZ: 13.8, height: 0.75, tag: 'desk' },
  { minX: -9.0, maxX: -8.4, minZ: 11.9, maxZ: 12.3, height: 0.45, tag: 'chair' },
  { minX: -7.0, maxX: -6.4, minZ: 11.9, maxZ: 12.3, height: 0.45, tag: 'chair' },
  { minX: -5.0, maxX: -4.4, minZ: 11.9, maxZ: 12.3, height: 0.45, tag: 'chair' },
  { minX: -9.0, maxX: -8.4, minZ: 13.9, maxZ: 14.3, height: 0.45, tag: 'chair' },
  { minX: -7.0, maxX: -6.4, minZ: 13.9, maxZ: 14.3, height: 0.45, tag: 'chair' },
  { minX: -5.0, maxX: -4.4, minZ: 13.9, maxZ: 14.3, height: 0.45, tag: 'chair' },
  { minX: -9.9, maxX: -9.75, minZ: 10.2, maxZ: 13.0, height: 1.4, tag: 'board' },

  // --- Class B: desks rows ---
  { minX: -9.5, maxX: -8.3, minZ: 19.0, maxZ: 19.8, height: 0.8, tag: 'desk' },
  { minX: -9.2, maxX: -8.2, minZ: 20.8, maxZ: 21.6, height: 0.75, tag: 'desk' },
  { minX: -7.2, maxX: -6.2, minZ: 20.8, maxZ: 21.6, height: 0.75, tag: 'desk' },
  { minX: -5.2, maxX: -4.2, minZ: 23.8, maxZ: 24.6, height: 0.75, tag: 'desk' },
  { minX: -9.2, maxX: -8.2, minZ: 23.8, maxZ: 24.6, height: 0.75, tag: 'desk' },
  { minX: -7.2, maxX: -6.2, minZ: 23.8, maxZ: 24.6, height: 0.75, tag: 'desk' },
  { minX: -9.0, maxX: -8.4, minZ: 21.7, maxZ: 22.1, height: 0.45, tag: 'chair' },
  { minX: -7.0, maxX: -6.4, minZ: 21.7, maxZ: 22.1, height: 0.45, tag: 'chair' },
  { minX: -9.0, maxX: -8.4, minZ: 24.7, maxZ: 25.1, height: 0.45, tag: 'chair' },
  { minX: -7.0, maxX: -6.4, minZ: 24.7, maxZ: 25.1, height: 0.45, tag: 'chair' },
  { minX: -5.0, maxX: -4.4, minZ: 24.7, maxZ: 25.1, height: 0.45, tag: 'chair' },
  { minX: -9.9, maxX: -9.75, minZ: 20.5, maxZ: 23.5, height: 1.4, tag: 'board' },

  // --- Class C: desks rows ---
  { minX: -9.5, maxX: -8.3, minZ: 30.0, maxZ: 30.8, height: 0.8, tag: 'desk' },
  { minX: -9.2, maxX: -8.2, minZ: 31.8, maxZ: 32.6, height: 0.75, tag: 'desk' },
  { minX: -7.2, maxX: -6.2, minZ: 31.8, maxZ: 32.6, height: 0.75, tag: 'desk' },
  { minX: -5.2, maxX: -4.2, minZ: 34.5, maxZ: 35.3, height: 0.75, tag: 'desk' },
  { minX: -9.2, maxX: -8.2, minZ: 34.5, maxZ: 35.3, height: 0.75, tag: 'desk' },
  { minX: -7.2, maxX: -6.2, minZ: 34.5, maxZ: 35.3, height: 0.75, tag: 'desk' },
  { minX: -9.0, maxX: -8.4, minZ: 32.7, maxZ: 33.1, height: 0.45, tag: 'chair' },
  { minX: -7.0, maxX: -6.4, minZ: 32.7, maxZ: 33.1, height: 0.45, tag: 'chair' },
  { minX: -9.0, maxX: -8.4, minZ: 35.4, maxZ: 35.8, height: 0.45, tag: 'chair' },
  { minX: -7.0, maxX: -6.4, minZ: 35.4, maxZ: 35.8, height: 0.45, tag: 'chair' },
  { minX: -5.0, maxX: -4.4, minZ: 35.4, maxZ: 35.8, height: 0.45, tag: 'chair' },
  { minX: -9.9, maxX: -9.75, minZ: 31.0, maxZ: 34.0, height: 1.4, tag: 'board' },

  // --- Computer lab: computer desks with monitors ---
  { minX: 4.0, maxX: 5.6, minZ: 19.2, maxZ: 20.0, height: 0.8, tag: 'computer_desk' },
  { minX: 6.6, maxX: 8.2, minZ: 19.2, maxZ: 20.0, height: 0.8, tag: 'computer_desk' },
  { minX: 4.0, maxX: 5.6, minZ: 22.8, maxZ: 23.6, height: 0.8, tag: 'computer_desk' },
  { minX: 6.6, maxX: 8.2, minZ: 22.8, maxZ: 23.6, height: 0.8, tag: 'computer_desk' },
  { minX: 4.0, maxX: 5.6, minZ: 24.8, maxZ: 25.4, height: 0.8, tag: 'computer_desk' },
  { minX: 6.6, maxX: 8.2, minZ: 24.8, maxZ: 25.4, height: 0.8, tag: 'computer_desk' },
  { minX: 4.5, maxX: 5.1, minZ: 20.1, maxZ: 20.5, height: 0.45, tag: 'chair' },
  { minX: 7.1, maxX: 7.7, minZ: 20.1, maxZ: 20.5, height: 0.45, tag: 'chair' },
  { minX: 4.5, maxX: 5.1, minZ: 23.7, maxZ: 24.1, height: 0.45, tag: 'chair' },
  { minX: 7.1, maxX: 7.7, minZ: 23.7, maxZ: 24.1, height: 0.45, tag: 'chair' },
  { minX: 8.8, maxX: 9.8, minZ: 20.5, maxZ: 23.5, height: 1.0, tag: 'cabinet' },

  // --- Corridor lockers (flush to walls, leave middle clear) ---
  { minX: -2.95, maxX: -2.45, minZ: 5.0, maxZ: 8.5, height: 1.8, tag: 'locker' },
  { minX: -2.95, maxX: -2.45, minZ: 13.0, maxZ: 16.0, height: 1.8, tag: 'locker' },
  { minX: -2.95, maxX: -2.45, minZ: 26.8, maxZ: 29.8, height: 1.8, tag: 'locker' },
  { minX: 2.45, maxX: 2.95, minZ: 6.0, maxZ: 9.0, height: 1.8, tag: 'locker' },
  { minX: 2.45, maxX: 2.95, minZ: 13.0, maxZ: 16.0, height: 1.8, tag: 'locker' },
  { minX: 2.45, maxX: 2.95, minZ: 27.0, maxZ: 30.0, height: 1.8, tag: 'locker' },

  // --- Gym benches / props ---
  { minX: 9.5, maxX: 11.5, minZ: 1.0, maxZ: 1.6, height: 0.5, tag: 'bench' },
  { minX: 9.5, maxX: 11.5, minZ: 6.8, maxZ: 7.4, height: 0.5, tag: 'bench' },
  { minX: 5.0, maxX: 5.6, minZ: 4.2, maxZ: 6.2, height: 0.9, tag: 'gym_mat' },

  // --- Hall decor ---
  { minX: -3.5, maxX: -2.8, minZ: 41.0, maxZ: 41.8, height: 1.0, tag: 'plant' },
  { minX: 2.8, maxX: 3.5, minZ: 41.0, maxZ: 41.8, height: 1.0, tag: 'plant' },
];

export const ALL_COLLIDERS: AABB[] = [...WALLS, ...FURNITURE];

export function getSpawn(role: Role): SpawnDef {
  return SPAWNS[role];
}

export function getAllColliders(): readonly AABB[] {
  return ALL_COLLIDERS;
}

export function getExitTrigger(): AABB {
  return EXIT_TRIGGER;
}
