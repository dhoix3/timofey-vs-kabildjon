import {
  CATCH_DIST,
  COUNTDOWN_MS,
  MATCH_DURATION_MS,
  PAUSE_REJOIN_COUNTDOWN_MS,
  PLAYER_RADIUS,
  RECONNECT_GRACE_MS,
  ROLE_LABEL,
  TICK_MS,
  type MatchPhase,
  type Role,
  type WinReason,
} from '../shared/constants.js';
import { ALL_COLLIDERS, EXIT_TRIGGER, SPAWNS } from '../shared/map.js';
import type { GameOverPayload, MoveInput, PlayerState, RoomJoinedPayload, RoomPlayerPayload, RoomSnapshot, StateFullPayload, StateTickPayload } from '../shared/protocol.js';
import { checkCatch, checkExit, clampMoveInput, moveWithCollisions } from './physics.js';

interface PlayerSlot {
  role: Role;
  name: string;
  token: string;
  socketId: string | null;
  connected: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  lastInput: MoveInput;
  lastSeq: number;
  disconnectAt: number | null;
}

export interface JoinResult {
  ok: true;
  role: Role;
  token: string;
  snapshot: RoomSnapshot;
  playerName: string;
}

export interface JoinError {
  ok: false;
  message: string;
  code?: string;
}

export class Match {
  readonly code: string;
  phase: MatchPhase = 'waiting';
  timerMsRemaining = MATCH_DURATION_MS;
  countdownMs: number | null = null;
  winner: Role | null = null;
  winReason: WinReason | null = null;
  tick = 0;
  private players: Partial<Record<Role, PlayerSlot>> = {};
  private createdAt = Date.now();
  private finishedAt: number | null = null;
  private emptyAt: number | null = null;
  private pauseReason: 'disconnect' | null = null;
  private rejoinCountdownPending = false;

  constructor(code: string) {
    this.code = code;
  }

  hasRole(role: Role): boolean {
    return Boolean(this.players[role]);
  }

  getPlayer(role: Role): PlayerSlot | undefined {
    return this.players[role];
  }

  getPlayerByToken(token: string): PlayerSlot | undefined {
    for (const role of ['timofey', 'kabiljon'] as const) {
      const p = this.players[role];
      if (p && p.token === token) return p;
    }
    return undefined;
  }

  getPlayerBySocketId(socketId: string): PlayerSlot | undefined {
    for (const role of ['timofey', 'kabiljon'] as const) {
      const p = this.players[role];
      if (p && p.socketId === socketId) return p;
    }
    return undefined;
  }

  playerCount(): number {
    return (this.players.timofey ? 1 : 0) + (this.players.kabiljon ? 1 : 0);
  }

  connectedCount(): number {
    let n = 0;
    for (const role of ['timofey', 'kabiljon'] as const) {
      const p = this.players[role];
      if (p?.connected) n++;
    }
    return n;
  }

  isFinished(): boolean {
    return this.phase === 'finished';
  }

  isEmpty(): boolean {
    return this.playerCount() === 0;
  }

  shouldDispose(): boolean {
    if (this.isEmpty()) {
      return Date.now() - this.createdAt > 60_000;
    }
    if (this.isFinished() && this.finishedAt) {
      const allDisconnected = this.connectedCount() === 0;
      const age = Date.now() - this.finishedAt;
      return allDisconnected && age > 60_000;
    }
    // stale waiting room
    if (this.phase === 'waiting' && this.playerCount() < 2) {
      return Date.now() - this.createdAt > 10 * 60_000;
    }
    return false;
  }

  private makePlayerState(role: Role, name: string, token: string, socketId: string): PlayerSlot {
    const spawn = SPAWNS[role].position;
    return {
      role,
      name,
      token,
      socketId,
      connected: true,
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      yaw: SPAWNS[role].yaw,
      vx: 0,
      vz: 0,
      lastInput: { seq: 0, dirX: 0, dirZ: 0, run: false, yaw: SPAWNS[role].yaw },
      lastSeq: 0,
      disconnectAt: null,
    };
  }

