/**
 * End-to-end check of the full MotionPlay chain for all four games:
 *
 *   lobby creates a room → QR link → two phones join their seats → phone motion & swings travel
 *   through the real Socket.IO server → the host routes them per seat → the real game engine plays
 *   → scoring → haptic feedback travels back to the right phone.
 *
 * Hosts the real server handlers on a spare port, then drives "phones" with socket.io-client exactly as the
 * controller page does. The game engines run headless (no WebGL) with the same Controls/relay code
 * the browser uses.
 *
 * Run: npx tsx e2e/flow.e2e.ts   (from apps/web)
 */
import { createServer, type Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { io, type Socket } from 'socket.io-client';
import { ClientEvents, ServerEvents, emptyControllerState } from '@motionplay/shared';
import type { ControllerSlot, GameId, GestureType, PlayMode, RoomCreatedPayload, RoomErrorPayload, RoomJoinedPayload } from '@motionplay/shared';
import { gameBus, resetAllInputs } from '@/lib/gameBridge';
import { attachHostRelay } from '@/lib/hostRelay';
import { badmintonSpec } from '@/games/badminton/badmintonSpec';
import { CricketMatch, FIELD } from '@/games/cricket/CricketMatch';
import { Controls } from '@/games/engine/controls';
import { RallyMatch } from '@/games/engine/rally';
import { TableTennisMatch } from '@/games/table-tennis/TableTennisMatch';
import { TABLE } from '@/games/table-tennis/TableTennisPhysics';
import { tennisSpec } from '@/games/tennis/tennisSpec';
import { InMemoryRoomManager } from '../../server/src/rooms/roomManager';
import { seatsOf } from '../../server/src/rooms/roomTypes';
import { registerSocketHandlers } from '../../server/src/socket/handlers';

const PORT = 4411;
const SERVER_URL = process.env.E2E_SERVER_URL ?? `http://127.0.0.1:${PORT}`;
const SECONDS = Number(process.env.E2E_SECONDS ?? 25);

type Engine = RallyMatch | TableTennisMatch | CricketMatch;

interface Phone {
  slot: ControllerSlot;
  socket: Socket;
  seq: number;
  feedback: Record<string, number>;
  armed: boolean;
  lastServe: number;
  /** Incoming balls seen — every 4th one this "human" fumbles, so points actually end. */
  incoming: number;
}

function once<T>(socket: Socket, event: string, timeoutMs = 5_000): Promise<T> {
  return new Promise((resolvePromise, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`timed out waiting for ${event}`));
    }, timeoutMs);
    const onEvent = (payload: T) => {
      clearTimeout(timer);
      resolvePromise(payload);
    };
    socket.once(event, onEvent);
  });
}

function client(): Socket {
  return io(SERVER_URL, { transports: ['websocket'], forceNew: true, reconnection: false });
}

async function connected(socket: Socket): Promise<void> {
  if (!socket.connected) await once(socket, 'connect');
}

/**
 * The production server's Socket.IO handlers and room manager, hosted in-process with the same
 * two HTTP routes the phone and laptop call (`/health`, `/rooms/:id`). Set E2E_SERVER_URL to test
 * an already-running server instead.
 */
async function startServer(): Promise<{ close: () => Promise<void> }> {
  if (process.env.E2E_SERVER_URL) return { close: async () => {} };
  const rooms = new InMemoryRoomManager({ ttlMs: 10 * 60_000 });
  const http: HttpServer = createServer((req, res) => {
    const match = /^\/rooms\/([^/?]+)/.exec(req.url ?? '');
    res.setHeader('content-type', 'application/json');
    if (req.url === '/health') {
      res.end(JSON.stringify({ ok: true, rooms: rooms.count() }));
      return;
    }
    const room = match ? rooms.get(match[1]!.toUpperCase()) : null;
    if (!room) {
      res.statusCode = 404;
      res.end(JSON.stringify({ exists: false }));
      return;
    }
    res.end(JSON.stringify({ exists: true, status: room.status, controllers: seatsOf(room), gameId: room.gameId, mode: room.mode, difficulty: room.difficulty }));
  });
  const ioServer = new Server(http, { cors: { origin: true } });
  const dispose = registerSocketHandlers(ioServer, { rooms, disconnectGraceMs: 300 });
  await new Promise<void>((done) => http.listen(PORT, '127.0.0.1', () => done()));
  return {
    close: async () => {
      dispose();
      ioServer.disconnectSockets(true);
      await ioServer.close();
    },
  };
}

