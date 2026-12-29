import * as THREE from 'three';
import { ALL_COLLIDERS, EXIT_TRIGGER, SPAWNS } from '@shared/map';
import {
  CATCH_DIST,
  PLAYER_RADIUS,
  ROLE_LABEL,
  RUN_SPEED,
  TICK_MS,
  WALK_SPEED,
  type Role,
} from '@shared/constants';
import type { GameOverPayload, RoomJoinedPayload, RoomSnapshot, StateFullPayload, StateTickPayload } from '@shared/protocol';
import { SocketClient } from '../net/SocketClient';
import { UI } from '../ui/UI';
import { buildMap } from './MapBuilder';
import { CameraFollow } from './CameraFollow';
import { KeyboardInput } from './Input';
import { TouchControls, isTouchDevice } from './TouchControls';
import { animateCharacter, createCharacter, setCharacterPose, updateCharacterName, type CharacterRig } from './CharacterFactory';

interface SnapshotSample {
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
}

interface PlayerView {
  role: Role;
  name: string;
  connected: boolean;
  rig: CharacterRig;
  buffer: SnapshotSample[];
  // authoritative latest
  serverX: number;
  serverY: number;
  serverZ: number;
  serverYaw: number;
  // displayed
  x: number;
  y: number;
  z: number;
  yaw: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function normalizeAngle(a: number): number {
  let v = a;
  while (v > Math.PI) v -= Math.PI * 2;
  while (v < -Math.PI) v -= Math.PI * 2;
  return v;
}

function lerpAngle(a: number, b: number, t: number): number {
  const diff = normalizeAngle(b - a);
  return a + diff * t;
}

function length2(x: number, z: number): number {
  return Math.hypot(x, z);
}

function normalize2(x: number, z: number): { x: number; z: number } {
  const len = length2(x, z);
  if (len < 1e-6) return { x: 0, z: 0 };
  return { x: x / len, z: z / len };
}

function inputToWorldDirection(dirX: number, dirZ: number, yaw: number): { x: number; z: number } {
  const dir = normalize2(clamp(dirX, -1, 1), clamp(dirZ, -1, 1));
  if (dir.x === 0 && dir.z === 0) return { x: 0, z: 0 };
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const worldX = dir.x * cosY + dir.z * sinY;
  const worldZ = dir.x * -sinY + dir.z * cosY;
  return normalize2(worldX, worldZ);
}

function circleIntersectsAabb(px: number, pz: number, radius: number, box: { minX: number; maxX: number; minZ: number; maxZ: number }): boolean {
  const nearestX = clamp(px, box.minX, box.maxX);
  const nearestZ = clamp(pz, box.minZ, box.maxZ);
  const dx = px - nearestX;
  const dz = pz - nearestZ;
  return dx * dx + dz * dz < radius * radius;
}

function resolveCircleAabb(px: number, pz: number, radius: number, box: { minX: number; maxX: number; minZ: number; maxZ: number }): { x: number; z: number } {
  const nearestX = clamp(px, box.minX, box.maxX);
  const nearestZ = clamp(pz, box.minZ, box.maxZ);
  let dx = px - nearestX;
  let dz = pz - nearestZ;
  const distSq = dx * dx + dz * dz;
  if (distSq >= radius * radius) return { x: px, z: pz };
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
  return { x: px + (dx / dist) * penetration, z: pz + (dz / dist) * penetration };
}

function moveWithCollisionsLocal(
  x: number,
  z: number,
  dirX: number,
  dirZ: number,
  run: boolean,
  yaw: number,
  dtSec: number,
): { x: number; z: number } {
  const worldDir = inputToWorldDirection(dirX, dirZ, yaw);
  const speed = run ? RUN_SPEED : WALK_SPEED;
  let nx = x + worldDir.x * speed * dtSec;
  let nz = z;

  for (const c of ALL_COLLIDERS) {
    if (!circleIntersectsAabb(nx, nz, PLAYER_RADIUS, c)) continue;
    const r = resolveCircleAabb(nx, nz, PLAYER_RADIUS, c);
    nx = r.x;
  }

  nz = z + worldDir.z * speed * dtSec;
  for (const c of ALL_COLLIDERS) {
    if (!circleIntersectsAabb(nx, nz, PLAYER_RADIUS, c)) continue;
    const r = resolveCircleAabb(nx, nz, PLAYER_RADIUS, c);
    nz = r.z;
  }

  for (const c of ALL_COLLIDERS) {
    if (!circleIntersectsAabb(nx, nz, PLAYER_RADIUS, c)) continue;
    const r = resolveCircleAabb(nx, nz, PLAYER_RADIUS, c);
    nx = r.x;
    nz = r.z;
  }
  return { x: nx, z: nz };
}

export class GameApp {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private cameraFollow: CameraFollow;
  private clock = new THREE.Clock();

