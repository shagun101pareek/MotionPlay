import { randomBytes } from 'node:crypto';
import { customAlphabet } from 'nanoid';
import {
  DEFAULT_CONTROLLER_GRACE_MS,
  DEFAULT_HOST_GRACE_MS,
  DEFAULT_ROOM_TTL_MS,
  ROOM_ID_ALPHABET,
  ROOM_ID_LENGTH,
  slotsForMode,
} from '@motionplay/shared';
import type { ClientRole, ControllerSlot, Difficulty, GameId, PlayMode, RoomStatus } from '@motionplay/shared';
import type {
  ClaimResult,
  ControllerSeat,
  ReleaseReason,
  ReleaseResult,
  Room,
  RoomStore,
  StampChannel,
} from './roomTypes.js';
import { slotOfSocket } from './roomTypes.js';

const createRoomId = customAlphabet(ROOM_ID_ALPHABET, ROOM_ID_LENGTH);

export interface RoomManagerOptions {
  ttlMs?: number;
  hostGraceMs?: number;
  controllerGraceMs?: number;
  maxRooms?: number;
  now?: () => number;
  createId?: () => string;
  createToken?: () => string;
}

function emptySeat(): ControllerSeat {
  return {
    socketId: null,
    token: null,
    leftAt: null,
    lastInputTimestamp: 0,
    lastGestureTimestamp: 0,
    lastButtonTimestamp: 0,
  };
}

/**
 * Process-local room store. Socket handlers depend on {@link RoomStore}, so a
 * Redis implementation can replace this class without changing the event flow.
 *
 * Every controller seat is independent: its own socket, token, reconnect grace and
 * input timestamps. Player 2 can never be rejected (or overwritten) because of
 * Player 1's state, and vice versa.
 */
export class InMemoryRoomManager implements RoomStore {
  private readonly rooms = new Map<string, Room>();
  private readonly ttlMs: number;
  private readonly hostGraceMs: number;
  private readonly controllerGraceMs: number;
  private readonly maxRooms: number;
  private readonly now: () => number;
  private readonly createId: () => string;
  private readonly createToken: () => string;

  constructor(options: RoomManagerOptions = {}) {
    this.ttlMs = options.ttlMs ?? DEFAULT_ROOM_TTL_MS;
    this.hostGraceMs = options.hostGraceMs ?? DEFAULT_HOST_GRACE_MS;
    this.controllerGraceMs = options.controllerGraceMs ?? DEFAULT_CONTROLLER_GRACE_MS;
    this.maxRooms = options.maxRooms ?? 500;
    this.now = options.now ?? Date.now;
    this.createId = options.createId ?? createRoomId;
    this.createToken = options.createToken ?? (() => randomBytes(16).toString('hex'));
  }

  create(
    hostSocketId: string,
    options: { gameId: GameId; mode?: PlayMode; difficulty?: Difficulty },
  ): Room | null {
    if (this.rooms.size >= this.maxRooms) return null;
    if (!options.gameId) return null;
    const id = this.allocateId();
    if (!id) return null;
    const now = this.now();
    const room: Room = {
      id,
      hostSocketId,
      hostToken: this.createToken(),
      hostLeftAt: null,
      controllers: { 1: emptySeat(), 2: emptySeat() },
      status: 'waiting',
      gameId: options.gameId,
      mode: options.mode ?? 'single',
      difficulty: options.difficulty ?? 'medium',
      createdAt: now,
      lastActivityAt: now,
      expiresAt: now + this.ttlMs,
    };
    this.rooms.set(id, room);
    return room;
  }

  get(roomId: string): Room | undefined {
    return this.rooms.get(roomId);
  }

  delete(roomId: string): Room | undefined {
    const room = this.rooms.get(roomId);
    this.rooms.delete(roomId);
    return room;
  }

  claimHost(
    roomId: string,
    socketId: string,
    token: string | undefined,
    previousAlive: boolean,
    now = this.now(),
  ): ClaimResult {
    const room = this.live(roomId, now);
    if ('ok' in room) return room;

    if (room.hostSocketId === socketId) {
      room.hostLeftAt = null;
      this.touch(room, now);
      return { ok: true, room, sessionToken: room.hostToken, replacedSocketId: null, reconnected: false, slot: null };
    }
    if (token && token === room.hostToken) {
      const replacedSocketId = room.hostSocketId && room.hostSocketId !== socketId ? room.hostSocketId : null;
      room.hostSocketId = socketId;
      room.hostLeftAt = null;
      this.touch(room, now);
      return { ok: true, room, sessionToken: room.hostToken, replacedSocketId, reconnected: true, slot: null };
    }
    if (room.hostSocketId) {
      return {
        ok: false,
        code: 'HOST_TAKEN',
        message: previousAlive
          ? 'This room already has a game display.'
          : 'The game display is reconnecting. Wait a moment and try again.',
      };
    }
    if (room.hostLeftAt !== null && now - room.hostLeftAt < this.hostGraceMs) {
      return { ok: false, code: 'HOST_TAKEN', message: 'The game display is reconnecting. Wait a moment and try again.' };
    }
    room.hostSocketId = socketId;
    room.hostToken = this.createToken();
    room.hostLeftAt = null;
    this.touch(room, now);
    return { ok: true, room, sessionToken: room.hostToken, replacedSocketId: null, reconnected: false, slot: null };
  }

