import type { Difficulty, PlayMode } from '@motionplay/shared';
import { clamp } from '@motionplay/shared';
import { approach, gameBus, gameCommands, gameFeedback, requestGameAction, type GameSnapshot, type MatchPhase, type Side } from '@/lib/gameBridge';
import { defaultRng, solveShot, type Rng } from '../engine/aim';
import type { Controls, HandCommand, ShotKind } from '../engine/controls';
import type { SwingKind } from '../engine/three/athlete';
import { CRICKET, bounceBall, stepBall, type Ball, type ShotName } from './CricketPhysics';

/* ------------------------------------------------------------------ field */

export const FIELD = {
  /** Batter's crease line; the batter stands just in front of the stumps. */
  batterZ: CRICKET.creaseZ - 0.35,
  /** Ideal contact: just in front of the batter. */
  contactZ: CRICKET.creaseZ + 0.1,
  /** Boundary rope: circle around the middle of the pitch. */
  center: { x: 0, z: CRICKET.length / 2 },
  boundary: 50,
  balls: 12,
  wickets: CRICKET.maxWickets,
  reach: 1.15,
  runTime: 2.6,
  releaseY: 2.15,
} as const;

const FIELDER_SPOTS: Array<[number, number]> = [
  [-14, 24],
  [16, 24],
  [-55, 28],
  [58, 28],
  [-82, 34],
  [102, 22],
  [-32, 50],
  [36, 50],
  [150, 30],
];

export type CricketStep = 'waiting' | 'ready' | 'runup' | 'delivery' | 'hit' | 'result' | 'innings' | 'matchover';

export interface CricketAthlete {
  x: number;
  z: number;
  speed: number;
  lateral: number;
  swing: SwingKind | null;
  swingT: number;
  celebrate: number;
  dejected: number;
}

export interface CricketFrame {
  ball: Ball;
  ballVisible: boolean;
  heat: number;
  batter: CricketAthlete;
  bowler: CricketAthlete;
  keeper: CricketAthlete;
  fielders: CricketAthlete[];
  /** Seconds since the stumps were hit (0 = intact). */
  stumpsHit: number;
  /** Where the delivery will pitch (bowling aid) or where a hit will land. */
  marker: { x: number; z: number } | null;
  impacts: Array<{ x: number; y: number; z: number; color: number; power: number }>;
  kick: number;
  step: CricketStep;
  phase: MatchPhase;
  batting: Side;
  /** Camera wants to follow the ball (after a hit). */
  followBall: boolean;
  mode: PlayMode;
}

interface Innings {
  batting: Side;
  runs: number;
  wickets: number;
  balls: number;
}

interface Swing {
  shot: ShotName;
  intensity: number;
  aim: number;
  age: number;
}

interface Fielder extends CricketAthlete {
  homeX: number;
  homeZ: number;
}

const OTHER: Record<Side, Side> = { player: 'opponent', opponent: 'player' };

export function shotFromKind(kind: ShotKind | null, defend: boolean): ShotName | null {
  if (defend) return 'defend';
  if (!kind) return null;
  if (kind === 'smash') return 'loft';
  if (kind === 'flick') return 'defend';
  if (kind === 'backhand') return 'pull';
  return 'drive';
}

/**
 * Cricket match. Root cause this replaces: the old scene awarded runs from a timing number
 * (`scoreFromContact`) that had nothing to do with where the ball went — a "SIX" could visibly
 * dribble to a fielder. Now the batter's contact launches the ball, the ball flies under real
 * physics, fielders chase and catch it, and runs come only from what the ball actually did:
 * over the rope on the full = 6, along the ground = 4, otherwise runs taken while it is fielded.
 */
export class CricketMatch {
  readonly frame: CricketFrame;
  private step: CricketStep = 'waiting';
  private paused = false;
  private innings: Innings[] = [];
  private target: number;
  private ball: Ball = { x: 0, y: FIELD.releaseY, z: CRICKET.bowlZ, vx: 0, vy: 0, vz: 0 };
  private batterX = 0;
  private bowlerZ = CRICKET.bowlZ + 6;
  private bowlerX = 0;
  private clock = 0;
  private swing: Swing | null = null;
  private swingAnim = { kind: null as SwingKind | null, t: 1 };
  private bowlAnim = { t: 1 };
  private contact = false;
  private bounced = false;
  private hitTime = 0;
  private lofted = false;
  private lastShot: ShotName = 'drive';
  private plan = { line: 0, length: 4, pace: 18 };
  private fielders: Fielder[];
  private keeper: Fielder;
  private stumpsHit = 0;
  private resultText = '';
  private aimLine = 0;
  private aimLength = 0;
  private aiWindup = 0;
  private dropChance: number;
  private fielderSpeed: number;