  private ui: UI;
  private net: SocketClient;
  private keyboard: KeyboardInput;
  private touch: TouchControls | null = null;

  private players: Partial<Record<Role, PlayerView>> = {};
  private myRole: Role | null = null;
  private roomCode: string | null = null;
  private token: string | null = null;
  private lastSnapshot: RoomSnapshot | null = null;
  private joined = false;

  private seq = 0;
  private sendAccum = 0;
  private readonly sendInterval = 1 / 30; // 30Hz

  private touchMode = false;
  private running = false;
  private latestServerTickAt = 0;

  // local predicted state for own player
  private localX = 0;
  private localY = 0;
  private localZ = 0;
  private localYaw = 0;

  constructor() {
    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    if (!this.canvas) throw new Error('Canvas not found');

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = false; // perf on mobile; visuals still ok
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xc9d8e6);
    this.scene.fog = new THREE.Fog(0xc9d8e6, 20, 65);

    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 120);
    this.camera.position.set(0, 8, -10);
    this.cameraFollow = new CameraFollow(this.camera);

    this.setupLights();
    buildMap(this.scene);

    this.net = new SocketClient();
    this.ui = new UI({
      onCreate: (name) => void this.handleCreate(name),
      onJoin: (name, code) => void this.handleJoin(name, code),
      onStart: () => this.handleStart(),
      onRematch: () => this.handleRematch(),
      onBackToMenu: () => this.handleBackToMenu(),
      onCopyCode: () => void this.copyCode(),
      onCopyLink: () => void this.copyLink(),
    });

    this.keyboard = new KeyboardInput(this.canvas);
    this.keyboard.attachMouseLook();

    this.touchMode = isTouchDevice();
    this.ui.setTouchMode(this.touchMode);
    if (this.touchMode) {
      this.setupTouchControls();
    }

    this.setupSocketHandlers();
    this.setupResize();
    this.createOrRefreshPlayers();