  createJoin(name: string, token: string, socketId: string): JoinResult | JoinError {
    if (this.players.timofey) {
      return { ok: false, message: 'Комната уже создана.', code: 'ROOM_EXISTS' };
    }
    const slot = this.makePlayerState('timofey', name, token, socketId);
    this.players.timofey = slot;
    this.phase = 'waiting';
    this.emptyAt = null;
    return { ok: true, role: 'timofey', token, snapshot: this.snapshot(), playerName: slot.name };
  }

  join(name: string, token: string | undefined, socketId: string): JoinResult | JoinError {
    // Reconnect by token
    if (token) {
      const existing = this.getPlayerByToken(token);
      if (existing) {
        existing.socketId = socketId;
        existing.connected = true;
        existing.disconnectAt = null;
        // Allow name refresh only if same and not empty
        if (name && name !== 'Игрок') existing.name = name;
        this.emptyAt = null;
        if (this.phase === 'paused' && this.pauseReason === 'disconnect' && this.bothConnected() && !this.isFinished()) {
          this.startRejoinCountdown();
        }
        return { ok: true, role: existing.role, token: existing.token, snapshot: this.snapshot(), playerName: existing.name };
      }
    }

    if (!this.players.timofey) {
      return { ok: false, message: 'Комната не найдена. Проверьте код.', code: 'ROOM_NOT_FOUND' };
    }

    if (!this.players.kabiljon) {
      const slot = this.makePlayerState('kabiljon', name, token ?? '', socketId);
      // ensure token
      if (!slot.token) {
        return { ok: false, message: 'Токен не создан.', code: 'TOKEN_MISSING' };
      }
      this.players.kabiljon = slot;
      this.emptyAt = null;
      // Auto-start countdown when both present
      if (this.phase === 'waiting') {
        this.startCountdown(COUNTDOWN_MS);
      }
      return { ok: true, role: 'kabiljon', token: slot.token, snapshot: this.snapshot(), playerName: slot.name };
    }

    return { ok: false, message: 'В комнате уже два игрока.', code: 'ROOM_FULL' };
  }

  attachSocket(role: Role, socketId: string): void {
    const p = this.players[role];
    if (!p) return;
    p.socketId = socketId;
    p.connected = true;
    p.disconnectAt = null;
  }

  markDisconnected(socketId: string): PlayerSlot | undefined {
    const p = this.getPlayerBySocketId(socketId);
    if (!p) return undefined;
    p.connected = false;
    p.socketId = null;
    p.disconnectAt = Date.now();
    p.lastInput = { seq: p.lastSeq, dirX: 0, dirZ: 0, run: false, yaw: p.yaw };
    if (this.connectedCount() === 0) this.emptyAt = Date.now();

    if (!this.isFinished() && (this.phase === 'playing' || this.phase === 'countdown')) {
      this.pauseForDisconnect();
    }
    return p;
  }

  private pauseForDisconnect(): void {
    this.phase = 'paused';
    this.pauseReason = 'disconnect';
    this.countdownMs = null;
    this.rejoinCountdownPending = false;
  }

  private startCountdown(ms: number): void {
    this.phase = 'countdown';
    this.countdownMs = ms;
    this.pauseReason = null;
    this.rejoinCountdownPending = false;
  }

  startRejoinCountdown(): void {
    this.startCountdown(PAUSE_REJOIN_COUNTDOWN_MS);
    this.rejoinCountdownPending = true;
  }

  resumeIfBothConnected(): void {
    if (this.phase === 'paused' && this.pauseReason === 'disconnect' && this.bothConnected() && !this.isFinished()) {
      this.startRejoinCountdown();
    }
  }