  constructor(
    private readonly difficulty: Difficulty,
    private readonly mode: PlayMode,
    private readonly controls: Controls | null,
    private readonly rng: Rng = defaultRng,
  ) {
    this.target = difficulty === 'easy' ? 20 : difficulty === 'hard' ? 32 : 26;
    this.dropChance = difficulty === 'easy' ? 0.4 : difficulty === 'hard' ? 0.08 : 0.2;
    this.fielderSpeed = difficulty === 'easy' ? 4.6 : difficulty === 'hard' ? 6.6 : 5.6;
    this.fielders = FIELDER_SPOTS.map(([deg, d]) => {
      const a = (deg * Math.PI) / 180;
      const x = Math.sin(a) * d;
      const z = FIELD.batterZ + Math.cos(a) * d;
      return { x, z, homeX: x, homeZ: z, speed: 0, lateral: 0, swing: null, swingT: 1, celebrate: 0, dejected: 0 };
    });
    this.keeper = { x: 0, z: -2.6, homeX: 0, homeZ: -2.6, speed: 0, lateral: 0, swing: null, swingT: 1, celebrate: 0, dejected: 0 };
    this.frame = {
      ball: this.ball,
      ballVisible: false,
      heat: 0,
      batter: this.athlete(0, FIELD.batterZ),
      bowler: this.athlete(0, this.bowlerZ),
      keeper: this.keeper,
      fielders: this.fielders,
      stumpsHit: 0,
      marker: null,
      impacts: [],
      kick: 0,
      step: 'waiting',
      phase: 'waiting',
      batting: 'player',
      followBall: false,
      mode,
    };
    this.innings = [{ batting: 'player', runs: 0, wickets: 0, balls: 0 }];
    gameBus.reset(mode);
    this.publish('Ready', {});
  }

  private get versus(): boolean {
    return this.mode === 'versus';
  }

  private get current(): Innings {
    return this.innings[this.innings.length - 1]!;
  }

  private get batting(): Side {
    return this.current.batting;
  }

  private get bowling(): Side {
    return OTHER[this.batting];
  }

  private isHuman(side: Side): boolean {
    return side === 'player' || this.versus;
  }

  private label(side: Side): string {
    if (this.versus) return side === 'player' ? 'P1' : 'P2';
    return side === 'player' ? 'You' : 'CPU';
  }

  /* ------------------------------------------------------------------- loop */

  update(dt: number): void {
    for (const command of gameCommands.drain()) {
      if (command === 'start') this.start();
      if (command === 'pause') this.pause();
      if (command === 'restart') this.restart();
    }
    const hands: Record<Side, HandCommand | null> = {
      player: this.controls?.read(1, dt, 450) ?? null,
      opponent: this.versus ? (this.controls?.read(2, dt, 450) ?? null) : null,
    };
    if (this.controls?.pauseRequested) {
      if (this.paused) requestGameAction('resume');
      else if (this.step !== 'waiting' && this.step !== 'matchover') requestGameAction('pause');
    }
    if (this.controls?.restartRequested) requestGameAction('restart');
    this.controls?.endFrame();

    if (this.step === 'waiting') {
      if (hands.player?.action || hands.player?.shot) requestGameAction('start');
      this.writeFrame(dt);
      return;
    }
    if (this.step === 'matchover') {
      if (hands.player?.action) requestGameAction('restart');
      this.writeFrame(dt);
      return;
    }
    if (this.paused) {
      this.writeFrame(0);
      return;
    }
    this.advance(hands, dt);
    this.writeFrame(dt);
  }

  dispose(): void {
    this.controls?.dispose();
  }

  /** Test hook. */
  debug() {
    return {
      step: this.step,
      innings: this.innings.map((i) => ({ ...i })),
      target: this.target,
      ball: { ...this.ball },
      result: this.resultText,
      contact: this.contact,
    };
  }

  /** Test hook: script a batting stroke now. */
  bat(shot: ShotName, intensity: number, aim: number): void {
    this.trySwing({ shot, intensity, aim, age: 0 });
  }

