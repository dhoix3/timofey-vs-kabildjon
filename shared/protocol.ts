import type { MatchPhase, Role, WinReason } from './constants.js';

export interface PlayerState {
  id: string; // role slot id: 'timofey' | 'kabiljon'
  role: Role;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  connected: boolean;
}

export interface RoomSnapshot {
  code: string;
  phase: MatchPhase;
  timerMsRemaining: number;
  countdownMs: number | null;
  players: PlayerState[];
  winner: Role | null;
  winReason: WinReason | null;
  tick: number;
}

export interface RoomJoinedPayload {
  ok: true;
  roomCode: string;
  token: string;
  role: Role;
  name: string;
  snapshot: RoomSnapshot;
}

export interface RoomPlayerPayload {
  roomCode: string;
  players: Array<{ role: Role; name: string; connected: boolean }>;
  phase: MatchPhase;
}

export interface StateTickPayload {
  tick: number;
  phase: MatchPhase;
  timerMsRemaining: number;
  countdownMs: number | null;
  players: Array<Pick<PlayerState, 'role' | 'x' | 'y' | 'z' | 'yaw' | 'vx' | 'vz' | 'connected' | 'name'>>;
}

export interface StateFullPayload {
  snapshot: RoomSnapshot;
  yourRole: Role;
}

export interface GameOverPayload {
  winner: Role;
  winnerName: string;
  reason: WinReason;
  snapshot: RoomSnapshot;
}

export interface ErrorPayload {
  message: string;
  code?: string;
}

export interface MoveInput {
  seq: number;
  dirX: number;
  dirZ: number;
  run: boolean;
  yaw: number;
}

export interface RoomCreatePayload {
  name: string;
}

export interface RoomJoinPayload {
  roomCode: string;
  name: string;
  token?: string;
}

export interface PingPayload {
  t: number;
}

export interface PongPayload {
  t: number;
  serverTime: number;
}

export interface ClientToServerEvents {
  'room:create': (payload: RoomCreatePayload, ack: (res: RoomJoinedPayload | ErrorPayload) => void) => void;
  'room:join': (payload: RoomJoinPayload, ack: (res: RoomJoinedPayload | ErrorPayload) => void) => void;
  'room:leave': () => void;
  'input:move': (payload: MoveInput) => void;
  'game:rematch': () => void;
  'ping:rtt': (payload: PingPayload) => void;
}

export interface ServerToClientEvents {
  'room:joined': (payload: RoomJoinedPayload) => void;
  'state:full': (payload: StateFullPayload) => void;
  'state:tick': (payload: StateTickPayload) => void;
  'room:player': (payload: RoomPlayerPayload) => void;
  'game:over': (payload: GameOverPayload) => void;
  'error:msg': (payload: ErrorPayload) => void;
  'pong:rtt': (payload: PongPayload) => void;
}

export interface InterServerEvents {
  ping: () => void;
}

export interface SocketData {
  roomCode?: string;
  role?: Role;
  token?: string;
  name?: string;
}

export function isErrorPayload(value: unknown): value is ErrorPayload {
  return typeof value === 'object' && value !== null && 'message' in value && !('ok' in value);
}
