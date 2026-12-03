import type { ClientRole, ControllerSlot, Difficulty, GameId, PlayMode } from '@motionplay/shared';

const ACTIVE_HOST_ROOM = 'motionplay:host-room';
const AUTOSTART = 'motionplay:autostart';

function storage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Controller tokens are per seat, so one browser testing both seats never reuses P1's token for P2. */
function tokenKey(role: ClientRole, roomId: string, slot: ControllerSlot = 1): string {
  return role === 'controller' && slot === 2 ? `motionplay:${role}:${roomId}:p2` : `motionplay:${role}:${roomId}`;
}

export function readToken(role: ClientRole, roomId: string, slot: ControllerSlot = 1): string | undefined {
  return storage()?.getItem(tokenKey(role, roomId, slot)) ?? undefined;
}

export function writeToken(role: ClientRole, roomId: string, token: string, slot: ControllerSlot = 1): void {
  storage()?.setItem(tokenKey(role, roomId, slot), token);
}

export function clearToken(role: ClientRole, roomId: string, slot: ControllerSlot = 1): void {
  storage()?.removeItem(tokenKey(role, roomId, slot));
}

export interface HostRoomRecord {
  roomId: string;
  sessionToken: string;
  expiresAt: number;
  gameId: GameId;
  difficulty: Difficulty;
  mode?: PlayMode;
}

export function writeHostRoom(room: HostRoomRecord): void {
  writeToken('host', room.roomId, room.sessionToken);
  storage()?.setItem(ACTIVE_HOST_ROOM, JSON.stringify(room));
}

export function readHostRoom(): HostRoomRecord | null {
  const raw = storage()?.getItem(ACTIVE_HOST_ROOM);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<HostRoomRecord>;
    if (!parsed.roomId || !parsed.sessionToken || !parsed.gameId) return null;
    return {
      roomId: parsed.roomId,
      sessionToken: parsed.sessionToken,
      expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : 0,
      gameId: parsed.gameId,
      difficulty: parsed.difficulty ?? 'medium',
      mode: parsed.mode === 'versus' ? 'versus' : 'single',
    };
  } catch {
    return null;
  }
}

export function clearHostRoom(): void {
  const current = readHostRoom();
  if (current) clearToken('host', current.roomId);
  storage()?.removeItem(ACTIVE_HOST_ROOM);
}

export function markAutostart(roomId: string): void {
  storage()?.setItem(AUTOSTART, roomId);
}

export function consumeAutostart(roomId: string): boolean {
  const store = storage();
  if (!store || store.getItem(AUTOSTART) !== roomId) return false;
  store.removeItem(AUTOSTART);
  return true;
}