  bothConnected(): boolean {
    return Boolean(this.players.timofey?.connected && this.players.kabiljon?.connected);
  }

  setInput(role: Role, input: MoveInput): void {
    const p = this.players[role];
    if (!p) return;
    // ignore stale/duplicate seq
    if (input.seq < p.lastSeq) return;
    p.lastSeq = input.seq;
    const clamped = clampMoveInput(input);
    p.lastInput = { seq: p.lastSeq, dirX: clamped.dirX, dirZ: clamped.dirZ, run: clamped.run, yaw: clamped.yaw };
  }

  canStartBy(role: Role): boolean {
    const p = this.players[role];
    return Boolean(p && this.players.timofey && this.players.kabiljon && this.phase === 'waiting' && this.bothConnected());
  }

  requestStart(role: Role): boolean {
    if (!this.canStartBy(role)) return false;
    this.startCountdown(COUNTDOWN_MS);
    return true;
  }

  requestRematch(role: Role): boolean {
    const p = this.players[role];
    if (!p) return false;
    if (!this.players.timofey || !this.players.kabiljon) return false;
    // Reset for rematch from finished or waiting
    if (this.phase !== 'finished' && this.phase !== 'waiting') {
      // allow restart from paused too if both connected
      if (!(this.phase === 'paused' && this.bothConnected())) return false;
    }
    this.resetRound();
    if (this.bothConnected()) {
      this.startCountdown(COUNTDOWN_MS);
    } else {
      this.phase = 'waiting';
    }
    return true;
  }

  private resetRound(): void {
    this.timerMsRemaining = MATCH_DURATION_MS;
    this.countdownMs = null;
    this.winner = null;
    this.winReason = null;
    this.tick = 0;
    this.finishedAt = null;
    this.pauseReason = null;
    this.rejoinCountdownPending = false;
    for (const role of ['timofey', 'kabiljon'] as const) {
      const p = this.players[role];
      if (!p) continue;
      const spawn = SPAWNS[role];
      p.x = spawn.position.x;
      p.y = spawn.position.y;
      p.z = spawn.position.z;
      p.yaw = spawn.yaw;
      p.vx = 0;
      p.vz = 0;
      p.lastInput = { seq: p.lastSeq, dirX: 0, dirZ: 0, run: false, yaw: spawn.yaw };
    }
  }

  /**
   * Fixed server tick. Returns game-over payload when a winner is decided on this tick.
   */
  step(dtMs: number, now: number = Date.now()): GameOverPayload | null {
    // Handle disconnect grace timeout
    if (this.phase === 'paused' && this.pauseReason === 'disconnect') {
      for (const role of ['timofey', 'kabiljon'] as const) {
        const p = this.players[role];
        if (p && !p.connected && p.disconnectAt && now - p.disconnectAt >= RECONNECT_GRACE_MS) {
          // Opponent wins by default
          const winner: Role = role === 'timofey' ? 'kabiljon' : 'timofey';
          return this.finish(winner, 'opponent_left');
        }
      }
      return null;
    }

    if (this.phase === 'countdown') {
      if (!this.bothConnected()) {
        this.pauseForDisconnect();
        return null;
      }
      this.countdownMs = Math.max(0, (this.countdownMs ?? 0) - dtMs);
      if (this.countdownMs === 0) {
        this.phase = 'playing';
        this.countdownMs = null;
        this.rejoinCountdownPending = false;
      }
      return null;
    }

    if (this.phase !== 'playing') {
      return null;
    }

    if (!this.bothConnected()) {
      this.pauseForDisconnect();
      return null;
    }

    this.tick += 1;
    const dtSec = dtMs / 1000;

    // Integrate players
    for (const role of ['timofey', 'kabiljon'] as const) {
      const p = this.players[role];
      if (!p) continue;
      const beforeX = p.x;
      const beforeZ = p.z;
      const next = moveWithCollisions({ x: p.x, z: p.z }, p.lastInput, dtSec, ALL_COLLIDERS, PLAYER_RADIUS);
      p.x = next.x;
      p.z = next.z;
      p.yaw = p.lastInput.yaw;
      p.vx = (p.x - beforeX) / dtSec;
      p.vz = (p.z - beforeZ) / dtSec;
    }

    // Server-authoritative win checks
    const tim = this.players.timofey;
    const kab = this.players.kabiljon;
    if (tim && kab) {
      // Catch: Timofey wins
      if (checkCatch({ x: tim.x, z: tim.z }, { x: kab.x, z: kab.z }, CATCH_DIST)) {
        return this.finish('timofey', 'caught');
      }
      // Exit: Kabiljon wins
      if (checkExit({ x: kab.x, z: kab.z }, EXIT_TRIGGER, PLAYER_RADIUS)) {
        return this.finish('kabiljon', 'escaped');
      }
    }

    // Timer
    this.timerMsRemaining = Math.max(0, this.timerMsRemaining - dtMs);
    if (this.timerMsRemaining === 0) {
      return this.finish('kabiljon', 'timeout_survived');
    }

    return null;
  }