  /** Test hook: start immediately (skips the bus round-trip). */
  begin(): void {
    this.start();
  }

  /* ----------------------------------------------------------------- phases */

  private advance(hands: Record<Side, HandCommand | null>, dt: number): void {
    this.clock += dt;
    this.stumpsHit = this.stumpsHit > 0 ? this.stumpsHit + dt : 0;
    this.swingAnim.t = Math.min(1, this.swingAnim.t + dt / 0.45);
    this.bowlAnim.t = Math.min(1, this.bowlAnim.t + dt / 0.6);

    const batHand = hands[this.batting];
    const bowlHand = hands[this.bowling];
    if (batHand) {
      this.batterX = approach(this.batterX, clamp(batHand.moveX, -1, 1) * (CRICKET.halfWidth - 0.6), 3.2, dt);
    }

    if (this.step === 'ready') {
      if (this.clock > 1.1) this.beginRunup();
    } else if (this.step === 'runup') {
      this.updateRunup(bowlHand, dt);
    }
    // A swing can be played as the ball comes — pending swings wait for it.
    if ((this.step === 'delivery' || this.step === 'runup') && batHand?.shot) {
      const shot = shotFromKind(batHand.shot, batHand.defend);
      if (shot) this.trySwing({ shot, intensity: batHand.intensity, aim: batHand.aim, age: 0 });
    } else if (this.step === 'delivery' && batHand?.defend && !this.swing) {
      this.trySwing({ shot: 'defend', intensity: 0.4, aim: 0, age: 0 });
    }

    if (this.step === 'delivery' || this.step === 'hit') this.simulate(dt);
    this.moveFielders(dt);

    if (this.step === 'result' && this.clock > 1.8) this.nextBall();
    if (this.step === 'innings' && this.clock > 2.6) this.beginInnings();
  }

  private start(): void {
    if (this.paused) {
      this.paused = false;
      this.publish(this.step === 'runup' ? `${this.label(this.bowling)} to bowl` : 'Play', {});
      return;
    }
    if (this.step === 'waiting') this.toReady();
  }

  private pause(): void {
    if (this.paused || this.step === 'waiting' || this.step === 'matchover') return;
    this.paused = true;
    this.publish('Paused', { phase: 'paused' });
  }

  private restart(): void {
    this.innings = [{ batting: 'player', runs: 0, wickets: 0, balls: 0 }];
    this.target = this.difficulty === 'easy' ? 20 : this.difficulty === 'hard' ? 32 : 26;
    this.paused = false;
    this.resetField();
    this.publish('New match', { winner: null, lastPointTo: null });
    this.toReady();
  }

  private toReady(): void {
    this.step = 'ready';
    this.clock = 0;
    this.resetField();
    this.publish(`${this.label(this.batting)} batting`, {});
  }

  private resetField(): void {
    this.swing = null;
    this.contact = false;
    this.bounced = false;
    this.lofted = false;
    this.stumpsHit = 0;
    this.bowlerZ = CRICKET.bowlZ + 6;
    this.bowlerX = 0.6;
    this.ball = { x: 0.6, y: FIELD.releaseY, z: CRICKET.bowlZ, vx: 0, vy: 0, vz: 0 };
    for (const f of [...this.fielders, this.keeper]) {
      f.x = f.homeX;
      f.z = f.homeZ;
      f.speed = 0;
      f.celebrate = 0;
      f.dejected = 0;
    }
  }

  private beginRunup(): void {
    this.step = 'runup';
    this.clock = 0;
    this.aimLine = 0;
    this.aimLength = 0;
    if (this.isHuman(this.bowling)) {
      gameFeedback.send(this.bowling, 'your-turn', 0.4, 'Bowl');
      this.publish(`${this.label(this.bowling)} to bowl · tilt to aim, swing to release`, {});
    } else {
      this.aiWindup = 1.1 + (this.difficulty === 'easy' ? 0.5 : 0.2) + Math.abs(this.rng()) * 0.4;
      this.publish(`${this.label(this.bowling)} running in`, {});
    }
    if (this.isHuman(this.batting)) gameFeedback.send(this.batting, 'your-turn', 0.25, 'Ready');
  }

