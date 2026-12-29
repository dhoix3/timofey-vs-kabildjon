import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { TICK_MS } from '../shared/constants.js';
import type {
  ClientToServerEvents,
  ErrorPayload,
  InterServerEvents,
  RoomCreatePayload,
  RoomJoinPayload,
  ServerToClientEvents,
  SocketData,
} from '../shared/protocol.js';
import { Match } from './Match.js';
import { RoomManager } from './RoomManager.js';
import { isValidRoomCode, normalizeRoomCode, sanitizeMoveInput, sanitizeName } from './validation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_CLIENT = path.resolve(ROOT, 'dist/client');
const PORT = Number(process.env.PORT ?? 3000);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));

app.get('/health', (_req, res) => {
  res.json({ ok: true, rooms: roomManager.roomCount() });
});

app.use(express.static(DIST_CLIENT));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/socket.io')) return next();
  res.sendFile(path.join(DIST_CLIENT, 'index.html'), (err) => {
    if (err) next();
  });
});

const httpServer = createServer(app);

const io = new Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>(httpServer, {
  cors: {
    origin: true,
    methods: ['GET', 'POST'],
  },
  pingInterval: 10000,
  pingTimeout: 20000,
});

const roomManager = new RoomManager();

function sendError(socket: { emit: (ev: 'error:msg', payload: ErrorPayload) => void }, message: string, code?: string): void {
  socket.emit('error:msg', { message, code });
}

function getRoomForSocket(socket: { data: SocketData }): Match | undefined {
  const code = socket.data.roomCode;
  if (!code) return undefined;
  return roomManager.getRoom(code);
}

function joinSocketToRoom(socket: any, match: Match, role: 'timofey' | 'kabiljon', token: string, name: string): void {
  socket.data.roomCode = match.code;
  socket.data.role = role;
  socket.data.token = token;
  socket.data.name = name;
  socket.join(match.code);
}

function detachSocketFromRoom(
  socket: { id: string; data: SocketData; leave: (room: string) => void },
  targetRoomCode?: string,
): void {
  const roomCode = socket.data.roomCode;
  if (!roomCode) return;
  if (targetRoomCode && roomCode !== targetRoomCode) return;

  const match = roomManager.getRoom(roomCode);
  socket.leave(roomCode);
  socket.data.roomCode = undefined;
  socket.data.role = undefined;
  socket.data.token = undefined;

  if (!match) return;
  const player = match.getPlayerBySocketId(socket.id);
  if (!player) return;
  match.markDisconnected(socket.id);
  io.to(match.code).emit('room:player', match.toRoomPlayerPayload());
  io.to(match.code).emit('state:tick', match.toTickPayload());
  for (const [, s] of io.sockets.sockets) {
    const data = s.data as SocketData;
    if (data.roomCode === match.code && data.role) {
      s.emit('state:full', match.toStateFull(data.role));
    }
  }
}

function emitRoomState(match: Match): void {
  io.to(match.code).emit('room:player', match.toRoomPlayerPayload());
  io.to(match.code).emit('state:tick', match.toTickPayload());
}