/** The controller page reads `?p=2` from its QR link; anything else is Player 1. */
function slotFromQr(link: string): ControllerSlot {
  return new URL(link, 'http://x').searchParams.get('p') === '2' ? 2 : 1;
}

function sendState(phone: Phone, roomId: string, horizontal: number, vertical = 0): void {
  phone.seq += 1;
  const state = { ...emptyControllerState(Date.now()), movement: { horizontal, vertical }, sequence: phone.seq, timestamp: Date.now() };
  phone.socket.volatile.emit(ClientEvents.CONTROLLER_INPUT, { roomId, state });
}

function swing(phone: Phone, roomId: string, type: GestureType, intensity = 0.8): void {
  phone.seq += 1;
  phone.socket.emit(ClientEvents.CONTROLLER_GESTURE, {
    roomId,
    gesture: { type, intensity, confidence: 0.95, source: 'motion' },
    sequence: phone.seq,
    timestamp: Date.now(),
  });
}

function press(phone: Phone, roomId: string): void {
  for (const pressed of [true, false]) {
    phone.seq += 1;
    phone.socket.emit(ClientEvents.CONTROLLER_BUTTON, { roomId, button: 'action', pressed, sequence: phone.seq, timestamp: Date.now() });
  }
}

/** A simple "human": watches the laptop, moves toward the ball, swings when it is close. */
function drivePhones(gameId: GameId, engine: Engine, phones: Phone[], roomId: string, now: number): void {
  const snap = gameBus.getSnapshot();
  for (const phone of phones) {
    const side = phone.slot === 1 ? 'player' : 'opponent';
    if (gameId === 'badminton' || gameId === 'tennis') {
      const frame = (engine as RallyMatch).frame;
      const me = frame.players[side];
      const ball = frame.ball;
      const toward = phone.slot === 1 ? ball.vz < 0 : ball.vz > 0;
      sendState(phone, roomId, 0);
      if (frame.phase === 'serve' && frame.server === side && now - phone.lastServe > 1200) {
        phone.lastServe = now;
        swing(phone, roomId, 'FOREHAND_SWING', 0.7);
      }
      const dist = Math.hypot(ball.x - me.x, ball.z - me.z);
      const reach = gameId === 'tennis' ? tennisSpec.reach : badmintonSpec.reach;
      if (frame.phase === 'playing' && toward && phone.armed && dist < reach * 0.75) {
        phone.incoming += 1;
        if (phone.incoming % 4 !== 0) swing(phone, roomId, ball.x > me.x === (phone.slot === 1) ? 'FOREHAND_SWING' : 'BACKHAND_SWING', 0.75);
        phone.armed = false;
      }
      if (!toward) phone.armed = true;
    } else if (gameId === 'table-tennis') {
      const frame = (engine as TableTennisMatch).frame;
      const ball = frame.ball;
      const mySide = phone.slot === 1 ? -1 : 1;
      const x = Math.max(-1, Math.min(1, ball.x / (TABLE.halfWidth - 0.05)));
      sendState(phone, roomId, phone.slot === 1 ? x : -x);
      if (frame.phase === 'serve' && snap.server === side && now - phone.lastServe > 1200) {
        phone.lastServe = now;
        swing(phone, roomId, 'FOREHAND_SWING', 0.6);
      }
      const coming = Math.sign(ball.z) === mySide && Math.sign(ball.vz) === mySide && Math.abs(ball.z) > 0.35;
      if (frame.phase === 'playing' && coming && phone.armed) {
        phone.incoming += 1;
        if (phone.incoming % 4 !== 0) swing(phone, roomId, 'FOREHAND_SWING', 0.7);
        phone.armed = false;
      }
      if (Math.sign(ball.vz) !== mySide) phone.armed = true;
    } else {
      const frame = (engine as CricketMatch).frame;
      sendState(phone, roomId, 0, 0);
      if (frame.step === 'runup' && frame.batting !== side && now - phone.lastServe > 1500) {
        phone.lastServe = now;
        swing(phone, roomId, 'OVERHEAD_SMASH', 0.7); // bowl
      }
      const ball = frame.ball;
      if (frame.step === 'delivery' && frame.batting === side && phone.armed && ball.z < FIELD.contactZ + 2.2) {
        swing(phone, roomId, phone.seq % 3 === 0 ? 'OVERHEAD_SMASH' : 'FOREHAND_SWING', 0.85);
        phone.armed = false;
      }
      if (frame.step !== 'delivery') phone.armed = true;
    }
  }
}

