import type { ControllerSlot, Difficulty, PlayMode } from '@motionplay/shared';
import { clamp } from '@motionplay/shared';
import {
  approach,
  gameBus,
  gameCommands,
  gameFeedback,
  inputFor,
  matchLog,
  requestGameAction,
  type CalloutTone,
  type MatchPhase,
  type Side,
} from '@/lib/gameBridge';
import { defaultRng, executionError, solveShot, type Rng } from './aim';
import type { Controls, HandCommand, ShotKind } from './controls';
import { aiTuning } from './difficulty';
import type { SwingKind } from './three/athlete';

/** Must match CONTACT_T in three/athlete: the stroke frame where racket meets ball. */
const SWING_CONTACT = 0.42;

export interface Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export type RallyShot = ShotKind | 'clear' | 'serve';

export interface ShotProfile {
  /** Landing depth as a fraction of the receiving half: 0 = at the net, 1 = on the baseline. */
  depth: number;
  /** Nominal flight time to the landing point, seconds. */
  flight: number;
  maxSpeed: number;
}

export interface RallySpec {
  id: 'badminton' | 'tennis';
  court: {
    length: number;
    halfWidth: number;
    netZ: number;
    netTop: number;
    /** Distance from the net to the service line on each side. */
    serviceLine: number;
    /** Badminton: serves must pass this distance from the net (short service line). */
    shortServiceLine?: number;
  };
  gravity: number;
  step: (ball: Ball, dt: number) => Ball;
  /** Tennis only: ground bounce response. Badminton: undefined (any floor contact ends the rally). */
  bounce?: (ball: Ball) => Ball;
  contact: { min: number; max: number; ideal: number; smashMin: number };
  reach: number;
  runSpeed: number;
  /** Near-side depth band the player may occupy, measured from their own baseline. */
  depthBand: { min: number; max: number; home: number };
  serveHeight: number;
  shots: Record<RallyShot, ShotProfile>;
  scoring: { kind: 'rally'; points: number; cap: number } | { kind: 'tennis'; games: number };
  /** Metres of landing scatter for a badly timed contact. */
  errorScale: number;
  colors: { player: number; opponent: number; impact: number };
}

export interface RallyAthleteFrame {
  x: number;
  z: number;
  speed: number;
  lateral: number;
  swing: SwingKind | null;
  swingT: number;
  celebrate: number;
  dejected: number;
}

export interface RallyFrame {
  ball: Ball;
  ballVisible: boolean;
  live: boolean;
  heat: number;
  players: Record<Side, RallyAthleteFrame>;
  landing: { x: number; z: number } | null;
  impacts: Array<{ x: number; y: number; z: number; color: number; power: number }>;
  phase: MatchPhase;
  server: Side;
  kick: number;
}

interface AthleteState {
  x: number;
  z: number;
  vx: number;
  vz: number;
  swing: SwingKind | null;
  swingT: number;
  celebrate: number;
  dejected: number;
}

interface PendingSwing {
  kind: ShotKind;
  intensity: number;
  aim: number;
  age: number;
}

interface Prediction {
  intercept: { x: number; z: number; y: number; t: number } | null;
  landing: { x: number; z: number } | null;
}

const SWING_DURATION = 0.42;
/** A swing stays "live" this long, so a slightly early swing still meets the ball. */
const PENDING_WINDOW = 0.38;
const OTHER: Record<Side, Side> = { player: 'opponent', opponent: 'player' };
const SLOT: Record<Side, ControllerSlot> = { player: 1, opponent: 2 };

export function otherSide(side: Side): Side {
  return OTHER[side];
}

/**
 * One rally-based racket game (badminton or tennis) with strict, auditable scoring.
 *
 * Ownership rules enforced on every contact:
 *  - a side may only strike when the *other* side hit last,
 *  - only while the ball is over its own half,
 *  - only within the bounce rules (tennis: serve must bounce; badminton: never).
 * Every point is decided from the last hitter and the landing spot, and is announced
 * with its reason (OUT / NET / FAULT / WINNER), so attribution is never ambiguous.
 */
export class RallyMatch {
  readonly frame: RallyFrame;
  private readonly tuning: ReturnType<typeof aiTuning>;
  private phase: MatchPhase = 'waiting';
  private paused = false;
  private ball: Ball;
  private hitter: Side = 'player';
  private bounces = 0;
  private serving = false;
  /** Player 1's last failed attempt at the incoming ball, so a lost point can say why. */
  private swingNote: 'none' | 'early' | 'late' | 'reach' = 'none';
  private lastShot: RallyShot = 'serve';
  private server: Side = 'player';
  private faults = 0;
  private pointClock = 0;
  private serveClock = 0;
  private aiClock = 0;
  private readonly athletes: Record<Side, AthleteState>;
  private readonly pending: Record<Side, PendingSwing | null> = { player: null, opponent: null };
  private rallyShots = 0;
  private readonly lock: Record<Side, number> = { player: 0, opponent: 0 };
  private prediction: Prediction = { intercept: null, landing: null };
  private readonly aiPlan = { offsetX: 0, swingAt: 0.5, shot: 'forehand' as RallyShot, aimX: 0 };
  // Scoring
  private points: Record<Side, number> = { player: 0, opponent: 0 };
  private games: Record<Side, number> = { player: 0, opponent: 0 };
  private winner: Side | null = null;
  private lastQuality = 1;
  private lastPoint: { winner: Side; reason: string; hitter: Side; shot: RallyShot; quality: number } | null = null;

