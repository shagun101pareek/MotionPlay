import { clamp, clampUnit, INPUT_STALE_MS, emptyControllerState } from '@motionplay/shared';
import type { ControllerSlot, ControllerState, FeedbackKind, GestureSample, PlayMode } from '@motionplay/shared';

export type MatchPhase = 'waiting' | 'serve' | 'playing' | 'paused' | 'point' | 'matchover';
export type GameCommand = 'start' | 'pause' | 'restart';
export type Side = 'player' | 'opponent';
export type CalloutTone = 'good' | 'bad' | 'neutral' | '';

/**
 * Score model shared by every game.
 * `player` is always Player 1 / the near side; `opponent` is Player 2 in versus or the CPU in solo.
 */
export interface GameSnapshot {
  player: number;
  opponent: number;
  phase: MatchPhase;
  winner: Side | null;
  speed: number;
  detail: string;
  /** Display names: "You"/"CPU", "P1"/"P2", or "Target" in a cricket chase. */
  playerLabel: string;
  opponentLabel: string;
  /** Secondary score shown beside the main one, e.g. tennis points "30" / "AD". Empty if unused. */
  playerSub: string;
  opponentSub: string;
  server: Side | null;
  mode: PlayMode;
  /** Big centre-screen call: "SMASH", "OUT", "FOUR!". Bumps `calloutSeq` so repeats re-animate. */
  callout: string;
  calloutSeq: number;
  /** One short line under the call-out explaining it, e.g. "Swung too early". Empty if none. */
  calloutHint: string;
  /** Colour of the call-out bar. Empty lets the HUD guess from the text. */
  calloutTone: CalloutTone;
  /** Who won the most recent point (for the score flash). */
  lastPointTo: Side | null;
  /** Small context line under the scores, e.g. "Need 9 off 5" or "Deuce". */
  context: string;
  /** Shots played in the current rally (serve counts as 1). Shown as "RALLY 12". */
  rally: number;
}

export interface MotionDiagEvent {
  t: number;
  label: string;
}

export interface HostMotionDiagnostics {
  connected: boolean;
  lastSequence: { state: number; gesture: number; button: number };
  gestureCount: number;
  lastGesture: string | null;
  lastHitAt: number;
  ballSpeed: number;
  racketBallDistance: number;
  latencyMs: number | null;
  timeline: MotionDiagEvent[];
}

const initialSnapshot: GameSnapshot = {
  player: 0,
  opponent: 0,
  phase: 'waiting',
  winner: null,
  speed: 0,
  detail: '',
  playerLabel: '',
  opponentLabel: '',
  playerSub: '',
  opponentSub: '',
  server: null,
  mode: 'single',
  callout: '',
  calloutSeq: 0,
  calloutHint: '',
  calloutTone: '',
  lastPointTo: null,
  context: '',
  rally: 0,
};

let snapshot: GameSnapshot = initialSnapshot;
const snapshotListeners = new Set<() => void>();

function sameSnapshot(next: GameSnapshot): boolean {
  for (const key of Object.keys(next) as Array<keyof GameSnapshot>) {
    if (next[key] !== snapshot[key]) return false;
  }
  return true;
}

export const gameBus = {
  getSnapshot(): GameSnapshot {
    return snapshot;
  },
  publish(partial: Partial<GameSnapshot>): void {
    const next = { ...snapshot, ...partial };
    if (sameSnapshot(next)) return;
    snapshot = next;
    snapshotListeners.forEach((listener) => listener());
  },
  /** Show a big centre call-out. Repeating the same text still re-triggers the animation. */
  callout(text: string, options: { hint?: string; tone?: CalloutTone } = {}): void {
    gameBus.publish({ callout: text, calloutHint: options.hint ?? '', calloutTone: options.tone ?? '', calloutSeq: snapshot.calloutSeq + 1 });
  },
  subscribe(listener: () => void): () => void {
    snapshotListeners.add(listener);
    return () => snapshotListeners.delete(listener);
  },
  reset(mode: PlayMode = 'single'): void {
    matchLog.reset();
    snapshot = { ...initialSnapshot, mode };
    snapshotListeners.forEach((listener) => listener());
  },
};

/**
 * One finished point, written by the match engines for the end-of-match summary.
 * `category` is a short, stable label for why it ended ("Too late", "Into the net", "Winner").
 * `error` is true when the side that lost the point made the mistake with its own shot
 * (net, out, fault) rather than being beaten by the other side's shot.
 */
export interface PointLog {
  winner: Side;
  category: string;
  hint: string;
  error: boolean;
  rally: number;
}

export interface MatchLog {
  points: PointLog[];
  shots: Record<Side, number>;
}