function createEngine(gameId: GameId, mode: PlayMode): Engine {
  const controls = new Controls(mode);
  if (gameId === 'badminton') return new RallyMatch(badmintonSpec, 'medium', mode, controls);
  if (gameId === 'tennis') return new RallyMatch(tennisSpec, 'medium', mode, controls);
  if (gameId === 'table-tennis') return new TableTennisMatch('medium', mode, controls);
  return new CricketMatch('medium', mode, controls);
}

interface Report {
  gameId: GameId;
  ok: boolean;
  notes: string[];
}

async function runVersus(gameId: GameId): Promise<Report> {
  const notes: string[] = [];
  const fail = (message: string) => {
    notes.push(`FAIL ${message}`);
  };
  resetAllInputs();
  const host = client();
  const phones: Phone[] = [1, 2].map((slot) => ({
    slot: slot as ControllerSlot,
    socket: client(),
    seq: 0,
    feedback: {},
    armed: true,
    lastServe: 0,
    incoming: 0,
  }));
  let detach = () => {};
  let engine: Engine | null = null;
  try {
    await connected(host);
    const createdP = once<RoomCreatedPayload>(host, ServerEvents.ROOM_CREATED);
    host.emit(ClientEvents.CREATE_ROOM, { gameId, mode: 'versus', difficulty: 'medium' });
    const created = await createdP;
    const roomId = created.roomId;

    // What the QR target page checks first.
    const room = (await (await fetch(`${SERVER_URL}/rooms/${roomId}`)).json()) as { gameId: string; mode: string };
    if (room.gameId !== gameId || room.mode !== 'versus') fail(`room metadata ${JSON.stringify(room)}`);

    detach = attachHostRelay(host, roomId);
    const links = { 1: `/controller/${roomId}`, 2: `/controller/${roomId}?p=2` };
    for (const phone of phones) {
      await connected(phone.socket);
      phone.socket.on(ServerEvents.CONTROLLER_FEEDBACK, (payload: { kind: string }) => {
        phone.feedback[payload.kind] = (phone.feedback[payload.kind] ?? 0) + 1;
      });
      const slot = slotFromQr(links[phone.slot]);
      const joined = once<RoomJoinedPayload>(phone.socket, ServerEvents.ROOM_JOINED);
      phone.socket.emit(ClientEvents.JOIN_ROOM, { roomId, role: 'controller', slot });
      const payload = await joined;
      if (payload.slot !== phone.slot) fail(`phone ${phone.slot} seated in ${payload.slot}`);
      if (payload.gameId !== gameId) fail(`phone ${phone.slot} sees game ${payload.gameId}`);
    }

    engine = createEngine(gameId, 'versus');
    // Score bookkeeping straight from the scoreboard the HUD renders.
    let last = { player: 0, opponent: 0 };
    const gained = { player: 0, opponent: 0 };
    const offSnap = gameBus.subscribe(() => {
      const s = gameBus.getSnapshot();
      if (s.player > last.player) gained.player += s.player - last.player;
      if (s.opponent > last.opponent) gained.opponent += s.opponent - last.opponent;
      last = { player: s.player, opponent: s.opponent };
    });

    const started = once(host, ServerEvents.GAME_STARTED);
    host.emit(ClientEvents.START_GAME, { roomId });
    await started;

    let lastPoint: ReturnType<RallyMatch['debug']>['lastPoint'] = null;
    const tennisPoints = { player: 0, opponent: 0 };
    const t0 = Date.now();
    let lastTick = performance.now();
    await new Promise<void>((done) => {
      const timer = setInterval(() => {
        const nowTick = performance.now();
        const dt = Math.min(0.05, (nowTick - lastTick) / 1000);
        lastTick = nowTick;
        drivePhones(gameId, engine!, phones, roomId, Date.now());
        engine!.update(dt);
        if (gameId === 'tennis') {
          // Tennis scoreboard counts games; count every awarded point from the engine's own log.
          const point = (engine as RallyMatch).debug().lastPoint;
          if (point && point !== lastPoint) {
            lastPoint = point;
            tennisPoints[point.winner] += 1;
          }
        }
        if (Date.now() - t0 > SECONDS * 1000 || gameBus.getSnapshot().phase === 'matchover') {
          clearInterval(timer);
          done();
        }
      }, 16);
    });
    await new Promise((r) => setTimeout(r, 400)); // let the last feedback arrive
    offSnap();
    if (gameId === 'tennis') {
      gained.player = tennisPoints.player;
      gained.opponent = tennisPoints.opponent;
    }

    const snap = gameBus.getSnapshot();
    const [p1, p2] = phones as [Phone, Phone];
    notes.push(`score P1 ${snap.player}${snap.playerSub ? ` (${snap.playerSub})` : ''} – P2 ${snap.opponent}${snap.opponentSub ? ` (${snap.opponentSub})` : ''} · points won ${gained.player}–${gained.opponent} · ${snap.detail}`);
    notes.push(`P1 phone felt ${JSON.stringify(p1.feedback)}`);
    notes.push(`P2 phone felt ${JSON.stringify(p2.feedback)}`);

    if (gameId === 'cricket') {
      if (!p2.feedback['your-turn']) fail('P2 (bowling) was never told to bowl');
      if (!p1.feedback.hit && !p1.feedback.wicket) fail('P1 (batting) never hit or lost a wicket');
      if (snap.opponent > 0 && !p2.feedback.hit) fail('P2 scored without ever hitting');
      if (gained.player + gained.opponent === 0 && !p1.feedback.wicket) fail('no runs and no wickets in the whole run');
    } else {
      if (!p1.feedback.hit) fail('P1 swings never produced a hit');
      if (!p2.feedback.hit) fail('P2 swings never produced a hit');
      const won1 = (p1.feedback['point-won'] ?? 0) + (p1.feedback['match-won'] ?? 0);
      const won2 = (p2.feedback['point-won'] ?? 0) + (p2.feedback['match-won'] ?? 0);
      if (won1 !== gained.player) fail(`P1 phone buzzed "point won" ${won1}× but P1 scored ${gained.player}`);
      if (won2 !== gained.opponent) fail(`P2 phone buzzed "point won" ${won2}× but P2 scored ${gained.opponent}`);
      if (gained.player + gained.opponent === 0) fail('no points were played');
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  } finally {
    detach();
    engine?.dispose();
    host.disconnect();
    for (const phone of phones) phone.socket.disconnect();
  }
  return { gameId, ok: !notes.some((n) => n.startsWith('FAIL')), notes };
}

async function singleRejectsSecondPhone(): Promise<Report> {
  const notes: string[] = [];
  const host = client();
  const p1 = client();
  const p2 = client();
  try {
    await Promise.all([connected(host), connected(p1), connected(p2)]);
    const createdP = once<RoomCreatedPayload>(host, ServerEvents.ROOM_CREATED);
    host.emit(ClientEvents.CREATE_ROOM, { gameId: 'tennis', mode: 'single', difficulty: 'easy' });
    const { roomId } = await createdP;
    const ok = once<RoomJoinedPayload>(p1, ServerEvents.ROOM_JOINED);
    p1.emit(ClientEvents.JOIN_ROOM, { roomId, role: 'controller' });
    await ok;
    const denied = once<RoomErrorPayload>(p2, ServerEvents.ROOM_ERROR);
    p2.emit(ClientEvents.JOIN_ROOM, { roomId, role: 'controller', slot: 2 });
    const error = await denied;
    notes.push(`second phone in a solo room → ${error.code}`);
    return { gameId: 'tennis', ok: error.code === 'ROOM_FULL', notes };
  } catch (error) {
    notes.push(`FAIL ${error instanceof Error ? error.message : String(error)}`);
    return { gameId: 'tennis', ok: false, notes };
  } finally {
    host.disconnect();
    p1.disconnect();
    p2.disconnect();
  }
}

async function main(): Promise<void> {
  const server = await startServer();
  const reports: Report[] = [];
  try {
    for (const gameId of ['badminton', 'table-tennis', 'tennis', 'cricket'] as const) {
      process.stdout.write(`▶ ${gameId} (2 phones, ${SECONDS}s)… `);
      const report = await runVersus(gameId);
      reports.push(report);
      console.log(report.ok ? 'OK' : 'FAILED');
      for (const note of report.notes) console.log(`   ${note}`);
    }
    process.stdout.write('▶ solo room seat check… ');
    const solo = await singleRejectsSecondPhone();
    reports.push(solo);
    console.log(solo.ok ? 'OK' : 'FAILED');
    for (const note of solo.notes) console.log(`   ${note}`);
  } finally {
    await server.close();
  }
  const failed = reports.filter((r) => !r.ok);
  console.log(failed.length ? `\n${failed.length} flow(s) failed` : '\nAll flows passed');
  process.exit(failed.length ? 1 : 0);
}

void main();