  constructor(
    private readonly spec: RallySpec,
    private readonly difficulty: Difficulty,
    private readonly mode: PlayMode,
    private readonly controls: Controls | null,
    private readonly rng: Rng = defaultRng,
  ) {
    this.tuning = aiTuning(difficulty);
    const home = spec.depthBand.home;
    this.athletes = {
      player: { x: 0, z: home, vx: 0, vz: 0, swing: null, swingT: 1, celebrate: 0, dejected: 0 },
      opponent: { x: 0, z: spec.court.length - home, vx: 0, vz: 0, swing: null, swingT: 1, celebrate: 0, dejected: 0 },
    };
    this.ball = this.heldBall('player');
    this.frame = {
      ball: this.ball,
      ballVisible: true,
      live: false,
      heat: 0,
      players: { player: this.athleteFrame('player'), opponent: this.athleteFrame('opponent') },
      landing: null,
      impacts: [],
      phase: 'waiting',
      server: 'player',
      kick: 0,
    };
    gameBus.reset(mode);
    this.publishScore('Ready');
  }

  /* ------------------------------------------------------------------ loop */

  update(dt: number): void {
    for (const command of gameCommands.drain()) {
      if (command === 'start') this.start();
      if (command === 'pause') this.pause();
      if (command === 'restart') this.restart();
    }

    const hands: Record<Side, HandCommand | null> = {
      player: this.controls ? this.controls.read(1, dt) : null,
      opponent: this.controls && this.mode === 'versus' ? this.controls.read(2, dt) : null,
    };
    if (this.controls?.pauseRequested) {
      if (this.paused) requestGameAction('resume');
      else if (this.phase !== 'waiting' && this.phase !== 'matchover') requestGameAction('pause');
    }
    if (this.controls?.restartRequested) requestGameAction('restart');
    this.controls?.endFrame();

    if (this.phase === 'waiting') {
      if (hands.player?.action || hands.player?.shot) requestGameAction('start');
      this.idleAthletes(dt);
      this.writeFrame();
      return;
    }
    if (this.phase === 'matchover') {
      if (hands.player?.action) requestGameAction('restart');
      this.idleAthletes(dt);
      this.writeFrame();
      return;
    }
    if (this.paused) {
      this.writeFrame();
      return;
    }

    this.lock.player = Math.max(0, this.lock.player - dt);
    this.lock.opponent = Math.max(0, this.lock.opponent - dt);
    for (const side of ['player', 'opponent'] as const) {
      const hand = hands[side];
      if (hand) this.humanIntent(side, hand);
      this.animate(side, dt);
      this.ageSwing(side, dt);
    }
    this.moveAthletes(hands, dt);

    if (this.phase === 'serve') this.updateServe(dt);
    else if (this.phase === 'playing') this.updateRally(dt);
    else if (this.phase === 'point') {
      this.pointClock -= dt;
      this.settleBall(dt);
      if (this.pointClock <= 0) this.beginServe();
    }
    this.writeFrame();
  }

  dispose(): void {
    this.controls?.dispose();
  }

  /** Test hook: current internal state, read-only. */
  debug() {
    return {
      phase: this.phase,
      hitter: this.hitter,
      bounces: this.bounces,
      points: { ...this.points },
      games: { ...this.games },
      ball: { ...this.ball },
      server: this.server,
      winner: this.winner,
      lastPoint: this.lastPoint,
    };
  }

  /** Test hook: queue a swing for a side as if a phone had sent it. */
  swing(side: Side, kind: ShotKind, intensity = 0.8, aim = 0): void {
    this.pending[side] = { kind, intensity, aim, age: 0 };
    this.startSwingAnimation(side, kind);
  }

  /* ---------------------------------------------------------------- intent */

  private humanIntent(side: Side, hand: HandCommand): void {
    if (hand.shot) {
      this.pending[side] = { kind: hand.shot, intensity: clamp(hand.intensity, 0.3, 1), aim: clamp(hand.aim, -1, 1), age: 0 };
      this.startSwingAnimation(side, hand.shot);
    } else if (this.pending[side]) {
      this.pending[side]!.aim = clamp(hand.aim * 0.5 + hand.moveX * 0.5, -1, 1);
    }
    if (hand.action && this.phase === 'serve' && this.server === side) {
      this.pending[side] = { kind: 'forehand', intensity: 0.7, aim: clamp(hand.aim, -1, 1), age: 0 };
    }
  }

  private startSwingAnimation(side: Side, kind: ShotKind): void {
    const athlete = this.athletes[side];
    athlete.swing = kind === 'smash' ? 'smash' : kind === 'flick' ? 'flick' : kind;
    athlete.swingT = 0;
  }

  private ageSwing(side: Side, dt: number): void {
    const pending = this.pending[side];
    if (!pending) return;
    // The server's swing waits until they reach the service spot.
    if (this.phase === 'serve' && this.server === side) return;
    pending.age += dt;
    if (pending.age > PENDING_WINDOW) {
      this.pending[side] = null;
      if (side === 'player' && this.phase === 'playing' && this.hitter !== 'player') this.noteMissedSwing();
    }
  }

  private noteMissedSwing(): void {
    const { court, reach } = this.spec;
    const athlete = this.athletes.player;
    const dist = Math.hypot(this.ball.x - athlete.x, this.ball.z - athlete.z);
    if (this.ball.z > court.netZ + 1 && this.ball.vz < 0) this.swingNote = 'early';
    else if (dist > reach) this.swingNote = 'reach';
    else this.swingNote = 'late';
  }