let log: MatchLog = { points: [], shots: { player: 0, opponent: 0 } };

/** Per-match record of shots and points. Not reactive: read it when the match ends. */
export const matchLog = {
  reset(): void {
    log = { points: [], shots: { player: 0, opponent: 0 } };
  },
  shot(side: Side): void {
    log.shots[side] += 1;
  },
  point(entry: PointLog): void {
    log.points.push(entry);
  },
  get(): MatchLog {
    return log;
  },
};

interface TimedGesture extends GestureSample {
  receivedAt: number;
}

/**
 * Everything one phone has said, kept completely separate from the other phone.
 * Sequence numbers are per channel and per phone, so a reconnecting Player 2 can never
 * silence Player 1 and vice versa.
 */
export class PlayerInput {
  private state = emptyControllerState();
  private updatedAt = 0;
  private connected = false;
  private disconnectedAt = 0;
  private lastStateSeq = 0;
  private lastGestureSeq = 0;
  private lastButtonSeq = 0;
  private gestures: TimedGesture[] = [];
  private actionEdge = false;
  private lastGestureLabel: string | null = null;
  private lastHitAt = 0;
  private ballSpeed = 0;
  private racketBallDistance = 0;
  private latencyMs: number | null = null;
  private timeline: MotionDiagEvent[] = [];

  constructor(readonly slot: ControllerSlot) {}

  private fresh(now: number): boolean {
    if (this.connected && now - this.updatedAt < INPUT_STALE_MS) return true;
    return !this.connected && this.disconnectedAt > 0 && now - this.disconnectedAt < INPUT_STALE_MS;
  }

  private accept(sequence: number, channel: 'state' | 'gesture' | 'button'): boolean {
    const key = channel === 'state' ? 'lastStateSeq' : channel === 'gesture' ? 'lastGestureSeq' : 'lastButtonSeq';
    if (sequence < this[key]) return false;
    this[key] = sequence;
    return true;
  }

  private push(label: string): void {
    this.timeline.push({ t: performance.now(), label });
    if (this.timeline.length > 40) this.timeline.shift();
  }

  setState(next: ControllerState): void {
    if (!this.accept(next.sequence, 'state')) return;
    if (next.buttons.action && !this.state.buttons.action) this.actionEdge = true;
    this.state = next;
    this.updatedAt = performance.now();
    this.connected = true;
    this.disconnectedAt = 0;
  }

  setButton(button: 'action' | 'special', pressed: boolean, sequence: number): void {
    if (!this.accept(sequence, 'button')) return;
    if (button === 'action' && pressed && !this.state.buttons.action) this.actionEdge = true;
    this.state = { ...this.state, buttons: { ...this.state.buttons, [button]: pressed }, sequence };
    this.updatedAt = performance.now();
    this.connected = true;
    this.disconnectedAt = 0;
  }

  pushGesture(gesture: GestureSample, sequence: number): void {
    if (!this.accept(sequence, 'gesture')) return;
    this.gestures.push({ ...gesture, receivedAt: performance.now() });
    if (this.gestures.length > 6) this.gestures.shift();
    this.updatedAt = performance.now();
    this.connected = true;
    this.lastGestureLabel = gesture.type;
    this.push(`gesture received: ${gesture.type}`);
  }

  expire(maxAge = 450, now = performance.now()): void {
    this.gestures = this.gestures.filter((gesture) => now - gesture.receivedAt <= maxAge);
  }

  latest(maxAge = 180, now = performance.now()): GestureSample | null {
    for (let i = this.gestures.length - 1; i >= 0; i -= 1) {
      const gesture = this.gestures[i]!;
      if (now - gesture.receivedAt <= maxAge) return gesture;
    }
    return null;
  }

  /**
   * Consume the newest swing within `maxAge` and discard every older one.
   * A newer swing supersedes older ones — leaving an old swing queued made it fire later
   * as a phantom shot the player never intended.
   */
  takeLatest(maxAge = 180, now = performance.now()): GestureSample | null {
    for (let i = this.gestures.length - 1; i >= 0; i -= 1) {
      const gesture = this.gestures[i]!;
      if (now - gesture.receivedAt > maxAge) continue;
      this.gestures.splice(0, i + 1);
      return gesture;
    }
    return null;
  }

  consumeAction(): boolean {
    const edge = this.actionEdge;
    this.actionEdge = false;
    return edge;
  }

  sample(now = performance.now()): ControllerState {
    if (this.fresh(now)) return this.state;
    return { ...this.state, movement: { horizontal: 0, vertical: 0 }, buttons: { action: false, special: false } };
  }

