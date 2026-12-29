import { MAX_NAME_LENGTH, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../shared/constants.js';
import type { MoveInput } from '../shared/protocol.js';
import { clampMoveInput } from './physics.js';

export function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Игрок';
  const trimmed = raw.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_LENGTH);
  if (!trimmed) return 'Игрок';
  // Strip control chars
  let out = '';
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code >= 32 && code !== 127) out += trimmed[i];
  }
  return out.trim().slice(0, MAX_NAME_LENGTH) || 'Игрок';
}

export function normalizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LENGTH);
}

export function isValidRoomCode(code: string): boolean {
  if (code.length !== ROOM_CODE_LENGTH) return false;
  for (let i = 0; i < code.length; i++) {
    if (!ROOM_CODE_ALPHABET.includes(code[i])) return false;
  }
  return true;
}

export function makeRoomCode(random: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    const idx = Math.floor(random() * ROOM_CODE_ALPHABET.length);
    code += ROOM_CODE_ALPHABET[idx];
  }
  return code;
}

export function makeToken(random: () => number = Math.random): string {
  // Simple random token; not a secret system, just session identity for reconnect.
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let out = '';
  for (let i = 0; i < 24; i++) {
    out += alphabet[Math.floor(random() * alphabet.length)];
  }
  return out;
}

export function sanitizeMoveInput(raw: unknown): MoveInput | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const seq = typeof obj.seq === 'number' && Number.isFinite(obj.seq) ? Math.max(0, Math.floor(obj.seq)) : 0;
  const clamped = clampMoveInput({
    dirX: typeof obj.dirX === 'number' ? obj.dirX : 0,
    dirZ: typeof obj.dirZ === 'number' ? obj.dirZ : 0,
    run: Boolean(obj.run),
    yaw: typeof obj.yaw === 'number' ? obj.yaw : 0,
  });
  return {
    seq,
    dirX: clamped.dirX,
    dirZ: clamped.dirZ,
    run: clamped.run,
    yaw: clamped.yaw,
  };
}
