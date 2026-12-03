'use client';

import { useEffect, useState } from 'react';
import { ClientEvents, ServerEvents, isDifficulty, isGameId, isPlayMode, isValidRoomId, normalizeRoomId } from '@motionplay/shared';
import type {
  ClientRole,
  ControllerConnectedPayload,
  ControllerDisconnectedPayload,
  ControllerSeats,
  ControllerSlot,
  Difficulty,
  GameId,
  PlayMode,
  RoomErrorPayload,
  RoomJoinedPayload,
  RoomStatus,
} from '@motionplay/shared';
import { readToken, writeToken } from '@/lib/session';
import { getSocket } from '@/lib/socket';

export interface SessionPresence {
  roomId: string;
  valid: boolean;
  connection: 'connecting' | 'online' | 'offline';
  joined: boolean;
  status: RoomStatus;
  /** True when any phone is linked (host) or when this phone holds its seat (controller). */
  controllerConnected: boolean;
  /** Which controller seats are filled — each player is tracked independently. */
  controllers: ControllerSeats;
  hostConnected: boolean;
  error: string | null;
  errorCode: string | null;
  /** Null until ROOM_JOINED provides a validated catalog id. Never defaults to a specific game. */
  gameId: GameId | null;
  mode: PlayMode;
  difficulty: Difficulty;
}

const idle: Omit<SessionPresence, 'roomId' | 'valid'> = {
  connection: 'connecting',
  joined: false,
  status: 'waiting',
  controllerConnected: false,
  controllers: { 1: false, 2: false },
  hostConnected: false,
  error: null,
  errorCode: null,
  gameId: null,
  mode: 'single',
  difficulty: 'medium',
};

export function useSessionPresence(roomId: string, role: ClientRole, slot: ControllerSlot = 1): SessionPresence {
  const normalized = normalizeRoomId(roomId);
  const valid = isValidRoomId(normalized);
  const [presence, setPresence] = useState(idle);

  useEffect(() => {
    if (!valid) {
      setPresence(idle);
      return;
    }
    const socket = getSocket();
    let retired = false;

    const syncConnection = () => {
      setPresence((current) => ({
        ...current,
        connection: socket.connected ? 'online' : 'offline',
      }));
    };

    const join = () => {
      if (retired || !socket.connected) return;
      socket.emit(ClientEvents.JOIN_ROOM, {
        roomId: normalized,
        role,
        ...(role === 'controller' ? { slot } : {}),
        sessionToken: readToken(role, normalized, slot),
      });
    };

    const onJoined = (payload: RoomJoinedPayload) => {
      if (payload.roomId !== normalized) return;
      const mine = payload.role === role && (role === 'host' || (payload.slot ?? 1) === slot);
      if (mine && payload.sessionToken) writeToken(role, normalized, payload.sessionToken, slot);
      setPresence((current) => ({
        ...current,
        joined: mine ? true : current.joined,
        status: payload.status,
        controllers: payload.controllers ?? current.controllers,
        controllerConnected: anySeat(payload.controllers, payload.controllerConnected),
        hostConnected: payload.hostConnected,
        connection: 'online',
        error: payload.hostConnected && current.errorCode === 'HOST_DISCONNECTED' ? null : current.error,
        errorCode: payload.hostConnected && current.errorCode === 'HOST_DISCONNECTED' ? null : current.errorCode,
        // Only accept a validated catalog id — never fall back to a sibling game default.
        gameId: isGameId(payload.gameId) ? payload.gameId : current.gameId,
        mode: isPlayMode(payload.mode) ? payload.mode : current.mode,
        difficulty: isDifficulty(payload.difficulty) ? payload.difficulty : current.difficulty,
      }));
    };

    const onControllerConnected = (payload: ControllerConnectedPayload) => {
      if (payload.roomId !== normalized) return;
      setPresence((current) => ({ ...current, controllers: payload.controllers, controllerConnected: anySeat(payload.controllers, true) }));
    };

    const onControllerDisconnected = (payload: ControllerDisconnectedPayload) => {
      if (payload.roomId !== normalized) return;
      setPresence((current) => ({ ...current, controllers: payload.controllers, controllerConnected: anySeat(payload.controllers, false) }));
    };

    const onError = (payload: RoomErrorPayload) => {
      if (payload.roomId && payload.roomId !== normalized) return;
      if (payload.code === 'UNAUTHORIZED') retired = true;
      const fatal = payload.code === 'UNAUTHORIZED' || payload.code === 'ROOM_NOT_FOUND' || payload.code === 'ROOM_EXPIRED';
      setPresence((current) => ({
        ...current,
        joined: fatal ? false : current.joined,
        hostConnected: payload.code === 'HOST_DISCONNECTED' ? false : current.hostConnected,
        error: payload.message,
        errorCode: payload.code,
      }));
    };

    socket.on('connect', syncConnection);
    socket.on('disconnect', syncConnection);
    socket.on('connect', join);
    socket.on(ServerEvents.ROOM_JOINED, onJoined);
    socket.on(ServerEvents.CONTROLLER_CONNECTED, onControllerConnected);
    socket.on(ServerEvents.CONTROLLER_DISCONNECTED, onControllerDisconnected);
    socket.on(ServerEvents.ROOM_ERROR, onError);

    syncConnection();
    if (socket.connected) join();

    return () => {
      socket.off('connect', syncConnection);
      socket.off('disconnect', syncConnection);
      socket.off('connect', join);
      socket.off(ServerEvents.ROOM_JOINED, onJoined);
      socket.off(ServerEvents.CONTROLLER_CONNECTED, onControllerConnected);
      socket.off(ServerEvents.CONTROLLER_DISCONNECTED, onControllerDisconnected);
      socket.off(ServerEvents.ROOM_ERROR, onError);
    };
  }, [normalized, role, valid, slot]);

  return { roomId: normalized, valid, ...presence };
}

function anySeat(seats: ControllerSeats | undefined, fallback: boolean): boolean {
  return seats ? seats[1] || seats[2] : fallback;
}