  claimController(
    roomId: string,
    socketId: string,
    token: string | undefined,
    previousAlive: boolean,
    now = this.now(),
    slot: ControllerSlot = 1,
  ): ClaimResult {
    const room = this.live(roomId, now);
    if ('ok' in room) return room;

    if (!slotsForMode(room.mode).includes(slot)) {
      return {
        ok: false,
        code: 'ROOM_FULL',
        message: 'This is a one-player match. Ask the laptop to start a 2-player game to join as Player 2.',
      };
    }

    // A phone already seated in the other slot cannot take a second seat.
    const otherSlot: ControllerSlot = slot === 1 ? 2 : 1;
    if (room.controllers[otherSlot].socketId === socketId) {
      return {
        ok: false,
        code: 'CONTROLLER_TAKEN',
        message: `This phone is already Player ${otherSlot}.`,
      };
    }

    const seat = room.controllers[slot];
    if (seat.socketId === socketId) {
      seat.leftAt = null;
      if (!seat.token) seat.token = this.createToken();
      this.touch(room, now);
      return { ok: true, room, sessionToken: seat.token, replacedSocketId: null, reconnected: false, slot };
    }

    if (token && seat.token && token === seat.token) {
      const replacedSocketId = seat.socketId && seat.socketId !== socketId ? seat.socketId : null;
      seat.socketId = socketId;
      seat.leftAt = null;
      // A reloaded phone restarts its sequence/timestamp space.
      seat.lastInputTimestamp = 0;
      seat.lastGestureTimestamp = 0;
      seat.lastButtonTimestamp = 0;
      this.touch(room, now);
      return { ok: true, room, sessionToken: seat.token, replacedSocketId, reconnected: true, slot };
    }

    if (seat.socketId) {
      return {
        ok: false,
        code: 'CONTROLLER_TAKEN',
        message: previousAlive
          ? `Another phone is already Player ${slot}.`
          : `Player ${slot}'s phone is reconnecting. Wait a moment and try again.`,
      };
    }
    if (seat.leftAt !== null && now - seat.leftAt < this.controllerGraceMs) {
      return {
        ok: false,
        code: 'CONTROLLER_TAKEN',
        message: `Player ${slot}'s phone is reconnecting. Wait a moment and try again.`,
      };
    }

    const sessionToken = this.createToken();
    room.controllers[slot] = { ...emptySeat(), socketId, token: sessionToken };
    this.touch(room, now);
    return { ok: true, room, sessionToken, replacedSocketId: null, reconnected: false, slot };
  }

  release(roomId: string, role: ClientRole, socketId: string, reason: ReleaseReason, now = this.now()): ReleaseResult {
    const room = this.rooms.get(roomId);
    if (!room) return { room: undefined, vacated: false, slot: null };

    if (role === 'host') {
      if (room.hostSocketId !== socketId) return { room, vacated: false, slot: null };
      room.hostSocketId = null;
      room.hostLeftAt = reason === 'disconnect' ? now : null;
      if (reason === 'leave') room.hostToken = this.createToken();
      return { room, vacated: true, slot: null };
    }

    const slot = slotOfSocket(room, socketId);
    if (!slot) return { room, vacated: false, slot: null };
    const seat = room.controllers[slot];
    seat.socketId = null;
    seat.leftAt = reason === 'disconnect' ? now : null;
    if (reason === 'leave') seat.token = null;
    return { room, vacated: true, slot };
  }

  setStatus(roomId: string, status: RoomStatus, now = this.now()): Room | undefined {
    const room = this.rooms.get(roomId);
    if (!room || this.isExpired(room, now)) return undefined;
    room.status = status;
    this.touch(room, now);
    return room;
  }

  recordInput(roomId: string, slot: ControllerSlot, timestamp: number, now = this.now()): boolean {
    return this.recordStamp(roomId, slot, 'lastInputTimestamp', timestamp, now);
  }

  recordGesture(roomId: string, slot: ControllerSlot, timestamp: number, now = this.now()): boolean {
    return this.recordStamp(roomId, slot, 'lastGestureTimestamp', timestamp, now);
  }

  recordButton(roomId: string, slot: ControllerSlot, timestamp: number, now = this.now()): boolean {
    return this.recordStamp(roomId, slot, 'lastButtonTimestamp', timestamp, now);
  }

  private recordStamp(roomId: string, slot: ControllerSlot, field: StampChannel, timestamp: number, now: number): boolean {
    const room = this.rooms.get(roomId);
    if (!room || this.isExpired(room, now)) return false;
    const seat = room.controllers[slot];
    // Per-seat ordering: two phones have unrelated clocks, so they must never share a monotonic gate.
    if (timestamp < seat[field]) return false;
    seat[field] = timestamp;
    this.touch(room, now);
    return true;
  }

  isExpired(room: Room, now = this.now()): boolean {
    return now >= room.expiresAt;
  }

  sweep(now = this.now()): Room[] {
    const expired: Room[] = [];
    for (const room of this.rooms.values()) {
      const hostAbandoned =
        room.hostSocketId === null && room.hostLeftAt !== null && now - room.hostLeftAt > this.hostGraceMs;
      if (this.isExpired(room, now) || hostAbandoned) {
        expired.push(room);
        this.rooms.delete(room.id);
      }
    }
    return expired;
  }

  count(): number {
    return this.rooms.size;
  }

  private live(roomId: string, now: number): Room | { ok: false; code: 'ROOM_NOT_FOUND' | 'ROOM_EXPIRED'; message: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, code: 'ROOM_NOT_FOUND', message: 'This room does not exist.' };
    if (this.isExpired(room, now)) {
      this.rooms.delete(room.id);
      return { ok: false, code: 'ROOM_EXPIRED', message: 'This room has expired. Start a new game from the laptop.' };
    }
    return room;
  }

  private touch(room: Room, now: number): void {
    room.lastActivityAt = now;
    room.expiresAt = now + this.ttlMs;
  }

  private allocateId(): string | null {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const id = this.createId();
      if (!this.rooms.has(id)) return id;
    }
    return null;
  }
}
