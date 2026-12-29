export type Role = 'timofey' | 'kabiljon';
export type MatchPhase = 'waiting' | 'countdown' | 'playing' | 'paused' | 'finished';
export type WinReason = 'caught' | 'escaped' | 'timeout_survived' | 'opponent_left';

export const TICK_HZ = 20;
export const TICK_MS = 1000 / TICK_HZ;
export const MATCH_DURATION_MS = 180_000; // 3 minutes
export const COUNTDOWN_MS = 3_000;
export const RECONNECT_GRACE_MS = 5 * 60_000;
export const PAUSE_REJOIN_COUNTDOWN_MS = 2_000;

export const PLAYER_RADIUS = 0.35;
export const CATCH_DIST = 0.9;
export const PLAYER_HEIGHT = 1.7;

export const WALK_SPEED = 3.2; // m/s
export const RUN_SPEED = 5.4; // m/s

export const ROOM_CODE_LENGTH = 6;
// Unambiguous alphabet (no 0/O/1/I)
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const MAX_NAME_LENGTH = 16;
export const MAX_ROOMS = 200;

export const ROLE_LABEL: Record<Role, string> = {
  timofey: 'Тимофей',
  kabiljon: 'Кабилджон',
};

export const WIN_REASON_TEXT: Record<WinReason, string> = {
  caught: 'Тимофей поймал Кабилджона!',
  escaped: 'Кабилджон добежал до выхода!',
  timeout_survived: 'Время вышло — Кабилджон выжил!',
  opponent_left: 'Соперник не вернулся.',
};
