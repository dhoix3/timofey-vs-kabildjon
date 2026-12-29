import { io, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  ErrorPayload,
  GameOverPayload,
  MoveInput,
  RoomJoinedPayload,
  RoomPlayerPayload,
  ServerToClientEvents,
  StateFullPayload,
  StateTickPayload,
} from '@shared/protocol';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface SocketClientHandlers {
  onConnect?: () => void;
  onDisconnect?: (reason: string) => void;
  onRoomJoined?: (payload: RoomJoinedPayload) => void;
  onStateFull?: (payload: StateFullPayload) => void;
  onStateTick?: (payload: StateTickPayload) => void;
  onRoomPlayer?: (payload: RoomPlayerPayload) => void;
  onGameOver?: (payload: GameOverPayload) => void;
  onError?: (payload: ErrorPayload) => void;
  onPong?: (payload: { t: number; serverTime: number }) => void;
}

export class SocketClient {
  readonly socket: GameSocket;
  private handlers: SocketClientHandlers = {};

  constructor() {
    this.socket = io({
      autoConnect: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 3000,
      timeout: 10000,
    });

    this.socket.on('connect', () => this.handlers.onConnect?.());
    this.socket.on('disconnect', (reason) => this.handlers.onDisconnect?.(reason));
    this.socket.on('room:joined', (p) => this.handlers.onRoomJoined?.(p));
    this.socket.on('state:full', (p) => this.handlers.onStateFull?.(p));
    this.socket.on('state:tick', (p) => this.handlers.onStateTick?.(p));
    this.socket.on('room:player', (p) => this.handlers.onRoomPlayer?.(p));
    this.socket.on('game:over', (p) => this.handlers.onGameOver?.(p));
    this.socket.on('error:msg', (p) => this.handlers.onError?.(p));
    this.socket.on('pong:rtt', (p) => this.handlers.onPong?.(p));
  }

  setHandlers(handlers: SocketClientHandlers): void {
    this.handlers = handlers;
  }

  isConnected(): boolean {
    return this.socket.connected;
  }

  connect(): void {
    if (!this.socket.connected) this.socket.connect();
  }

  setAuth(roomCode?: string, token?: string, name?: string): void {
    this.socket.auth = { roomCode, token, name };
  }

  createRoom(name: string): Promise<RoomJoinedPayload> {
    return new Promise((resolve, reject) => {
      this.socket.emit('room:create', { name }, (res: RoomJoinedPayload | ErrorPayload) => {
        if ('ok' in res && res.ok) resolve(res);
        else reject(res as ErrorPayload);
      });
    });
  }

  joinRoom(roomCode: string, name: string, token?: string): Promise<RoomJoinedPayload> {
    return new Promise((resolve, reject) => {
      this.socket.emit('room:join', { roomCode, name, token }, (res: RoomJoinedPayload | ErrorPayload) => {
        if ('ok' in res && res.ok) resolve(res);
        else reject(res as ErrorPayload);
      });
    });
  }

  sendInput(input: MoveInput): void {
    this.socket.emit('input:move', input);
  }

  requestRematchOrStart(): void {
    this.socket.emit('game:rematch');
  }

  leaveRoom(): void {
    this.socket.emit('room:leave');
  }

  ping(): void {
    this.socket.emit('ping:rtt', { t: Date.now() });
  }
}