  private updateRunup(hand: HandCommand | null, dt: number): void {
    // Bowler runs in from behind the stumps.
    this.bowlerZ = approach(this.bowlerZ, CRICKET.bowlZ + 0.4, 5.2, dt);
    if (this.isHuman(this.bowling)) {
      // Tilt chooses line and length; the marker shows where it will pitch.
      if (hand) {
        // Bowler faces −Z: their right is physics −x.
        this.aimLine = approach(this.aimLine, -clamp(hand.moveX, -1, 1), 2.4, dt);
        this.aimLength = approach(this.aimLength, clamp(hand.moveY, -1, 1), 2.4, dt);
      }
      this.plan.line = this.aimLine * 0.75;
      this.plan.length = CRICKET.creaseZ + 3.2 - this.aimLength * 2.4;
      if ((hand?.shot || hand?.action) && this.clock > 0.5) {
        const intensity = hand.shot ? hand.intensity : 0.6;
        this.plan.pace = 14 + clamp(intensity, 0, 1) * 13;
        this.release();
      } else if (this.clock > 8) {
        this.plan.pace = 16;
        this.release();
      }
    } else if (this.clock >= this.aiWindup) {
      this.planAi();
      this.release();
    }
  }

  private planAi(): void {
    const e = this.difficulty === 'easy' ? 0.55 : this.difficulty === 'hard' ? 0.18 : 0.34;
    // Aim at the stumps with some variation; good-length balls on hard.
    this.plan.line = clamp(this.rng() * e * 0.9, -0.7, 0.7);
    const goodLength = CRICKET.creaseZ + (this.difficulty === 'hard' ? 3.6 : 3.0);
    this.plan.length = goodLength + this.rng() * (0.8 + e * 1.5);
    this.plan.pace =
      this.difficulty === 'easy' ? 15 + Math.abs(this.rng()) * 3 : this.difficulty === 'hard' ? 22 + Math.abs(this.rng()) * 5 : 18 + Math.abs(this.rng()) * 4;
  }

  private release(): void {
    const start: Ball = { x: this.bowlerX * 0.3, y: FIELD.releaseY, z: CRICKET.bowlZ, vx: 0, vy: 0, vz: 0 };
    const pitchZ = clamp(this.plan.length, CRICKET.creaseZ + 0.6, CRICKET.creaseZ + 7);
    const solved = solveShot({
      start,
      target: { x: this.plan.line, z: pitchZ },
      groundY: 0,
      flightTime: (CRICKET.bowlZ - pitchZ) / this.plan.pace,
      step: stepBall,
      gravity: 9.8,
      maxSpeed: 32,
    });
    this.ball = { ...start, vx: solved.vx, vy: solved.vy, vz: solved.vz };
    this.frame.marker = { x: solved.landing.x, z: solved.landing.z };
    this.step = 'delivery';
    this.clock = 0;
    this.bounced = false;
    this.contact = false;
    this.bowlAnim.t = 0;
    this.publish(`${Math.round(this.plan.pace * 3.6)} km/h`, { speed: Math.round(this.plan.pace * 3.6) });
  }

  /* ---------------------------------------------------------------- batting */

  private trySwing(swing: Swing): void {
    if (this.contact || this.step === 'hit' || this.step === 'result') return;
    if (this.swing && this.swing.age < 0.4) return;
    this.swing = swing;
    this.swingAnim = { kind: swingKind(swing.shot), t: 0 };
    if (this.step === 'delivery') this.checkContact(true);
  }

  /** Contact when the ball reaches the bat while a swing is live. */
  private checkContact(fresh = false): boolean {
    const swing = this.swing;
    if (!swing || this.contact || this.step !== 'delivery') return false;
    const ball = this.ball;
    if (ball.z > FIELD.contactZ + 0.25) return false; // still coming
    if (ball.z < CRICKET.stumpZ + 0.05) return false; // already past the bat
    const dx = Math.abs(ball.x - this.batterX);
    if (dx > FIELD.reach || ball.y > 1.9) {
      if (!fresh) this.swing = null;
      return false;
    }
    // Timing: a swing that waited long was early; contact behind the ideal point is late.
    const lateness = clamp((FIELD.contactZ - ball.z) / (FIELD.contactZ - CRICKET.stumpZ), 0, 1);
    const earliness = clamp((swing.age - 0.06) / 0.3, 0, 1);
    const timing = 1 - Math.max(lateness, earliness);
    const quality = clamp(timing * 0.72 + (1 - dx / FIELD.reach) * 0.28, 0, 1);
    this.strike(swing, quality, lateness - earliness);
    return true;
  }