io.on('connection', (socket) => {
  // Attempt resume from handshake auth
  const auth = (socket.handshake.auth ?? {}) as { roomCode?: unknown; token?: unknown; name?: unknown };
  const authRoomCode = normalizeRoomCode(auth.roomCode);
  const authToken = typeof auth.token === 'string' ? auth.token : '';
  const authName = sanitizeName(auth.name);

  if (authRoomCode && authToken && isValidRoomCode(authRoomCode)) {
    const match = roomManager.getRoom(authRoomCode);
    if (match) {
      const player = match.getPlayerByToken(authToken);
      if (player) {
        if (authName && authName !== 'Игрок') player.name = authName;
        joinSocketToRoom(socket, match, player.role, player.token, player.name);
        match.attachSocket(player.role, socket.id);
        match.resumeIfBothConnected();
        socket.emit('room:joined', match.toJoinedPayload(player.role, player.token));
        socket.emit('state:full', match.toStateFull(player.role));
        io.to(match.code).emit('room:player', match.toRoomPlayerPayload());
        io.to(match.code).emit('state:tick', match.toTickPayload());
      }
    }
  }

  socket.on('room:create', (payload: RoomCreatePayload, ack) => {
    try {
      // Leave previous room cleanly when switching/creating from an active socket.
      detachSocketFromRoom(socket);

      const name = sanitizeName(payload?.name);
      const match = roomManager.createRoom();
      const token = roomManager.generateToken();
      const result = match.createJoin(name, token, socket.id);
      if (!result.ok) {
        roomManager.deleteRoom(match.code);
        const err = { message: result.message, code: result.code };
        if (typeof ack === 'function') ack(err);
        sendError(socket, result.message, result.code);
        return;
      }
      joinSocketToRoom(socket, match, result.role, result.token, name);
      const joined = match.toJoinedPayload(result.role, result.token);
      if (typeof ack === 'function') ack(joined);
      socket.emit('room:joined', joined);
      socket.emit('state:full', match.toStateFull(result.role));
      io.to(match.code).emit('room:player', match.toRoomPlayerPayload());
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Не удалось создать комнату.';
      if (typeof ack === 'function') ack({ message, code: 'CREATE_FAILED' });
      sendError(socket, message, 'CREATE_FAILED');
    }
  });

  socket.on('room:join', (payload: RoomJoinPayload, ack) => {
    try {
      const name = sanitizeName(payload?.name);
      const roomCode = normalizeRoomCode(payload?.roomCode);
      const token = typeof payload?.token === 'string' && payload.token ? payload.token : undefined;

      if (!isValidRoomCode(roomCode)) {
        const err = { message: 'Неверный код комнаты.', code: 'BAD_CODE' };
        if (typeof ack === 'function') ack(err);
        sendError(socket, err.message, err.code);
        return;
      }

      const match = roomManager.getRoom(roomCode);
      if (!match) {
        const err = { message: 'Комната не найдена. Проверьте код.', code: 'ROOM_NOT_FOUND' };
        if (typeof ack === 'function') ack(err);
        sendError(socket, err.message, err.code);
        return;
      }

      // Leave previous room when switching rooms/sockets. Skip only when rejoining the same room.
      if (socket.data.roomCode && socket.data.roomCode !== match.code) {
        detachSocketFromRoom(socket);
      }

      // Reconnect: if token belongs to a player in room, allow regardless of occupancy
      let effectiveToken = token;
      const existingByToken = token ? match.getPlayerByToken(token) : undefined;
      if (!existingByToken) {
        // New player joining as kabiljon needs a fresh token
        if (!match.hasRole('kabiljon')) {
          effectiveToken = roomManager.generateToken();
        } else if (!token) {
          const err = { message: 'В комнате уже два игрока.', code: 'ROOM_FULL' };
          if (typeof ack === 'function') ack(err);
          sendError(socket, err.message, err.code);
          return;
        }
      }

      const result = match.join(name, effectiveToken, socket.id);
      if (!result.ok) {
        const err = { message: result.message, code: result.code };
        if (typeof ack === 'function') ack(err);
        sendError(socket, result.message, result.code);
        return;
      }

      // If this was a reconnect and phase is paused with both connected, start rejoin countdown
      match.resumeIfBothConnected();

      joinSocketToRoom(socket, match, result.role, result.token, result.playerName);
      const joined = match.toJoinedPayload(result.role, result.token);
      if (typeof ack === 'function') ack(joined);
      socket.emit('room:joined', joined);
      socket.emit('state:full', match.toStateFull(result.role));
      io.to(match.code).emit('room:player', match.toRoomPlayerPayload());
      io.to(match.code).emit('state:tick', match.toTickPayload());
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Не удалось войти в комнату.';
      if (typeof ack === 'function') ack({ message, code: 'JOIN_FAILED' });
      sendError(socket, message, 'JOIN_FAILED');
    }
  });

  socket.on('input:move', (payload) => {
    const match = getRoomForSocket(socket);
    if (!match) return;
    const role = socket.data.role;
    if (!role) return;
    const player = match.getPlayer(role);
    if (!player) return;
    // Only accept input from the socket that owns the role
    if (player.socketId !== socket.id) return;
    const input = sanitizeMoveInput(payload);
    if (!input) return;
    // Never accept position/win from client; only input intent.
    match.setInput(role, input);
  });

  socket.on('room:leave', () => {
    detachSocketFromRoom(socket);
  });

  socket.on('game:rematch', () => {
    const match = getRoomForSocket(socket);
    if (!match) return;
    const role = socket.data.role;
    if (!role) return;
    // Treat as start when waiting, or rematch when finished/paused+both connected
    if (match.phase === 'waiting') {
      const started = match.requestStart(role);
      if (started) {
        io.to(match.code).emit('room:player', match.toRoomPlayerPayload());
        io.to(match.code).emit('state:tick', match.toTickPayload());
      }
      return;
    }
    if (match.phase === 'finished' || (match.phase === 'paused' && match.bothConnected())) {
      const ok = match.requestRematch(role);
      if (ok) {
        io.to(match.code).emit('room:player', match.toRoomPlayerPayload());
        // send each player their own full state (includes yourRole)
        for (const [, s] of io.sockets.sockets) {
          const data = s.data as SocketData;
          if (data.roomCode === match.code && data.role) {
            s.emit('state:full', match.toStateFull(data.role));
          }
        }
        io.to(match.code).emit('state:tick', match.toTickPayload());
      }
    }
  });

  socket.on('ping:rtt', (payload) => {
    const t = typeof payload?.t === 'number' ? payload.t : Date.now();
    socket.emit('pong:rtt', { t, serverTime: Date.now() });
  });

  // Explicitly ignore any client "win" style event names by not registering them.
  // (Socket.IO will just ignore unhandled events.)

  socket.on('disconnect', () => {
    const match = getRoomForSocket(socket);
    if (!match) return;
    const player = match.markDisconnected(socket.id);
    if (!player) return;
    io.to(match.code).emit('room:player', match.toRoomPlayerPayload());
    io.to(match.code).emit('state:tick', match.toTickPayload());
  });
});