    // attempt auto-rejoin from URL + stored token
    void this.tryAutoRejoinFromUrl();
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.clock.start();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xf6fbff, 0x8a8578, 1.05);
    hemi.position.set(0, 20, 0);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff2d8, 0.85);
    sun.position.set(10, 25, 10);
    sun.castShadow = false;
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight(0xd8e8ff, 0.35);
    fill.position.set(-12, 14, -8);
    this.scene.add(fill);
  }

  private setupTouchControls(): void {
    const zone = document.getElementById('joystick-zone') as HTMLElement;
    const base = document.getElementById('joystick-base') as HTMLElement;
    const knob = document.getElementById('joystick-knob') as HTMLElement;
    const lookZone = document.getElementById('look-zone') as HTMLElement;
    const runButton = document.getElementById('btn-run') as HTMLButtonElement;
    if (!zone || !base || !knob || !lookZone || !runButton) return;

    this.touch = new TouchControls({
      zone,
      base,
      knob,
      lookZone,
      runButton,
      onLookDelta: (dx, dy) => {
        this.keyboard.addLookDelta(dx, dy);
      },
    });
  }

  private setupResize(): void {
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });
  }

  private createOrRefreshPlayers(): void {
    for (const role of ['timofey', 'kabiljon'] as const) {
      if (this.players[role]) continue;
      const spawn = SPAWNS[role];
      const rig = createCharacter(role, ROLE_LABEL[role]);
      rig.baseY = 0;
      setCharacterPose(rig, spawn.position.x, spawn.position.y, spawn.position.z, spawn.yaw);
      this.scene.add(rig.group);
      this.players[role] = {
        role,
        name: ROLE_LABEL[role],
        connected: false,
        rig,
        buffer: [],
        serverX: spawn.position.x,
        serverY: spawn.position.y,
        serverZ: spawn.position.z,
        serverYaw: spawn.yaw,
        x: spawn.position.x,
        y: spawn.position.y,
        z: spawn.position.z,
        yaw: spawn.yaw,
      };
    }
  }

  private setupSocketHandlers(): void {
    this.net.setHandlers({
      onConnect: () => {
        this.ui.setConnection(true);
        // If we have room+token, rejoin on reconnect
        if (this.roomCode && this.token) {
          const name = this.ui.getName();
          this.net.setAuth(this.roomCode, this.token, name);
          void this.net.joinRoom(this.roomCode, name, this.token).then((res) => {
            this.applyJoined(res);
          }).catch(() => {
            // keep UI as-is; user can manually rejoin
            this.ui.setBanner('Переподключение... если не войдёт — зайди по коду ещё раз.');
          });
        }
      },
      onDisconnect: () => {
        this.ui.setConnection(false);
        this.ui.setBanner('Соединение потеряно. Пробуем переподключиться...');
      },
      onRoomJoined: (payload) => this.applyJoined(payload),
      onStateFull: (payload) => this.applyStateFull(payload),
      onStateTick: (payload) => this.applyTick(payload),
      onRoomPlayer: (payload) => {
        this.ui.updateFromRoomPlayer(payload);
        // Update names/connection in player views
        for (const p of payload.players) {
          const view = this.players[p.role];
          if (!view) continue;
          view.name = p.name;
          view.connected = p.connected;
          updateCharacterName(view.rig, p.name);
        }
      },
      onGameOver: (payload) => this.handleGameOver(payload),
      onError: (payload) => this.handleError(payload),
    });
  }

  private applyJoined(payload: RoomJoinedPayload): void {
    this.joined = true;
    this.myRole = payload.role;
    this.roomCode = payload.roomCode;
    this.token = payload.token;
    this.ui.setMyRole(payload.role);
    this.ui.setRoomCode(payload.roomCode);
    this.ui.clearErrors();
    this.persistSession(payload.roomCode, payload.token, payload.name);
    this.net.setAuth(payload.roomCode, payload.token, payload.name);

    // reset local yaw to spawn
    const spawn = SPAWNS[payload.role];
    this.localYaw = spawn.yaw;
    this.keyboard.setYaw(spawn.yaw);

    this.applySnapshot(payload.snapshot, true);
    this.updateScreenFromSnapshot(payload.snapshot);
  }

  private applyStateFull(payload: StateFullPayload): void {
    this.myRole = payload.yourRole;
    this.ui.setMyRole(payload.yourRole);
    this.applySnapshot(payload.snapshot, false);
    this.updateScreenFromSnapshot(payload.snapshot);
  }

  private applyTick(payload: StateTickPayload): void {
    this.latestServerTickAt = performance.now();
    // Update HUD timer/phase quickly
    if (this.lastSnapshot) {
      this.lastSnapshot = {
        ...this.lastSnapshot,
        phase: payload.phase,
        timerMsRemaining: payload.timerMsRemaining,
        countdownMs: payload.countdownMs,
        tick: payload.tick,
        players: payload.players.map((p) => {
          const prev = this.lastSnapshot?.players.find((pp) => pp.role === p.role);
          return {
            id: p.role,
            role: p.role,
            name: p.name,
            x: p.x,
            y: p.y,
            z: p.z,
            yaw: p.yaw,
            vx: p.vx,
            vz: p.vz,
            connected: p.connected,
          };
        }),
      };
      this.ui.updateFromSnapshot(this.lastSnapshot);
      this.updateScreenFromSnapshot(this.lastSnapshot);
    } else {
      // minimal snapshot
      this.lastSnapshot = {
        code: this.roomCode ?? '',
        phase: payload.phase,
        timerMsRemaining: payload.timerMsRemaining,
        countdownMs: payload.countdownMs,
        players: payload.players.map((p) => ({
          id: p.role, role: p.role, name: p.name, x: p.x, y: p.y, z: p.z, yaw: p.yaw, vx: p.vx, vz: p.vz, connected: p.connected,
        })),
        winner: null,
        winReason: null,
        tick: payload.tick,
      };
      this.ui.updateFromSnapshot(this.lastSnapshot);
      this.updateScreenFromSnapshot(this.lastSnapshot);
    }

    const now = performance.now();
    for (const p of payload.players) {
      const view = this.players[p.role];
      if (!view) continue;
      view.name = p.name;
      view.connected = p.connected;
      view.serverX = p.x;
      view.serverY = p.y;
      view.serverZ = p.z;
      view.serverYaw = p.yaw;
      updateCharacterName(view.rig, p.name);

      view.buffer.push({ t: now, x: p.x, y: p.y, z: p.z, yaw: p.yaw, vx: p.vx, vz: p.vz });
      if (view.buffer.length > 20) view.buffer.shift();
    }
  }

  private applySnapshot(snapshot: RoomSnapshot, snapCamera: boolean): void {
    this.lastSnapshot = snapshot;
    this.roomCode = snapshot.code;
    this.ui.setRoomCode(snapshot.code);
    this.ui.updateFromSnapshot(snapshot);

    const now = performance.now();
    for (const p of snapshot.players) {
      const view = this.players[p.role];
      if (!view) continue;
      view.name = p.name;
      view.connected = p.connected;
      view.serverX = p.x;
      view.serverY = p.y;
      view.serverZ = p.z;
      view.serverYaw = p.yaw;
      view.x = p.x;
      view.y = p.y;
      view.z = p.z;
      view.yaw = p.yaw;
      view.buffer = [{ t: now, x: p.x, y: p.y, z: p.z, yaw: p.yaw, vx: p.vx, vz: p.vz }];
      updateCharacterName(view.rig, p.name);
      setCharacterPose(view.rig, p.x, p.y, p.z, p.yaw);
    }

    // Ensure missing players are reset to spawns
    for (const role of ['timofey', 'kabiljon'] as const) {
      const present = snapshot.players.find((p) => p.role === role);
      if (!present) {
        const view = this.players[role]!;
        const spawn = SPAWNS[role];
        view.name = ROLE_LABEL[role];
        view.connected = false;
        view.serverX = spawn.position.x;
        view.serverY = spawn.position.y;
        view.serverZ = spawn.position.z;
        view.serverYaw = spawn.yaw;
        view.x = spawn.position.x;
        view.y = spawn.position.y;
        view.z = spawn.position.z;
        view.yaw = spawn.yaw;
        view.buffer = [];
        updateCharacterName(view.rig, view.name);
        setCharacterPose(view.rig, view.x, view.y, view.z, view.yaw);
      }
    }

    if (this.myRole) {
      const mine = this.players[this.myRole];
      if (mine) {
        this.localX = mine.serverX;
        this.localY = mine.serverY;
        this.localZ = mine.serverZ;
        // keep local yaw (player-controlled) unless first sync
        if (snapCamera) {
          this.localYaw = mine.serverYaw;
          this.keyboard.setYaw(this.localYaw);
          this.cameraFollow.resetBehind(new THREE.Vector3(mine.x, mine.y, mine.z), this.localYaw);
        }
      }
    }

    this.updateScreenFromSnapshot(snapshot);
  }

  private updateScreenFromSnapshot(snapshot: RoomSnapshot): void {
    if (snapshot.phase === 'finished') {
      // game over screen is shown via game:over event; but keep as fallback
      if (snapshot.winner && this.ui.currentScreen !== 'gameover') {
        const winnerName = snapshot.players.find((p) => p.role === snapshot.winner)?.name ?? ROLE_LABEL[snapshot.winner];
        this.ui.showGameOver({
          winner: snapshot.winner,
          winnerName,
          reason: snapshot.winReason ?? 'caught',
          snapshot,
        });
      }
      return;
    }

    if (snapshot.phase === 'waiting') {
      if (this.joined) this.ui.showScreen('waiting');
      return;
    }

    // countdown/playing/paused
    if (this.joined) this.ui.showScreen('playing');
  }

  private handleGameOver(payload: GameOverPayload): void {
    this.applySnapshot(payload.snapshot, false);
    this.ui.showGameOver(payload);
  }

  private handleError(payload: { message: string; code?: string }): void {
    // Show in the most relevant place
    if (this.ui.currentScreen === 'menu') this.ui.showMenuError(payload.message);
    else if (this.ui.currentScreen === 'waiting') this.ui.showWaitingError(payload.message);
    else if (this.ui.currentScreen === 'gameover') this.ui.showGameoverError(payload.message);
    else this.ui.setBanner(payload.message);
  }

  private async handleCreate(name: string): Promise<void> {
    try {
      this.ui.clearErrors();
      // Ensure server releases any previous room before creating a new one.
      if (this.joined) this.net.leaveRoom();
      this.net.setAuth(undefined, undefined, name);
      const res = await this.net.createRoom(name);
      this.applyJoined(res);
      this.ui.showScreen('waiting');
      this.updateUrlRoom(res.roomCode);
    } catch (err: any) {
      this.ui.showMenuError(err?.message ?? 'Не удалось создать комнату.');
    }
  }

  private async handleJoin(name: string, roomCode: string): Promise<void> {
    try {
      this.ui.clearErrors();
      const code = roomCode.trim().toUpperCase();
      if (!code) {
        this.ui.showMenuError('Введите код комнаты.');
        return;
      }
      // If switching rooms on the same socket, notify server explicitly.
      if (this.joined && this.roomCode && this.roomCode !== code) {
        this.net.leaveRoom();
      }
      const storedToken = this.loadToken(code);
      this.net.setAuth(code, storedToken ?? undefined, name);
      const res = await this.net.joinRoom(code, name, storedToken ?? undefined);
      this.applyJoined(res);
      this.ui.showScreen(res.snapshot.phase === 'waiting' ? 'waiting' : 'playing');
      this.updateUrlRoom(res.roomCode);
    } catch (err: any) {
      this.ui.showMenuError(err?.message ?? 'Не удалось войти в комнату.');
    }
  }

  private handleStart(): void {
    if (!this.joined) return;
    this.net.requestRematchOrStart();
  }

  private handleRematch(): void {
    if (!this.joined) return;
    this.net.requestRematchOrStart();
  }

  private handleBackToMenu(): void {
    // Notify server so the old room doesn't keep a ghost connected player.
    if (this.joined) {
      this.net.leaveRoom();
    }
    this.joined = false;
    this.roomCode = null;
    this.token = null;
    this.myRole = null;
    this.lastSnapshot = null;
    this.ui.setMyRole(null);
    this.ui.setBanner(null);
    this.ui.clearErrors();
    this.ui.showScreen('menu');
    this.updateUrlRoom(null);
    // keep socket connected for quick next game
  }

  private async copyCode(): Promise<void> {
    const code = this.roomCode ?? this.ui.getRoomCodeInput();
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      this.ui.setCopyFeedback('Код скопирован.');
    } catch {
      this.ui.setCopyFeedback(`Код: ${code}`);
    }
  }

  private async copyLink(): Promise<void> {
    const code = this.roomCode ?? this.ui.getRoomCodeInput();
    if (!code) return;
    const link = `${location.origin}/?room=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(link);
      this.ui.setCopyFeedback('Ссылка скопирована.');
    } catch {
      this.ui.setCopyFeedback(link);
    }
  }

  private updateUrlRoom(code: string | null): void {
    const url = new URL(location.href);
    if (code) url.searchParams.set('room', code);
    else url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  }

  private persistSession(roomCode: string, token: string, name: string): void {
    try {
      sessionStorage.setItem(`tvk:token:${roomCode.toUpperCase()}`, token);
      sessionStorage.setItem('tvk:lastRoom', roomCode.toUpperCase());
      localStorage.setItem('tvk:name', name);
    } catch {
      // ignore
    }
  }

  private loadToken(roomCode: string): string | null {
    try {
      return sessionStorage.getItem(`tvk:token:${roomCode.toUpperCase()}`);
    } catch {
      return null;
    }
  }

  private async tryAutoRejoinFromUrl(): Promise<void> {
    const params = new URLSearchParams(window.location.search);
    const room = params.get('room');
    if (!room) return;
    const code = room.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (!code) return;
    const token = this.loadToken(code);
    if (!token) {
      // just prefilled by UI
      return;
    }
    const name = this.ui.getName();
    try {
      this.net.setAuth(code, token, name);
      const res = await this.net.joinRoom(code, name, token);
      this.applyJoined(res);
      this.ui.showScreen(res.snapshot.phase === 'waiting' ? 'waiting' : 'playing');
      this.ui.setBanner('Сессия восстановлена.');
      window.setTimeout(() => {
        if (this.ui && this.lastSnapshot?.phase !== 'paused') this.ui.setBanner(null);
      }, 1500);
    } catch {
      // token invalid or room gone; user can join manually
    }
  }

  private frame(): void {
    const dt = Math.min(this.clock.getDelta(), 0.05); // clamp big dt spikes
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  private update(dt: number): void {
    const phase = this.lastSnapshot?.phase ?? 'waiting';
    const inControl = this.joined && this.myRole && (phase === 'playing' || phase === 'countdown');

    // Read local input
    const axes = this.getInputAxes();
    // Update local yaw from keyboard/mouse; touch already fed deltas
    this.localYaw = this.keyboard.getYaw();

    // Local prediction for own player
    if (inControl && this.myRole && phase === 'playing') {
      const localView = this.players[this.myRole];
      if (localView) {
        // Predict movement locally using same rules
        const moved = moveWithCollisionsLocal(this.localX, this.localZ, axes.dirX, axes.dirZ, axes.run, this.localYaw, dt);
        this.localX = moved.x;
        this.localZ = moved.z;
        localView.yaw = this.localYaw;

        // Gentle reconciliation toward server authoritative position
        const dx = localView.serverX - this.localX;
        const dz = localView.serverZ - this.localZ;
        const dist = Math.hypot(dx, dz);
        if (dist > 1.2) {
          // big desync: snap
          this.localX = localView.serverX;
          this.localZ = localView.serverZ;
        } else if (dist > 0.01) {
          // gentle correction
          const corr = 1 - Math.pow(0.001, dt); // smooth correction factor
          this.localX += dx * clamp(corr, 0, 0.25);
          this.localZ += dz * clamp(corr, 0, 0.25);
        }

        localView.x = this.localX;
        localView.y = localView.serverY;
        localView.z = this.localZ;
      }
    } else if (inControl && this.myRole && phase === 'countdown') {
      // allow looking around during countdown
      const localView = this.players[this.myRole];
      if (localView) {
        localView.yaw = this.localYaw;
        // keep position at server
        this.localX = localView.serverX;
        this.localZ = localView.serverZ;
        localView.x = localView.serverX;
        localView.z = localView.serverZ;
      }
    } else if (this.myRole) {
      // not in control: follow server
      const localView = this.players[this.myRole];
      if (localView) {
        this.localX = localView.serverX;
        this.localZ = localView.serverZ;
        localView.x = localView.serverX;
        localView.z = localView.serverZ;
      }
    }

    // Remote interpolation
    this.updateRemotePlayers(dt);

    // Send input
    this.sendAccum += dt;
    if (this.sendAccum >= this.sendInterval) {
      this.sendAccum = 0;
      this.sendInputIfNeeded(axes, phase);
    }

    // Update camera
    this.updateCamera(dt);

    // Animate characters
    this.animatePlayers(dt, phase);

    // Visual: show exit trigger softly? (already in map)
    void EXIT_TRIGGER;
    void CATCH_DIST;
  }

  private getInputAxes(): { dirX: number; dirZ: number; run: boolean } {
    const kb = this.keyboard.getAxes();
    if (this.touchMode && this.touch) {
      const t = this.touch.getAxes();
      // Combine: touch takes priority if active, else keyboard
      if (this.touch.isActive() || (t.dirX !== 0 || t.dirZ !== 0 || t.run)) {
        // also allow keyboard run
        return { dirX: t.dirX, dirZ: t.dirZ, run: t.run || kb.run };
      }
    }
    return kb;
  }

  private sendInputIfNeeded(axes: { dirX: number; dirZ: number; run: boolean }, phase: string): void {
    if (!this.joined || !this.myRole) return;
    if (phase !== 'playing' && phase !== 'countdown') return;
    // During countdown we can still send yaw updates (no movement matters since server ignores? it clamps input but phase blocks movement)
    // Server only integrates during playing; but sending is harmless.

    this.seq += 1;
    this.net.sendInput({
      seq: this.seq,
      dirX: clamp(axes.dirX, -1, 1),
      dirZ: clamp(axes.dirZ, -1, 1),
      run: Boolean(axes.run && phase === 'playing'),
      yaw: this.localYaw,
    });
  }

  private updateRemotePlayers(_dt: number): void {
    const renderTime = performance.now() - 120; // interpolation buffer
    for (const role of ['timofey', 'kabiljon'] as const) {
      if (role === this.myRole) continue;
      const view = this.players[role];
      if (!view) continue;
      const buf = view.buffer;
      if (buf.length === 0) {
        // fall back to server pos
        view.x = view.serverX;
        view.y = view.serverY;
        view.z = view.serverZ;
        view.yaw = view.serverYaw;
        continue;
      }
      if (buf.length === 1) {
        const s = buf[0];
        view.x = s.x; view.y = s.y; view.z = s.z; view.yaw = s.yaw;
        continue;
      }

      // Find two samples around renderTime
      let a = buf[0];
      let b = buf[buf.length - 1];
      for (let i = 0; i < buf.length - 1; i++) {
        if (buf[i].t <= renderTime && buf[i + 1].t >= renderTime) {
          a = buf[i];
          b = buf[i + 1];
          break;
        }
      }

      // If renderTime is after latest, extrapolate a tiny bit toward latest
      if (renderTime > b.t) {
        const dtSec = Math.min(0.1, (renderTime - b.t) / 1000);
        view.x = b.x + b.vx * dtSec;
        view.y = b.y;
        view.z = b.z + b.vz * dtSec;
        view.yaw = b.yaw;
        continue;
      }
      if (renderTime < a.t) {
        view.x = a.x; view.y = a.y; view.z = a.z; view.yaw = a.yaw;
        continue;
      }

      const span = b.t - a.t;
      const t = span > 0 ? clamp((renderTime - a.t) / span, 0, 1) : 1;
      view.x = lerp(a.x, b.x, t);
      view.y = lerp(a.y, b.y, t);
      view.z = lerp(a.z, b.z, t);
      view.yaw = lerpAngle(a.yaw, b.yaw, t);
    }
  }

  private updateCamera(dt: number): void {
    const targetRole = this.myRole ?? 'timofey';
    const target = this.players[targetRole];
    if (!target) return;

    // Camera looks in local yaw direction
    const yaw = this.myRole ? this.localYaw : target.yaw;
    const pitch = this.keyboard.getPitch();
    const targetPos = new THREE.Vector3(target.x, target.y, target.z);
    this.cameraFollow.update(targetPos, yaw, pitch, dt);
  }

  private animatePlayers(dt: number, phase: string): void {
    const winner = this.lastSnapshot?.winner ?? null;
    for (const role of ['timofey', 'kabiljon'] as const) {
      const view = this.players[role];
      if (!view) continue;

      // Smooth displayed position a bit more for remote? already interpolated.
      setCharacterPose(view.rig, view.x, view.y, view.z, view.yaw);

      // Speed estimate for animation
      let speed = 0;
      if (role === this.myRole && phase === 'playing') {
        const axes = this.getInputAxes();
        const moving = Math.abs(axes.dirX) > 0.01 || Math.abs(axes.dirZ) > 0.01;
        speed = moving ? (axes.run ? RUN_SPEED : WALK_SPEED) : 0;
      } else {
        const vx = view.buffer.length > 0 ? view.buffer[view.buffer.length - 1].vx : 0;
        const vz = view.buffer.length > 0 ? view.buffer[view.buffer.length - 1].vz : 0;
        speed = Math.hypot(vx, vz);
      }

      const isWinner = Boolean(winner && winner === role && phase === 'finished');
      const isLoser = Boolean(winner && winner !== role && phase === 'finished');
      animateCharacter(view.rig, dt, speed, isWinner, isLoser);
    }
  }
}