  private finish(winner: Role, reason: WinReason): GameOverPayload {
    this.phase = 'finished';
    this.winner = winner;
    this.winReason = reason;
    this.countdownMs = null;
    this.finishedAt = Date.now();
    // Stop movement
    for (const role of ['timofey', 'kabiljon'] as const) {
      const p = this.players[role];
      if (!p) continue;
      p.vx = 0;
      p.vz = 0;
      p.lastInput = { seq: p.lastSeq, dirX: 0, dirZ: 0, run: false, yaw: p.yaw };
    }
    const winnerSlot = this.players[winner];
    return {
      winner,
      winnerName: winnerSlot?.name ?? ROLE_LABEL[winner],
      reason,
      snapshot: this.snapshot(),
    };
  }

  snapshot(): RoomSnapshot {
    const players: PlayerState[] = [];
    for (const role of ['timofey', 'kabiljon'] as const) {
      const p = this.players[role];
      if (!p) continue;
      players.push({
        id: role,
        role: p.role,
        name: p.name,
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yaw,
        vx: p.vx,
        vz: p.vz,
        connected: p.connected,
      });
    }
    return {
      code: this.code,
      phase: this.phase,
      timerMsRemaining: this.timerMsRemaining,
      countdownMs: this.countdownMs,
      players,
      winner: this.winner,
      winReason: this.winReason,
      tick: this.tick,
    };
  }

  toRoomPlayerPayload(): RoomPlayerPayload {
    return {
      roomCode: this.code,
      phase: this.phase,
      players: (['timofey', 'kabiljon'] as const)
        .map((role) => this.players[role])
        .filter((p): p is PlayerSlot => Boolean(p))
        .map((p) => ({ role: p.role, name: p.name, connected: p.connected })),
    };
  }

  toTickPayload(): StateTickPayload {
    return {
      tick: this.tick,
      phase: this.phase,
      timerMsRemaining: this.timerMsRemaining,
      countdownMs: this.countdownMs,
      players: (['timofey', 'kabiljon'] as const)
        .map((role) => this.players[role])
        .filter((p): p is PlayerSlot => Boolean(p))
        .map((p) => ({
          role: p.role,
          name: p.name,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          vx: p.vx,
          vz: p.vz,
          connected: p.connected,
        })),
    };
  }

  toStateFull(forRole: Role): StateFullPayload {
    return {
      snapshot: this.snapshot(),
      yourRole: forRole,
    };
  }

  toJoinedPayload(role: Role, token: string): RoomJoinedPayload {
    const p = this.players[role];
    return {
      ok: true,
      roomCode: this.code,
      token,
      role,
      name: p?.name ?? ROLE_LABEL[role],
      snapshot: this.snapshot(),
    };
  }
}
