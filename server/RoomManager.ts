import { MAX_ROOMS } from '../shared/constants.js';
import { isValidRoomCode, makeRoomCode, makeToken, normalizeRoomCode } from './validation.js';
import { Match } from './Match.js';

export class RoomManager {
  private rooms = new Map<string, Match>();

  createRoom(): Match {
    this.cleanupEmpty();
    if (this.rooms.size >= MAX_ROOMS) {
      // remove oldest finished room
      for (const [code, room] of this.rooms) {
        if (room.isFinished() || room.isEmpty()) {
          this.rooms.delete(code);
          break;
        }
      }
    }
    let code = makeRoomCode();
    let guard = 0;
    while (this.rooms.has(code) && guard < 5000) {
      code = makeRoomCode();
      guard++;
    }
    if (this.rooms.has(code)) {
      throw new Error('Не удалось создать комнату, попробуйте ещё раз.');
    }
    const room = new Match(code);
    this.rooms.set(code, room);
    return room;
  }

  getRoom(rawCode: string): Match | undefined {
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) return undefined;
    return this.rooms.get(code);
  }

  hasRoom(code: string): boolean {
    return this.rooms.has(code);
  }

  generateToken(): string {
    return makeToken();
  }

  deleteRoom(code: string): void {
    this.rooms.delete(code);
  }

  cleanupEmpty(): void {
    for (const [code, room] of this.rooms) {
      if (room.shouldDispose()) {
        this.rooms.delete(code);
      }
    }
  }

  roomCount(): number {
    return this.rooms.size;
  }

  listCodes(): string[] {
    return [...this.rooms.keys()];
  }
}