  isConnected(): boolean {
    return this.connected;
  }

  setConnected(connected: boolean): void {
    if (connected === this.connected && connected) return;
    this.connected = connected;
    if (!connected) {
      this.disconnectedAt = performance.now();
      this.push('controller disconnected');
    } else {
      this.resetSequences();
      this.push('controller connected');
    }
  }

  /** Call when the controller seat is reclaimed so a reloaded phone is not silenced. */
  resetSequences(): void {
    this.lastStateSeq = 0;
    this.lastGestureSeq = 0;
    this.lastButtonSeq = 0;
  }

  noteHit(): void {
    this.lastHitAt = performance.now();
    this.push('ball hit registered');
  }

  notePoint(winner: string): void {
    this.push(`point awarded: ${winner}`);
  }

  noteDiag(label: string): void {
    this.push(label);
  }

  setPhysicsDiag(speed: number, distance: number): void {
    this.ballSpeed = speed;
    this.racketBallDistance = distance;
  }

  setLatency(ms: number | null): void {
    this.latencyMs = ms;
  }

  getDiagnostics(): HostMotionDiagnostics {
    return {
      connected: this.connected,
      lastSequence: { state: this.lastStateSeq, gesture: this.lastGestureSeq, button: this.lastButtonSeq },
      gestureCount: this.gestures.length,
      lastGesture: this.lastGestureLabel,
      lastHitAt: this.lastHitAt,
      ballSpeed: this.ballSpeed,
      racketBallDistance: this.racketBallDistance,
      latencyMs: this.latencyMs,
      timeline: [...this.timeline],
    };
  }

  position(now = performance.now()): number {
    return this.sample(now).movement.horizontal;
  }

  reset(): void {
    this.state = emptyControllerState();
    this.updatedAt = 0;
    this.connected = false;
    this.disconnectedAt = 0;
    this.resetSequences();
    this.gestures = [];
    this.actionEdge = false;
    this.lastGestureLabel = null;
    this.lastHitAt = 0;
    this.ballSpeed = 0;
    this.racketBallDistance = 0;
    this.latencyMs = null;
    this.timeline = [];
  }
}

export const playerInputs: Record<ControllerSlot, PlayerInput> = {
  1: new PlayerInput(1),
  2: new PlayerInput(2),
};

/** Player 1's input. Kept as a named export so single-player code reads naturally. */
export const gameInput = playerInputs[1];

export function inputFor(slot: ControllerSlot): PlayerInput {
  return playerInputs[slot];
}

export function resetAllInputs(): void {
  playerInputs[1].reset();
  playerInputs[2].reset();
}

const queue: GameCommand[] = [];

export const gameCommands = {
  push(command: GameCommand): void {
    queue.push(command);
  },
  drain(): GameCommand[] {
    return queue.splice(0, queue.length);
  },
};

export const gameAudio = {
  muted: false,
};

/* ---------- Host → phone feedback (haptics + flash on the controller) ---------- */

export interface FeedbackEvent {
  slot: ControllerSlot;
  kind: FeedbackKind;
  intensity: number;
  label?: string;
}

const feedbackListeners = new Set<(event: FeedbackEvent) => void>();

export const gameFeedback = {
  /** `side` is a match side; it is only delivered if a human phone owns that side. */
  send(side: Side, kind: FeedbackKind, intensity = 0.6, label?: string): void {
    const slot: ControllerSlot | null = side === 'player' ? 1 : snapshot.mode === 'versus' ? 2 : null;
    if (!slot) return;
    const event: FeedbackEvent = { slot, kind, intensity: clamp(intensity, 0, 1), label };
    feedbackListeners.forEach((listener) => listener(event));
  },
  subscribe(listener: (event: FeedbackEvent) => void): () => void {
    feedbackListeners.add(listener);
    return () => feedbackListeners.delete(listener);
  },
};

type ActionName = GameCommand | 'resume';
const actionListeners = new Set<(action: ActionName) => void>();

export function requestGameAction(action: ActionName): void {
  actionListeners.forEach((listener) => listener(action));
}

export function onGameAction(listener: (action: ActionName) => void): () => void {
  actionListeners.add(listener);
  return () => actionListeners.delete(listener);
}

export function approach(current: number, target: number, speed: number, dt: number): number {
  const delta = target - current;
  if (Math.abs(delta) < 0.001) return target;
  return current + clamp(delta, -speed * dt, speed * dt);
}

export function axisFromKeys(axis: number, negative: boolean, positive: boolean, dt: number): number {
  if (negative === positive) return axis * Math.exp(-6 * dt);
  return clampUnit(axis + (negative ? -1 : 1) * dt * 2.8);
}