  private strike(swing: Swing, quality: number, timingBias: number): void {
    this.contact = true;
    this.swing = null;
    this.hitTime = 0;
    this.bounced = false;
    this.step = 'hit';
    this.clock = 0;
    this.frame.marker = null;

    this.lastShot = swing.shot;
    const intensity = clamp(swing.intensity, 0.2, 1);
    let speed: number;
    let elevation: number;
    let heading: number;
    if (swing.shot === 'defend') {
      speed = 3 + intensity * 3;
      elevation = -0.12;
      heading = swing.aim * 0.5;
    } else {
      speed = (16 + intensity * 16) * (0.45 + quality * 0.55);
      elevation = swing.shot === 'loft' ? 0.62 : swing.shot === 'pull' ? 0.3 : 0.07;
      const base = swing.shot === 'pull' ? -1.35 : 0;
      // Aim steers the stroke; early timing drags it leg-side (−x), late pushes it off-side (+x).
      heading = base + swing.aim * (swing.shot === 'pull' ? 0.5 : 0.75) + timingBias * 0.7;
    }
    if (quality < 0.25 && swing.shot !== 'defend') {
      // Edge: the ball flies fine behind the wicket, slower and higher.
      heading = Math.PI - 0.25 * Math.sign(timingBias || 1) + this.rng() * 0.25;
      speed *= 0.55;
      elevation = 0.28 + Math.abs(this.rng()) * 0.2;
      gameBus.callout('EDGE!');
    }
    heading += this.rng() * (1 - quality) * 0.18;
    this.lofted = elevation > 0.25;
    const horizontal = Math.cos(elevation) * speed;
    this.ball = {
      x: this.ball.x,
      y: Math.max(0.45, this.ball.y),
      z: this.ball.z,
      vx: Math.sin(heading) * horizontal,
      vy: Math.sin(elevation) * speed,
      vz: Math.cos(heading) * horizontal,
    };
    this.frame.impacts.push({ x: this.ball.x, y: this.ball.y, z: this.ball.z, color: 0xfff1c4, power: quality });
    this.frame.kick = 0.25 + quality * 0.35;
    gameFeedback.send(this.batting, 'hit', clamp(0.4 + quality * 0.6, 0, 1), swing.shot);
    if (quality > 0.8 && swing.shot !== 'defend') gameBus.callout('PERFECT!');
    this.publish(quality > 0.8 ? 'Middled it!' : quality > 0.5 ? 'Good contact' : 'Thick edge', {});
  }

  /* ---------------------------------------------------------------- physics */

  private simulate(dt: number): void {
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    for (let i = 0; i < steps; i += 1) {
      if (this.step !== 'delivery' && this.step !== 'hit') return;
      if (this.swing) this.swing.age += h;
      const prev = this.ball;
      let next = this.step === 'hit' ? fieldStep(prev, h) : stepBall(prev, h);
      if (this.step === 'hit' && next.y <= 0.001 && next.vy < 0 && next.vy > -1.2) {
        // Too little bounce left: the ball is now rolling, not hopping.
        if (!this.bounced) this.onFirstBounce(next);
        this.bounced = true;
        next = { ...next, y: 0, vy: 0 };
      } else if (next.y <= 0 && next.vy < 0) {
        next = bounceBall(next);
        if (this.step === 'hit') {
          if (!this.bounced) this.onFirstBounce(next);
          this.bounced = true;
        } else {
          this.bounced = true;
          this.frame.impacts.push({ x: next.x, y: 0.02, z: next.z, color: 0xd8c49a, power: 0.2 });
        }
      }
      if (this.step === 'hit' && next.y <= 0.001 && next.vy === 0) next = roll(next, h);
      this.ball = next;

      if (this.step === 'delivery') {
        if (this.checkContact()) continue;
        if (this.hitsStumps(prev, next)) {
          this.wicket('BOWLED!', 'Bowled');
          return;
        }
        if (next.z < -2.2 || this.clock > 4) {
          this.keeperTakes();
          return;
        }
        if (this.swing && this.swing.age > 0.4) this.swing = null;
      } else {
        this.hitTime += h;
        if (this.checkCatch()) return;
        const d = Math.hypot(next.x - FIELD.center.x, next.z - FIELD.center.z);
        if (d >= FIELD.boundary) {
          if (this.bounced) this.runs(4, 'FOUR!', 'Four');
          else this.runs(6, 'SIX!', 'Six');
          return;
        }
        if (this.checkCollect()) return;
      }
    }
  }