  /**
   * One line under the call-out saying why the point ended. Solo speaks to the player
   * ("Too early · wait for the ball"); versus names who erred.
   */
  private pointHint(winner: Side, reason: string): { hint: string; tone: CalloutTone; category: string; error: boolean } {
    const solo = this.mode === 'single';
    const erred = OTHER[winner];
    const tone: CalloutTone = solo ? (winner === 'player' ? 'good' : 'bad') : 'neutral';
    const whose = (side: Side) => (solo && side === 'player' ? 'Your' : side === 'opponent' && solo ? "The CPU's" : `${this.label(side)}'s`);
    const mine = solo && erred === 'player';
    const { court } = this.spec;
    if (reason === 'Net' || reason === 'Short') {
      return { hint: `${whose(erred)} shot didn't clear the net${mine ? ' · swing up and through' : ''}`, tone, category: 'Into the net', error: true };
    }
    if (reason === 'Fault' || reason === 'Double fault') {
      return { hint: `${whose(erred)} serve missed the service box`, tone, category: 'Serve fault', error: true };
    }
    if (reason === 'Out') {
      const wide = Math.abs(this.ball.x) > court.halfWidth && this.ball.z >= 0 && this.ball.z <= court.length;
      const tip = mine ? (wide ? ' · aim more to the middle' : ' · swing a little softer') : '';
      return { hint: `${whose(erred)} shot landed ${wide ? 'wide' : 'long'}${tip}`, tone, category: wide ? 'Wide' : 'Long', error: true };
    }
    // The ball beat the receiver.
    if (mine) {
      const hint =
        this.swingNote === 'early'
          ? 'Too early · wait until the ball is on your side'
          : this.swingNote === 'late'
            ? 'Too late · start the swing as the ball arrives'
            : this.swingNote === 'reach'
              ? 'Out of reach · tilt the phone to run to the ball'
              : 'No swing · swing as the ball comes to you';
      return { hint, tone, category: hint.split(' · ')[0]!, error: false };
    }
    const category = 'Winner';
    return { hint: solo ? 'The CPU could not reach it' : `${this.label(erred)} could not return it`, tone, category, error: false };
  }

  private animate(side: Side, dt: number): void {
    const athlete = this.athletes[side];
    if (athlete.swing) {
      athlete.swingT += dt / SWING_DURATION;
      if (athlete.swingT >= 1) {
        athlete.swing = null;
        athlete.swingT = 1;
      }
    }
    const celebrating = this.phase === 'point' || this.phase === 'matchover';
    const won = celebrating && gameBus.getSnapshot().lastPointTo === side;
    athlete.celebrate = approach(athlete.celebrate, won ? 1 : 0, 3, dt);
    athlete.dejected = approach(athlete.dejected, celebrating && !won ? 1 : 0, 3, dt);
  }

  /* -------------------------------------------------------------- movement */

  private toOwn(side: Side, z: number): number {
    return side === 'player' ? z : this.spec.court.length - z;
  }

  private moveAthletes(hands: Record<Side, HandCommand | null>, dt: number): void {
    const { halfWidth } = this.spec.court;
    const band = this.spec.depthBand;
    for (const side of ['player', 'opponent'] as const) {
      const athlete = this.athletes[side];
      const hand = hands[side];
      const incoming = this.phase === 'playing' && this.hitter !== side ? this.prediction.intercept : null;
      let targetX: number;
      let targetDepth: number;
      if (this.phase === 'serve' && this.server === side) {
        targetX = this.serveX(side);
        targetDepth = band.min + 0.2;
      } else if (this.phase === 'serve') {
        targetX = -this.serveX(OTHER[side]) * 0.9;
        targetDepth = band.home;
      } else if (hand) {
        // Human: tilt steers; when the ball is coming, the athlete is drawn to the intercept
        // so phone play is about timing and aim rather than fine positioning.
        const tiltX = clamp(hand.moveX, -1, 1) * (halfWidth + 0.4) * (side === 'player' ? 1 : -1);
        const tiltDepth = band.home + clamp(hand.moveY, -1, 1) * (band.max - band.min) * 0.45;
        if (incoming) {
          const assist = 0.72;
          targetX = incoming.x * assist + tiltX * (1 - assist);
          targetDepth = clamp(this.toOwn(side, incoming.z), band.min, band.max) + clamp(hand.moveY, -1, 1) * 0.6;
        } else {
          targetX = tiltX;
          targetDepth = tiltDepth;
        }
      } else if (incoming) {
        targetX = incoming.x + this.aiPlan.offsetX;
        targetDepth = clamp(this.toOwn(side, incoming.z), band.min, band.max);
      } else {
        targetX = clamp(-this.athletes[OTHER[side]].x * 0.25, -halfWidth * 0.4, halfWidth * 0.4);
        targetDepth = band.home;
      }
      const targetZ = side === 'player' ? clamp(targetDepth, band.min, band.max) : this.spec.court.length - clamp(targetDepth, band.min, band.max);
      const speed = hand ? this.spec.runSpeed : this.spec.runSpeed * (0.55 + this.tuning.speed / 14);
      const nextX = approach(athlete.x, clamp(targetX, -halfWidth - 1.2, halfWidth + 1.2), speed, dt);
      const nextZ = approach(athlete.z, targetZ, speed * 0.8, dt);
      athlete.vx = (nextX - athlete.x) / Math.max(dt, 1e-4);
      athlete.vz = (nextZ - athlete.z) / Math.max(dt, 1e-4);
      athlete.x = nextX;
      athlete.z = nextZ;
    }
  }