// Authoritative fixed tick loop
setInterval(() => {
  const now = Date.now();
  for (const code of roomManager.listCodes()) {
    const match = roomManager.getRoom(code);
    if (!match) continue;

    match.resumeIfBothConnected();

    const gameOver = match.step(TICK_MS, now);
    if (gameOver) {
      io.to(match.code).emit('game:over', gameOver);
      io.to(match.code).emit('room:player', match.toRoomPlayerPayload());
      io.to(match.code).emit('state:tick', match.toTickPayload());
    } else {
      // Only broadcast ticks for active/waiting rooms with players
      if (match.playerCount() > 0) {
        io.to(match.code).emit('state:tick', match.toTickPayload());
      }
    }

    if (match.shouldDispose()) {
      roomManager.deleteRoom(code);
    }
  }
  roomManager.cleanupEmpty();
}, TICK_MS);

function getLanUrls(port: number): string[] {
  const nets = os.networkInterfaces();
  const urls: string[] = [];
  for (const name of Object.keys(nets)) {
    const addrs = nets[name] ?? [];
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        urls.push(`http://${addr.address}:${port}`);
      }
    }
  }
  return urls;
}

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('========================================');
  console.log('  Тимофей vs Кабилджон — сервер запущен');
  console.log('========================================');
  console.log(`  Локально:  http://localhost:${PORT}`);
  const lan = getLanUrls(PORT);
  if (lan.length > 0) {
    console.log('  В локальной сети (открой с другого устройства):');
    for (const url of lan) console.log(`    ${url}`);
  } else {
    console.log('  LAN IP не найден (проверь подключение к сети).');
  }
  console.log('  Если с телефона не открывается — разреши порт в брандмауэре Windows.');
  console.log('========================================');
  console.log('');
});