  private hitsStumps(prev: Ball, next: Ball): boolean {
    const plane = CRICKET.stumpZ;
    if (!(prev.z > plane && next.z <= plane)) return false;
    const f = (prev.z - plane) / (prev.z - next.z);
    const x = prev.x + (next.x - prev.x) * f;
    const y = prev.y + (next.y - prev.y) * f;
    return Math.abs(x) < 0.13 && y < CRICKET.stumpHeight + 0.04;
  }

  private onFirstBounce(ball: Ball): void {
    this.frame.impacts.push({ x: ball.x, y: 0.02, z: ball.z, color: 0xc6f54e, power: 0.3 });
  }

  private checkCatch(): boolean {
    if (this.bounced || this.ball.y > 2.6 || this.ball.y < 0.15 || this.hitTime < 0.25) return false;
    for (const f of [...this.fielders, this.keeper]) {
      if (Math.hypot(f.x - this.ball.x, f.z - this.ball.z) < 1.1) {
        const dropped = (this.rng() + 1) / 2 < this.dropChance;
        if (dropped) {
          gameBus.callout('DROPPED!');
          this.ball = { ...this.ball, vx: this.ball.vx * 0.2, vy: Math.abs(this.ball.vy) * 0.1, vz: this.ball.vz * 0.2 };
          this.bounced = true;
          return false;
        }
        f.celebrate = 1.2;
        this.wicket('CAUGHT!', 'Caught');
        return true;
      }
    }
    return false;
  }

  private checkCollect(): boolean {
    const slow = Math.hypot(this.ball.vx, this.ball.vz) < 0.6 && this.ball.y < 0.05;
    for (const f of this.fielders) {
      const pace = Math.hypot(this.ball.vx, this.ball.vz);
      // A fielder stops anything within reach unless it is genuinely hammered past them.
      if (Math.hypot(f.x - this.ball.x, f.z - this.ball.z) < 1.0 && this.ball.y < 1.2 && this.hitTime > 0.2 && pace < 24) {
        this.collected();
        return true;
      }
    }
    if (this.hitTime > 10 || (slow && this.hitTime > 8)) {
      this.collected();
      return true;
    }
    return false;
  }

  private collected(): void {
    const runs = this.lastShot === 'defend' ? (this.hitTime > 4.5 ? 1 : 0) : Math.min(3, Math.floor(this.hitTime / FIELD.runTime));
    if (runs === 0) this.dot('Fielded · no run');
    else this.runs(runs, runs === 1 ? '1 RUN' : `${runs} RUNS`, runs === 1 ? 'Single' : `${runs} runs`);
  }

  private keeperTakes(): void {
    this.dot(this.swing ? 'Beaten!' : 'Left alone');
  }

  /* --------------------------------------------------------------- fielding */

  private moveFielders(dt: number): void {
    // Bowler follows through after release.
    if (this.step === 'delivery' || this.step === 'hit') this.bowlerZ = approach(this.bowlerZ, CRICKET.bowlZ - 2.5, 4, dt);
    if (this.step !== 'hit') {
      for (const f of this.fielders) this.walk(f, f.homeX, f.homeZ, 2.5, dt);
      this.walk(this.keeper, this.keeper.homeX, this.keeper.homeZ, 2, dt);
      return;
    }
    const target = this.chaseTarget();
    const ranked = [...this.fielders].sort(
      (a, b) => Math.hypot(a.x - target.x, a.z - target.z) - Math.hypot(b.x - target.x, b.z - target.z),
    );
    const reaction = this.hitTime > 0.3;
    ranked.forEach((f, i) => {
      if (reaction && i < 2) this.walk(f, target.x, target.z, this.fielderSpeed * (i === 0 ? 1 : 0.8), dt);
      else this.walk(f, f.homeX, f.homeZ, 1.5, dt);
    });
  }

  /** Where the chasing fielder heads: the landing point while airborne, else ahead of the ball. */
  private chaseTarget(): { x: number; z: number } {
    if (!this.bounced) {
      let b = this.ball;
      for (let i = 0; i < 1200; i += 1) {
        const n = fieldStep(b, 1 / 120);
        if (n.y <= 1.2 && n.vy < 0) return { x: n.x, z: n.z };
        b = n;
      }
    }
    return { x: this.ball.x + this.ball.vx * 0.6, z: this.ball.z + this.ball.vz * 0.6 };
  }