  private idleAthletes(dt: number): void {
    for (const side of ['player', 'opponent'] as const) {
      this.animate(side, dt);
      const athlete = this.athletes[side];
      athlete.vx = 0;
      athlete.vz = 0;
    }
  }

  /* ----------------------------------------------------------------- serve */

  private serveX(side: Side): number {
    const total = this.spec.scoring.kind === 'rally' ? this.points[this.server] : this.points.player + this.points.opponent;
    const even = total % 2 === 0;
    const right = this.spec.court.halfWidth * 0.42;
    // Each player's right is +X for the near side and −X for the far side.
    const x = even ? right : -right;
    return side === 'player' ? x : -x;
  }

  private heldBall(side: Side): Ball {
    const athlete = this.athletes?.[side];
    const facing = side === 'player' ? 1 : -1;
    return {
      x: (athlete?.x ?? 0) + 0.3 * facing,
      y: this.spec.serveHeight,
      z: (athlete?.z ?? (side === 'player' ? 1 : this.spec.court.length - 1)) + 0.35 * facing,
      vx: 0,
      vy: 0,
      vz: 0,
    };
  }

  private beginServe(): void {
    this.rallyShots = 0;
    gameBus.publish({ rally: 0 });
    if (this.winner) return;
    this.phase = 'serve';
    this.paused = false;
    this.serveClock = this.server === 'opponent' && this.mode === 'single' ? 0.9 + this.tuning.reaction : 0;
    this.pending.player = null;
    this.pending.opponent = null;
    this.prediction = { intercept: null, landing: null };
    this.hitter = this.server;
    this.bounces = 0;
    this.ball = this.heldBall(this.server);
    gameFeedback.send(this.server, 'your-turn', 0.35, this.faults ? 'Second serve' : 'Your serve');
    this.publishScore(this.faults ? 'Second serve' : this.server === 'player' ? this.label('player') + ' to serve' : this.label('opponent') + ' to serve');
  }

  private updateServe(dt: number): void {
    this.ball = this.heldBall(this.server);
    const human = this.server === 'player' || this.mode === 'versus';
    if (human) {
      const pending = this.pending[this.server];
      // Wait until the server has walked to the service spot before accepting the serve.
      const settled = Math.abs(this.athletes[this.server].x - this.serveX(this.server)) < 0.25;
      if (pending && settled) {
        this.pending[this.server] = null;
        this.serve(this.server, pending.intensity, pending.aim);
      }
      return;
    }
    this.serveClock -= dt;
    if (this.serveClock <= 0) {
      this.startSwingAnimation('opponent', 'smash');
      this.serve('opponent', 0.65 + this.rng() * 0.1, this.rng() * 0.4);
    }
  }

  private serve(side: Side, intensity: number, aim: number): void {
    this.rallyShots = 1;
    matchLog.shot(side);
    gameBus.publish({ rally: 1 });
    const { court } = this.spec;
    const dir = side === 'player' ? 1 : -1;
    const serverX = this.serveX(side);
    const crossX = -serverX;
    const shortLine = court.shortServiceLine ?? 0;
    const depth = shortLine + (court.serviceLine - shortLine) * (0.55 + intensity * 0.25);
    const target = {
      x: clamp(crossX + aim * court.halfWidth * 0.15, -court.halfWidth * 0.85, court.halfWidth * 0.85),
      z: court.netZ + dir * depth,
    };
    this.athletes[side].swing = this.spec.id === 'tennis' ? 'serve' : 'flick';
    this.athletes[side].swingT = SWING_CONTACT;
    this.lastQuality = 1;
    this.launch(side, 'serve', target, this.spec.shots.serve, intensity);
    this.serving = true;
    this.phase = 'playing';
    this.publishScore('Serve');
  }

  /* ----------------------------------------------------------------- rally */

  private updateRally(dt: number): void {
    // Contacts are checked before integration so a ball at the racket is never stepped past it.
    for (const side of ['player', 'opponent'] as const) {
      if (this.tryContact(side)) return;
    }
    if (this.mode === 'single') this.driveAi();

    const { court } = this.spec;
    let remaining = dt;
    while (remaining > 1e-6 && this.phase === 'playing') {
      const step = Math.min(1 / 240, remaining);
      remaining -= step;
      const prev = this.ball;
      let next = this.spec.step(prev, step);

      // Net: crossing the net plane below the tape ends the point against the hitter.
      const a = prev.z - court.netZ;
      const b = next.z - court.netZ;
      if (a * b < 0) {
        const f = a / (a - b);
        const y = prev.y + (next.y - prev.y) * f;
        const x = prev.x + (next.x - prev.x) * f;
        if (y < court.netTop && Math.abs(x) < court.halfWidth + 0.5) {
          this.ball = { ...next, z: court.netZ - Math.sign(b) * 0.05, vx: 0, vz: -next.vz * 0.1, vy: Math.min(0, next.vy) };
          this.impact(x, y, court.netZ, 0xffffff, 0.4);
          if (this.serving && this.spec.id === 'tennis') this.fault('Net');
          else this.award(OTHER[this.hitter], 'Net', 'NET');
          return;
        }
      }

      if (next.y <= 0 && next.vy < 0) {
        this.ball = { ...next, y: 0 };
        if (this.groundContact()) return;
        // groundContact applied the bounce (and re-predicted from the post-bounce velocity).
        next = this.ball;
      }
      this.ball = next;

      // Mid-step contact check keeps fast balls from tunnelling past a waiting swing.
      if (this.pending.player && this.tryContact('player')) return;
      if (this.pending.opponent && this.tryContact('opponent')) return;
    }
    const speed = Math.hypot(this.ball.vx, this.ball.vy, this.ball.vz);
    this.frame.heat = clamp(speed / 30, 0, 1);
  }

