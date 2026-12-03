import type {
  ClientRole,
  ControllerSeats,
  ControllerSlot,
  Difficulty,
  GameId,
  PlayMode,
  RoomErrorCode,
  RoomStatus,
} from '@motionplay/shared';

/** One controller seat. Each phone owns exactly one seat, identified by its own token. */
export interface ControllerSeat {
  socketId: string | null;
  token: string | null;
  leftAt: number | null;
  lastInputTimestamp: number;
  lastGestureTimestamp: number;
  lastButtonTimestamp: number;
}

export interface Room {
  id: string;
  hostSocketId: string | null;
  hostToken: string;
  hostLeftAt: number | null;
  /** Seat 2 exists in every room but only versus rooms accept a phone there. */
  controllers: Record<ControllerSlot, ControllerSeat>;
  status: RoomStatus;
  gameId: GameId;
  mode: PlayMode;
  difficulty: Difficulty;
  createdAt: number;
  lastActivityAt: number;
  expiresAt: number;
}

export type ReleaseReason = 'disconnect' | 'leave';

export interface ClaimSuccess {
  ok: true;
  room: Room;
  sessionToken: string;
  replacedSocketId: string | null;
  reconnected: boolean;
  slot: ControllerSlot | null;
}

export interface ClaimFailure {
  ok: false;
  code: RoomErrorCode;
  message: string;
}

export type ClaimResult = ClaimSuccess | ClaimFailure;

export interface ReleaseResult {
  room: Room | undefined;
  vacated: boolean;
  slot: ControllerSlot | null;
}

export type StampChannel = 'lastInputTimestamp' | 'lastGestureTimestamp' | 'lastButtonTimestamp';

export interface RoomStore {
  create(hostSocketId: string, options: { gameId: GameId; mode?: PlayMode; difficulty?: Difficulty }): Room | null;
  get(roomId: string): Room | undefined;
  delete(roomId: string): Room | undefined;
  claimHost(roomId: string, socketId: string, token: string | undefined, previousAlive: boolean, now?: number): ClaimResult;
  claimController(
    roomId: string,
    socketId: string,
    token: string | undefined,
    previousAlive: boolean,
    now?: number,
    slot?: ControllerSlot,
  ): ClaimResult;
  release(roomId: string, role: ClientRole, socketId: string, reason: ReleaseReason, now?: number): ReleaseResult;
  setStatus(roomId: string, status: RoomStatus, now?: number): Room | undefined;
  recordInput(roomId: string, slot: ControllerSlot, timestamp: number, now?: number): boolean;
  recordGesture(roomId: string, slot: ControllerSlot, timestamp: number, now?: number): boolean;
  recordButton(roomId: string, slot: ControllerSlot, timestamp: number, now?: number): boolean;
  isExpired(room: Room, now?: number): boolean;
  sweep(now?: number): Room[];
  count(): number;
}

export function seatsOf(room: Room): ControllerSeats {
  return {
    1: Boolean(room.controllers[1].socketId),
    2: Boolean(room.controllers[2].socketId),
  };
}

export function slotOfSocket(room: Room, socketId: string): ControllerSlot | null {
  if (room.controllers[1].socketId === socketId) return 1;
  if (room.controllers[2].socketId === socketId) return 2;
  return null;
}