  private walk(f: Fielder, x: number, z: number, speed: number, dt: number): void {
    const dx = x - f.x;
    const dz = z - f.z;
    const d = Math.hypot(dx, dz);
    const move = Math.min(d, speed * dt);
    if (d > 1e-3) {
      f.x += (dx / d) * move;
      f.z += (dz / d) * move;
    }
    f.speed = dt > 0 ? move / dt : 0;
    f.lateral = d > 1e-3 ? dx / d : 0;
    f.celebrate = Math.max(0, f.celebrate - dt);
  }

  /* ---------------------------------------------------------------- results */

  private runs(n: number, call: string, text: string): void {
    this.current.runs += n;
    this.current.balls += 1;
    gameBus.callout(call);
    if (n >= 4) {
      gameFeedback.send(this.batting, 'boundary', 1, text);
      this.frame.kick = 0.6;
    }
    this.finishBall(`${text} · ${this.label(this.batting)}`, this.batting);
  }

  private dot(text: string): void {
    this.current.balls += 1;
    gameBus.callout('DOT BALL');
    this.finishBall(text, null);
  }

  private wicket(call: string, how: string): void {
    this.current.wickets += 1;
    this.current.balls += 1;
    if (how === 'Bowled') this.stumpsHit = 0.001;
    gameBus.callout(call);
    gameFeedback.send(this.batting, 'wicket', 1, how);
    gameFeedback.send(this.bowling, 'wicket', 0.9, how);
    this.frame.kick = 0.5;
    this.finishBall(`${how}! ${this.label(this.batting)} out`, this.bowling);
  }

  private finishBall(text: string, credit: Side | null): void {
    this.resultText = text;
    this.step = 'result';
    this.clock = 0;
    this.swing = null;
    this.frame.marker = null;
    const winner = this.inningsOver();
    if (winner !== undefined) {
      this.endInnings(text);
      return;
    }
    this.publish(text, { lastPointTo: credit });
  }

  /** Returns undefined if the innings continues. */
  private inningsOver(): Side | null | undefined {
    const inn = this.current;
    const chasing = !this.versus || this.innings.length === 2;
    if (chasing && inn.runs >= this.target) return inn.batting;
    if (inn.wickets >= FIELD.wickets || inn.balls >= FIELD.balls) return null;
    return undefined;
  }

  private endInnings(text: string): void {
    if (this.versus && this.innings.length === 1) {
      this.target = this.current.runs + 1;
      this.step = 'innings';
      this.clock = 0;
      gameBus.callout('INNINGS BREAK');
      this.publish(`${text} · ${this.label('opponent')} needs ${this.target}`, {});
      return;
    }
    // Match decided.
    const inn = this.current;
    const batterWon = inn.runs >= this.target;
    const tie = this.versus && inn.runs === this.target - 1;
    const winner: Side | null = tie ? null : batterWon ? inn.batting : OTHER[inn.batting];
    this.step = 'matchover';
    gameBus.callout(tie ? 'TIE!' : `${this.label(winner!).toUpperCase()} WIN!`);
    if (winner) {
      gameFeedback.send(winner, 'match-won', 1, 'Won');
      gameFeedback.send(OTHER[winner], 'match-lost', 0.5, 'Lost');
    }
    this.publish(tie ? 'Match tied' : `${this.label(winner!)} won`, { phase: 'matchover', winner: winner ?? 'player' });
  }

  private beginInnings(): void {
    this.innings.push({ batting: 'opponent', runs: 0, wickets: 0, balls: 0 });
    this.batterX = 0;
    this.toReady();
  }

  private nextBall(): void {
    this.toReady();
  }

  /* ------------------------------------------------------------------ output */

  private athlete(x: number, z: number): CricketAthlete {
    return { x, z, speed: 0, lateral: 0, swing: null, swingT: 1, celebrate: 0, dejected: 0 };
  }