  /** Returns true when the point ended. */
  private groundContact(): boolean {
    const { court } = this.spec;
    const ball = this.ball;
    const receiver = OTHER[this.hitter];
    const onReceiverHalf = receiver === 'player' ? ball.z < court.netZ : ball.z > court.netZ;
    const inBounds = Math.abs(ball.x) <= court.halfWidth && ball.z >= 0 && ball.z <= court.length;
    this.impact(ball.x, 0.02, ball.z, inBounds ? 0xffffff : 0xff5a5a, 0.3);

    if (!onReceiverHalf) {
      // Landed on the hitter's own side (didn't carry the net).
      if (this.serving && this.spec.id === 'tennis') return this.fault('Short');
      this.award(receiver, 'Short', 'NET');
      return true;
    }

    if (this.bounces === 0) {
      if (this.serving && !this.inServiceArea(ball)) {
        if (this.spec.id === 'tennis') return this.fault(inBounds ? 'Fault' : 'Out');
        this.award(receiver, 'Fault', 'FAULT');
        return true;
      }
      if (!inBounds) {
        this.award(receiver, 'Out', 'OUT');
        return true;
      }
      if (!this.spec.bounce) {
        // Badminton: the shuttle landed in. The hitter wins the rally.
        const call = this.serving ? 'ACE!' : this.lastShot === 'smash' ? 'SMASH WINNER!' : 'WINNER!';
        this.award(this.hitter, 'In', call);
        return true;
      }
      this.bounces = 1;
      this.ball = this.spec.bounce({ ...ball, y: 0 });
      this.recomputePrediction();
      return false;
    }

    // Second bounce on the receiver's side: the hitter wins.
    const call = this.serving ? 'ACE!' : 'WINNER!';
    this.award(this.hitter, 'Winner', call);
    return true;
  }

  private inServiceArea(ball: Ball): boolean {
    const { court } = this.spec;
    const fromNet = Math.abs(ball.z - court.netZ);
    const shortLine = court.shortServiceLine ?? 0;
    const crossSide = Math.sign(ball.x) === Math.sign(-this.serveX(this.hitter)) || Math.abs(ball.x) < 0.05;
    return fromNet >= shortLine && fromNet <= court.serviceLine && Math.abs(ball.x) <= court.halfWidth && crossSide;
  }

  private fault(reason: string): boolean {
    if (this.faults === 0) {
      this.faults = 1;
      this.phase = 'point';
      this.pointClock = 1.6;
      gameBus.callout('FAULT', { hint: `${reason === 'Net' ? 'Into the net' : reason === 'Out' ? 'Long' : 'Missed the box'} · second serve`, tone: 'neutral' });
      gameFeedback.send(this.server, 'miss', 0.5, 'Fault');
      // Same server re-serves; the score does not change.
      this.publishScore(`${reason} · second serve`);
      return true;
    }
    this.faults = 0;
    this.award(OTHER[this.server], 'Double fault', 'DOUBLE FAULT');
    return true;
  }

  /* --------------------------------------------------------------- contact */

  private tryContact(side: Side): boolean {
    const pending = this.pending[side];
    if (!pending || this.phase !== 'playing' || this.lock[side] > 0) return false;
    if (!this.mayStrike(side)) return false;
    const athlete = this.athletes[side];
    const ball = this.ball;
    const { contact, reach } = this.spec;
    const dist = Math.hypot(ball.x - athlete.x, ball.z - athlete.z);
    const maxHeight = pending.kind === 'smash' ? contact.max + 0.5 : contact.max;
    if (dist > reach || ball.y < contact.min || ball.y > maxHeight) return false;

    const reachTerm = (dist / reach) ** 2 * 0.55;
    const heightTerm = (Math.abs(ball.y - contact.ideal) / (contact.max - contact.min)) * 0.35;
    const earlyTerm = Math.max(0, pending.age - 0.22) * 1.4;
    let quality = clamp(1 - reachTerm - heightTerm - earlyTerm, 0, 1);
    if (this.isAi(side)) quality = this.aiQuality(quality, dist / reach);
    const call = quality >= 0.35 ? null : earlyTerm > reachTerm && earlyTerm > heightTerm ? 'EARLY' : reachTerm > heightTerm ? 'STRETCH' : 'MISHIT';
    this.pending[side] = null;
    this.strike(side, pending.kind, pending.intensity, pending.aim, quality, call);
    return true;
  }

  /** The ownership gate. */
  private mayStrike(side: Side): boolean {
    if (this.hitter === side) return false;
    const { court } = this.spec;
    const onOwnHalf = side === 'player' ? this.ball.z < court.netZ : this.ball.z > court.netZ;
    if (!onOwnHalf) return false;
    if (!this.spec.bounce) return this.bounces === 0;
    // Tennis: the serve must bounce before it is returned; rallies allow volleys.
    if (this.serving) return this.bounces === 1;
    return this.bounces <= 1;
  }

  /**
   * The CPU is not a wall: it makes unforced errors, more often under pressure
   * (returning a smash, or stretching wide). Easy ≈ 1 in 4, medium ≈ 1 in 7, hard ≈ 1 in 14.
   */
  private aiQuality(quality: number, stretch: number): number {
    const base = this.difficulty === 'easy' ? 0.24 : this.difficulty === 'hard' ? 0.07 : 0.14;
    const pressure = (this.lastShot === 'smash' ? 2.2 : 1) * (1 + Math.max(0, stretch - 0.5) * 1.6);
    const roll = (this.rng() + 1) / 2;
    if (roll < base * pressure) return 0.05 + ((this.rng() + 1) / 2) * 0.15;
    return clamp(quality - this.tuning.error * 0.3, 0, 1);
  }

  private isAi(side: Side): boolean {
    return side === 'opponent' && this.mode === 'single';
  }

  private strike(side: Side, kind: ShotKind, intensity: number, aim: number, quality: number, call: string | null): void {
    this.rallyShots += 1;
    matchLog.shot(side);
    gameBus.publish({ rally: this.rallyShots });
    const { court, contact } = this.spec;
    let shot: RallyShot = kind;
    // A "smash" needs a high ball. From low it becomes a lifted clear instead of a guaranteed error.
    if (kind === 'smash' && this.ball.y < contact.smashMin) shot = 'clear';
    const profile = this.spec.shots[shot];
    const dir = side === 'player' ? 1 : -1;
    const half = court.length - court.netZ;
    const depth = clamp(profile.depth + (intensity - 0.6) * 0.12, 0.08, 0.95);
    const lateral = clamp(aim, -1, 1) * court.halfWidth * 0.72 * dir;
    const shotBias = shot === 'forehand' ? -0.15 : shot === 'backhand' ? 0.15 : 0;
    const error = executionError(quality, this.spec.errorScale, this.rng);
    const target = {
      x: clamp(lateral + shotBias * court.halfWidth * dir, -court.halfWidth * 0.86, court.halfWidth * 0.86) + error.x,
      z: court.netZ + dir * (depth * half + error.z),
    };
    if (quality < 0.25) {
      // A true mishit has a visible, explainable outcome: framed wide, sailed long, or into the net.
      const roll = (this.rng() + 1) / 2;
      if (roll < 0.4) target.x = Math.sign(target.x || 1) * (court.halfWidth + 0.4 + roll * 2);
      else if (roll < 0.75) target.z = court.netZ + dir * (half + 0.5 + roll);
      else target.z = court.netZ - dir * 0.6;
    }
    this.lastQuality = quality;
    this.launch(side, shot, target, profile, intensity);
    // Sync the body to the hit: whatever moment the gesture arrived, the racket is at the contact
    // frame of its stroke exactly when the ball leaves, then follows through.
    const athlete = this.athletes[side];
    athlete.swing =
      shot === 'smash' || (shot === 'clear' && this.spec.id === 'badminton')
        ? 'smash'
        : shot === 'flick' || shot === 'backhand' || shot === 'forehand'
          ? shot
          : (athlete.swing ?? 'forehand');
    athlete.swingT = SWING_CONTACT;
    this.serving = false;
    this.lock[side] = 0.25;
    const label = shotLabel(shot, this.spec.id);
    if (call && !this.isAi(side)) gameBus.callout(call);
    else if (shot === 'smash') gameBus.callout('SMASH!');
    gameFeedback.send(side, 'hit', clamp(0.45 + intensity * 0.5, 0, 1), label);
    inputFor(SLOT[side]).noteHit();
    this.publishScore(label);
  }

  private launch(side: Side, shot: RallyShot, target: { x: number; z: number }, profile: ShotProfile, intensity: number): void {
    const { court } = this.spec;
    const flight = profile.flight * (1.12 - clamp(intensity, 0, 1) * 0.24);
    const solved = solveShot({
      start: { ...this.ball },
      target,
      groundY: 0,
      flightTime: flight,
      step: this.spec.step,
      gravity: this.spec.gravity,
      net: { z: court.netZ, top: court.netTop, margin: shot === 'smash' ? 0.12 : 0.25 },
      maxSpeed: profile.maxSpeed,
    });
    this.ball = { ...this.ball, vx: solved.vx, vy: solved.vy, vz: solved.vz };
    this.hitter = side;
    this.bounces = 0;
    this.lastShot = shot;
    this.swingNote = 'none';
    this.recomputePrediction();
    const color = shot === 'smash' ? 0xffd166 : side === 'player' ? this.spec.colors.player : this.spec.colors.opponent;
    this.impact(this.ball.x, this.ball.y, this.ball.z, color, shot === 'smash' ? 1 : 0.6);
    this.frame.kick = shot === 'smash' ? 0.6 : 0.15;
    if (side === 'opponent' && this.mode === 'single') this.planAi();
  }

  /* -------------------------------------------------------------------- AI */

  private planAi(): void {
    const tuning = this.tuning;
    this.aiPlan.offsetX = this.rng() * tuning.error * 0.8;
    this.aiPlan.swingAt = 0.5 + this.rng() * tuning.error * 0.25;
  }