  private writeFrame(dt: number): void {
    const f = this.frame;
    f.ball = this.ball;
    f.ballVisible = this.step === 'delivery' || this.step === 'hit' || this.step === 'result';
    f.heat = this.step === 'hit' ? clamp(Math.hypot(this.ball.vx, this.ball.vy, this.ball.vz) / 30, 0, 1) : 0.15;
    const batterCelebrates = this.step === 'result' && this.resultText.startsWith('Six') ? 1 : 0;
    f.batter = {
      x: this.batterX,
      z: FIELD.batterZ,
      speed: 0,
      lateral: 0,
      swing: this.swingAnim.t < 1 ? this.swingAnim.kind : null,
      swingT: this.swingAnim.t,
      celebrate: batterCelebrates,
      dejected: this.step === 'result' && this.resultText.includes(' out') ? 1 : 0,
    };
    const runningIn = this.step === 'runup';
    f.bowler = {
      x: this.bowlerX,
      z: this.bowlerZ,
      speed: runningIn ? 5 : this.step === 'delivery' ? 2.5 : 0,
      lateral: 0,
      swing: this.bowlAnim.t < 1 ? 'bowl' : null,
      swingT: this.bowlAnim.t,
      celebrate: this.step === 'result' && this.resultText.includes(' out') ? 1 : 0,
      dejected: 0,
    };
    f.keeper = this.keeper;
    f.fielders = this.fielders;
    f.stumpsHit = this.stumpsHit;
    if (this.step === 'runup' && this.isHuman(this.bowling)) {
      f.marker = { x: this.plan.line, z: clamp(this.plan.length, CRICKET.creaseZ + 0.6, CRICKET.creaseZ + 7) };
    }
    f.step = this.step;
    f.phase = this.paused ? 'paused' : busPhase(this.step);
    f.batting = this.batting;
    f.followBall = this.step === 'hit' || (this.step === 'result' && this.contact);
    void dt;
  }

  private publish(detail: string, extra: Partial<GameSnapshot>): void {
    const scores = this.versus
      ? {
          player: this.innings.find((i) => i.batting === 'player')?.runs ?? 0,
          opponent: this.innings.find((i) => i.batting === 'opponent')?.runs ?? 0,
        }
      : { player: this.current.runs, opponent: this.target };
    gameBus.publish({
      ...scores,
      phase: this.paused ? 'paused' : busPhase(this.step),
      detail,
      mode: this.mode,
      playerLabel: this.versus ? 'P1' : 'You',
      opponentLabel: this.versus ? 'P2' : 'Target',
      server: this.batting,
      context: this.context(),
      ...(this.step === 'matchover' ? {} : { winner: null }),
      ...extra,
    });
  }

  private context(): string {
    const inn = this.current;
    const left = FIELD.balls - inn.balls;
    const overs = `${Math.floor(inn.balls / 6)}.${inn.balls % 6}`;
    const score = `${this.label(inn.batting)} ${inn.runs}/${inn.wickets} (${overs} ov)`;
    const chasing = !this.versus || this.innings.length === 2;
    if (!chasing) return `${score} · setting a target`;
    const need = this.target - inn.runs;
    if (need <= 0 || this.step === 'matchover') return score;
    return `${score} · need ${need} off ${left}`;
  }
}

/** Flight of a struck ball: lighter air drag than the bowled delivery (a well-struck ball carries). */
export function fieldStep(ball: Ball, dt: number): Ball {
  const speed = Math.hypot(ball.vx, ball.vy, ball.vz);
  const drag = 0.0055 * speed;
  const vx = ball.vx - ball.vx * drag * dt;
  const vy = ball.vy - ball.vy * drag * dt - 9.8 * dt;
  const vz = ball.vz - ball.vz * drag * dt;
  return { x: ball.x + vx * dt, y: ball.y + vy * dt, z: ball.z + vz * dt, vx, vy, vz };
}

/** Outfield rolling resistance. */
function roll(ball: Ball, dt: number): Ball {
  const v = Math.hypot(ball.vx, ball.vz);
  if (v < 1e-3) return { ...ball, y: 0, vy: 0, vx: 0, vz: 0 };
  const next = Math.max(0, v - (0.9 + v * 0.12) * dt);
  const k = next / v;
  return { ...ball, y: 0, vy: 0, vx: ball.vx * k, vz: ball.vz * k };
}

function busPhase(step: CricketStep): MatchPhase {
  switch (step) {
    case 'waiting':
      return 'waiting';
    case 'ready':
    case 'runup':
      return 'serve';
    case 'delivery':
    case 'hit':
      return 'playing';
    case 'result':
    case 'innings':
      return 'point';
    case 'matchover':
      return 'matchover';
  }
}

function swingKind(shot: ShotName): SwingKind {
  return shot;
}