  private driveAi(): void {
    if (this.hitter === 'opponent' || this.pending.opponent) return;
    if (!this.mayStrike('opponent')) return;
    const athlete = this.athletes.opponent;
    const ball = this.ball;
    const { contact, reach } = this.spec;
    const dist = Math.hypot(ball.x - athlete.x, ball.z - athlete.z);
    const descending = ball.vy < 0 || ball.y <= contact.ideal;
    if (dist > reach * 0.95 || ball.y > contact.max + 0.4 || ball.y < contact.min + 0.05) return;
    if (!descending && ball.y > contact.ideal + 0.6) return;
    // Pick a shot.
    const tuning = this.tuning;
    let kind: ShotKind = ball.x > athlete.x ? 'backhand' : 'forehand';
    const roll = (this.rng() + 1) / 2;
    if (ball.y > contact.smashMin + 0.3 && roll < tuning.smashChance * 2) kind = 'smash';
    else if (roll > 0.86) kind = 'flick';
    // Aim away from the human, with difficulty-scaled accuracy.
    const away = this.athletes.player.x > 0 ? -1 : 1;
    const aim = clamp(away * (0.55 + this.rng() * 0.3) * -1, -1, 1);
    this.pending.opponent = { kind, intensity: 0.55 + (1 - tuning.error) * 0.35, aim, age: 0.05 + tuning.error * 0.25 };
    this.startSwingAnimation('opponent', kind);
  }

  /* ------------------------------------------------------------ prediction */

  private recomputePrediction(): void {
    const receiver = OTHER[this.hitter];
    const { court, contact } = this.spec;
    let ball = { ...this.ball };
    let bounces = this.bounces;
    let landing: { x: number; z: number } | null = null;
    let best: Prediction['intercept'] = null;
    let bestScore = Number.POSITIVE_INFINITY;
    const dt = 1 / 60;
    for (let t = 0; t < 3.2; t += dt) {
      const next = this.spec.step(ball, dt);
      if (next.y <= 0 && next.vy < 0) {
        if (!landing) landing = { x: next.x, z: next.z };
        if (!this.spec.bounce) break;
        bounces += 1;
        if (bounces >= 2) break;
        ball = this.spec.bounce({ ...next, y: 0 });
        continue;
      }
      ball = next;
      const onSide = receiver === 'player' ? ball.z < court.netZ - 0.3 : ball.z > court.netZ + 0.3;
      const bounceOk = !this.spec.bounce ? true : this.serving ? bounces === 1 : true;
      if (onSide && bounceOk && ball.y >= contact.min && ball.y <= contact.max) {
        // Prefer a comfortable height, after the bounce in tennis, not too close to the net.
        const score = Math.abs(ball.y - contact.ideal) + (this.spec.bounce && bounces === 0 ? 0.6 : 0) + t * 0.05;
        if (score < bestScore) {
          bestScore = score;
          best = { x: ball.x, z: ball.z, y: ball.y, t };
        }
      }
    }
    this.prediction = { intercept: best, landing };
  }

  /* --------------------------------------------------------------- scoring */

  private award(winner: Side, reason: string, call: string): void {
    const loser = OTHER[winner];
    this.lastPoint = { winner, reason, hitter: this.hitter, shot: this.lastShot, quality: this.lastQuality };
    this.phase = 'point';
    this.pointClock = 1.6;
    this.pending.player = null;
    this.pending.opponent = null;
    this.prediction = { intercept: null, landing: null };
    this.serving = false;
    this.faults = 0;
    inputFor(1).notePoint(`${winner} (${reason}; last hit by ${this.hitter})`);
    const solo = this.mode === 'single';
    const explained = this.pointHint(winner, reason);
    // From the player's side, being aced or passed is a miss, not a celebration.
    const shown = solo && winner === 'opponent' && (reason === 'Winner' || reason === 'In') ? (call === 'ACE!' ? 'ACE' : 'MISSED') : call;
    gameBus.callout(shown, { hint: explained.hint, tone: explained.tone });
    const category = call === 'ACE!' && explained.category === 'Winner' ? 'Ace' : explained.category;
    matchLog.point({ winner, category, hint: explained.hint, error: explained.error, rally: this.rallyShots });

    let matchWon = false;
    let context = '';
    if (this.spec.scoring.kind === 'rally') {
      this.points[winner] += 1;
      // Badminton: the rally winner serves next.
      this.server = winner;
      const { points, cap } = this.spec.scoring;
      const a = this.points[winner];
      const b = this.points[loser];
      if ((a >= points && a - b >= 2) || a >= cap) matchWon = true;
      else if (a >= points - 1 && a > b) context = `${this.label(winner)} game point`;
    } else {
      const result = tennisPoint(this.points, winner);
      this.points = result.points;
      if (result.gameWon) {
        this.games[winner] += 1;
        this.points = { player: 0, opponent: 0 };
        this.server = OTHER[this.server];
        gameBus.callout(`GAME · ${this.label(winner).toUpperCase()}`);
        if (this.games[winner] >= this.spec.scoring.games) matchWon = true;
      }
      if (this.points.player >= 3 && this.points.player === this.points.opponent) context = 'Deuce';
    }

    gameFeedback.send(winner, matchWon ? 'match-won' : 'point-won', matchWon ? 1 : 0.8, reason);
    gameFeedback.send(loser, matchWon ? 'match-lost' : 'point-lost', 0.5, reason);

    if (matchWon) {
      this.winner = winner;
      this.phase = 'matchover';
      this.publishScore(`${this.label(winner)} won`, { winner, lastPointTo: winner, context: '' });
      return;
    }
    this.publishScore(`${reason} · ${this.label(winner)} point`, { lastPointTo: winner, context });
  }

  private settleBall(dt: number): void {
    if (this.ball.y > 0 || Math.abs(this.ball.vz) > 0.05) {
      let next = this.spec.step(this.ball, dt);
      if (next.y <= 0) next = this.spec.bounce ? this.spec.bounce({ ...next, y: 0 }) : { ...next, y: 0, vx: 0, vy: 0, vz: 0 };
      if (Math.hypot(next.vx, next.vz) < 0.3 && next.y <= 0.01) next = { ...next, vx: 0, vy: 0, vz: 0, y: 0 };
      this.ball = { ...next, vx: next.vx * 0.995, vz: next.vz * 0.995 };
    }
  }

  /* ------------------------------------------------------------- lifecycle */

  private start(): void {
    if (this.phase === 'matchover') return;
    if (this.paused) {
      this.paused = false;
      this.publishScore('Play');
      return;
    }
    if (this.phase === 'waiting') this.beginServe();
  }

  private pause(): void {
    if (this.paused || this.phase === 'waiting' || this.phase === 'matchover') return;
    this.paused = true;
    gameBus.publish({ phase: 'paused', detail: 'Paused' });
  }

  private restart(): void {
    matchLog.reset();
    this.points = { player: 0, opponent: 0 };
    this.games = { player: 0, opponent: 0 };
    this.winner = null;
    this.server = 'player';
    this.faults = 0;
    this.paused = false;
    gameBus.publish({ winner: null, lastPointTo: null, context: '' });
    this.beginServe();
  }

  /* --------------------------------------------------------------- output */

  label(side: Side): string {
    if (side === 'player') return this.mode === 'versus' ? 'P1' : 'You';
    return this.mode === 'versus' ? 'P2' : 'CPU';
  }

  private publishScore(detail: string, extra: Partial<Parameters<typeof gameBus.publish>[0]> = {}): void {
    const tennis = this.spec.scoring.kind === 'tennis';
    // Tennis: the big number is games, and the point score (15/30/40/AD) rides alongside it.
    const sub = tennis ? tennisLabels(this.points) : { player: '', opponent: '' };
    const phase: MatchPhase = this.paused ? 'paused' : this.phase === 'point' ? 'point' : this.phase;
    gameBus.publish({
      player: tennis ? this.games.player : this.points.player,
      opponent: tennis ? this.games.opponent : this.points.opponent,
      playerLabel: this.label('player'),
      opponentLabel: this.label('opponent'),
      playerSub: sub.player,
      opponentSub: sub.opponent,
      mode: this.mode,
      phase,
      detail,
      server: this.server,
      speed: Math.round(Math.hypot(this.ball.vx, this.ball.vy, this.ball.vz) * 3.6),
      winner: this.winner,
      context: extra.context ?? gameBus.getSnapshot().context,
      ...extra,
    });
  }

  private athleteFrame(side: Side): RallyAthleteFrame {
    const a = this.athletes[side];
    return {
      x: a.x,
      z: a.z,
      speed: Math.hypot(a.vx, a.vz),
      lateral: Math.sign(a.vx) * Math.min(1, Math.abs(a.vx) / 3),
      swing: a.swing,
      swingT: a.swingT,
      celebrate: a.celebrate,
      dejected: a.dejected,
    };
  }

  private impact(x: number, y: number, z: number, color: number, power: number): void {
    this.frame.impacts.push({ x, y, z, color, power });
  }

  private writeFrame(): void {
    this.frame.ball = this.ball;
    this.frame.ballVisible = true;
    this.frame.live = this.phase === 'playing';
    this.frame.players.player = this.athleteFrame('player');
    this.frame.players.opponent = this.athleteFrame('opponent');
    this.frame.landing = this.phase === 'playing' && this.hitter !== 'player' ? this.prediction.landing : null;
    this.frame.phase = this.paused ? 'paused' : this.phase;
    this.frame.server = this.server;
    if (this.phase === 'playing') {
      gameBus.publish({ speed: Math.round(Math.hypot(this.ball.vx, this.ball.vy, this.ball.vz) * 3.6) });
    }
  }
}

/* ------------------------------------------------------------- tennis maths */

export function tennisPoint(points: Record<Side, number>, winner: Side): { points: Record<Side, number>; gameWon: boolean } {
  const loser = OTHER[winner];
  const next = { ...points };
  if (next[winner] >= 3 && next[loser] >= 3) {
    // Deuce territory: advantage is modelled as a one-point lead.
    if (next[winner] > next[loser]) return { points: next, gameWon: true };
    if (next[loser] > next[winner]) {
      next[loser] -= 1;
      return { points: next, gameWon: false };
    }
    next[winner] += 1;
    return { points: next, gameWon: false };
  }
  next[winner] += 1;
  return { points: next, gameWon: next[winner] >= 4 && next[winner] - next[loser] >= 2 };
}

export function tennisLabels(points: Record<Side, number>): Record<Side, string> {
  const names = ['0', '15', '30', '40'];
  if (points.player >= 3 && points.opponent >= 3) {
    if (points.player === points.opponent) return { player: '40', opponent: '40' };
    return points.player > points.opponent ? { player: 'AD', opponent: '40' } : { player: '40', opponent: 'AD' };
  }
  return { player: names[Math.min(points.player, 3)]!, opponent: names[Math.min(points.opponent, 3)]! };
}

function shotLabel(shot: RallyShot, game: RallySpec['id']): string {
  switch (shot) {
    case 'smash':
      return 'Smash';
    case 'backhand':
      return 'Backhand';
    case 'forehand':
      return 'Forehand';
    case 'flick':
      return game === 'tennis' ? 'Drop shot' : 'Net drop';
    case 'clear':
      return game === 'tennis' ? 'Lob' : 'Clear';
    case 'serve':
      return 'Serve';
  }
}
