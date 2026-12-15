import type { Difficulty, PlayMode } from '@motionplay/shared';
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
  type GameSnapshot,
  type MatchPhase,
} from '@/lib/gameBridge';
import type { Controls, HandCommand } from '../engine/controls';
import { createOpponent, opponentStrike, trackOpponent, type OpponentAnim, type OpponentState } from './TableTennisAI';
import { getTableAudio, type TableSound } from './TableTennisAudio';
import {
  TABLE,
  STRIKE_REACH,
  emptyFacts,
  hitAssistReady,
  onBounce,
  racketBallDistance,
  ruleDead,
  ruleNet,
  serveStrike,
  serverFor,
  stepTableTennis,
  strike,
  sweptCanStrike,
  tossBall,
  winnerOf,
  type Ball,
  type RallyFacts,
  type Ruling,
  type Side,
  type TableShot,
} from './TableTennisPhysics';

/**
 * How long a swing stays armed waiting for a legal contact. Short on purpose: a swing only
 * counts when it meets the ball, so swinging early (ball still on the far side) is an air shot.
 */
const PENDING_WINDOW = 0.45;
/** A swing may start this long before the incoming ball crosses the net (covers phone latency). */
const ARM_LEAD = 0.12;
/** Cooldown after a successful hit (or fully expired miss). */
const STROKE_COOLDOWN = 0.12;
/** Gesture freshness window: a swing older than this is never applied. */
const SWING_WINDOW_MS = 520;
/**
 * Hit-stop: the rally holds for a few frames when the player's bat meets the ball, so the eye
 * registers the contact (the bat visibly arrives on the ball) before it flies off.
 */
const HIT_STOP = 0.06;
const SERVE_HIT_STOP = 0.04;
/**
 * Hitting zone depth (distance from the end line toward the net). An armed swing waits for the
 * ball to arrive here rather than snatching it near the net, out of the bat's reach on screen.
 */
const HIT_ZONE = 0.8;

export interface TableFrame {
  ball: Ball;
  trail: Array<{ x: number; y: number; z: number }>;
  playerX: number;
  playerY: number;
  playerAngle: number;
  strokeKind: TableShot | null;
  /** Seconds since an air shot (swing that never met the ball) started. */
  strokeAge: number;
  /** Seconds a swing has been armed waiting for the ball, or −1. The bat draws back meanwhile. */
  armedAge: number;
  /** Seconds since the player's bat last met the ball, and where (physics coordinates). */
  contactAge: number;
  contact: { x: number; y: number; z: number };
  contactSeq: number;
  /** True when the ball is the player's to play (struck by the far side, heading to the near half). */
  incoming: boolean;
  opponentX: number;
  opponentAnim: OpponentAnim;
  opponentSwing: number;
  opponentHand: 'forehand' | 'backhand';
  impact: number;
  phase: MatchPhase;
  mode: PlayMode;
}

interface PendingSwing {
  kind: TableShot;
  intensity: number;
  angle: number;
  age: number;
}

const OTHER: Record<Side, Side> = { player: 'opponent', opponent: 'player' };

/** What Player 1's last attempt at the incoming ball was, so a lost point can say why. */
type SwingNote = 'none' | 'early' | 'late' | 'reach';

/**
 * Table tennis match: official rules (TableTennisPhysics) + two independent hands.
 * Player 1 is always the near end. Player 2 (versus) or the CPU (solo) is the far end.
 * Every contact records its hitter, and every ruling is judged from that hitter's facts,
 * so a point can only go to the side that earned it.
 */
export class TableTennisMatch {
  readonly frame: TableFrame;
  private readonly opponent: OpponentState;
  private ball: Ball;
  private prevBall: Ball;
  private facts: RallyFacts = emptyFacts('rally', 'player');
  private phase: MatchPhase = 'waiting';
  private paused = false;
  private scores = { player: 0, opponent: 0 };
  private server: Side = 'player';
  private aimX = 0;
  private angle = 0;
  private height = 0;
  private opponentAngle = 0;
  private serveClock = 0;
  private pointClock = 0;
  private cooldown: Record<Side, number> = { player: 0, opponent: 0 };
  private still = 0;
  private time = 0;
  private justSwung = false;
  private pending: Record<Side, PendingSwing | null> = { player: null, opponent: null };
  private rallyHits = 0;
  private hitStop = 0;
  private swingNote: SwingNote = 'none';

  constructor(
    private readonly difficulty: Difficulty,
    private readonly mode: PlayMode = 'single',
    private readonly controls: Controls | null = null,
  ) {
    this.opponent = createOpponent();
    this.ball = tossBall('player', 0);
    this.prevBall = this.ball;
    this.frame = {
      ball: this.ball,
      trail: [],
      playerX: 0,
      playerY: 0,
      playerAngle: 0,
      strokeKind: null,
      strokeAge: 1,
      armedAge: -1,
      contactAge: 9,
      contact: { x: 0, y: TABLE.surfaceY + 0.2, z: -TABLE.halfLength },
      contactSeq: 0,
      incoming: false,
      opponentX: 0,
      opponentAnim: 'ready',
      opponentSwing: 0,
      opponentHand: 'forehand',
      impact: 0,
      phase: 'waiting',
      mode,
    };
    gameBus.reset(mode);
    this.publish({ player: 0, opponent: 0, phase: 'waiting', winner: null, speed: 0, detail: 'Ready', server: 'player', context: 'First to 11 · win by 2' });
  }

  private get versus(): boolean {
    return this.mode === 'versus';
  }

  private label(side: Side): string {
    if (this.versus) return side === 'player' ? 'P1' : 'P2';
    return side === 'player' ? 'You' : 'CPU';
  }

  update(dt: number): void {
    this.time += dt;
    if (!this.justSwung) this.frame.strokeAge += dt;
    this.justSwung = false;
    this.cooldown.player = Math.max(0, this.cooldown.player - dt);
    this.cooldown.opponent = Math.max(0, this.cooldown.opponent - dt);
    this.frame.impact = Math.max(0, this.frame.impact - dt * 2.6);
    this.frame.contactAge += dt;

    for (const command of gameCommands.drain()) {
      if (command === 'start') this.start();
      if (command === 'pause') this.pause();
      if (command === 'restart') this.restart();
    }

    const p1 = this.controls?.read(1, dt, SWING_WINDOW_MS) ?? null;
    const p2 = this.versus ? (this.controls?.read(2, dt, SWING_WINDOW_MS) ?? null) : null;
    if (this.controls?.pauseRequested) {
      if (this.paused) requestGameAction('resume');
      else if (this.phase === 'playing' || this.phase === 'serve' || this.phase === 'point') requestGameAction('pause');
    }
    if (this.controls?.restartRequested) requestGameAction('restart');
    this.controls?.endFrame();

    if (p1) {
      this.aimX = approach(this.aimX, clamp(p1.moveX, -1, 1) * (TABLE.halfWidth - 0.05), 9.5, dt);
      this.angle = clamp(p1.aim, -1, 1);
      this.height = clamp(p1.moveY, -1, 1);
    }
    if (p2) {
      // Player 2 faces the other way: their "right" is physics −x.
      this.opponent.x = approach(this.opponent.x, -clamp(p2.moveX, -1, 1) * (TABLE.halfWidth - 0.05), 9.5, dt);
      this.opponentAngle = clamp(p2.aim, -1, 1);
    }

    if (!this.paused) {
      if (p1) this.playInput('player', p1);
      if (p2) this.playInput('opponent', p2);
    }

    if (!this.paused && this.phase === 'serve' && this.server === 'opponent' && !this.versus) {
      this.serveClock -= dt;
      this.opponent.anim = 'forehand-prep';
      this.opponent.hand = 'forehand';
      if (this.serveClock <= 0) {
        this.opponent.swinging = true;
        this.opponent.swing = 0;
        this.opponent.anim = 'forehand';
        this.hitServe('opponent', 0.55 + Math.random() * 0.18, (Math.random() - 0.5) * 0.28, (Math.random() - 0.5) * 0.18);
      }
    }

    if (!this.paused && (this.phase === 'waiting' || this.phase === 'serve')) {
      const side: Side = this.phase === 'waiting' ? 'player' : this.server;
      const x = side === 'player' ? this.aimX : this.opponent.x;
      this.ball = tossBall(side, x);
      this.ball.y += Math.sin(this.time * 3.2) * 0.02;
      this.frame.trail.length = 0;
    }

    for (const side of ['player', 'opponent'] as const) {
      const pending = this.pending[side];
      if (pending && this.phase !== 'playing') {
        pending.age += dt;
        if (pending.age > PENDING_WINDOW) this.pending[side] = null;
      }
    }

    const frozen = this.hitStop > 0 && !this.paused;
    if (frozen) this.hitStop = Math.max(0, this.hitStop - dt);
    if (!this.paused && this.phase === 'playing' && !frozen) {
      if (this.versus) this.animateHumanOpponent(dt);
      else {
        trackOpponent(
          this.opponent,
          { ball: this.ball, hitter: this.facts.hitter, bounces: this.facts.bounces, flight: this.facts.flight, difficulty: this.difficulty, rally: this.rallyHits },
          dt,
        );
      }
      this.simulate(dt);
      inputFor(1).setPhysicsDiag(Math.hypot(this.ball.vx, this.ball.vy, this.ball.vz), racketBallDistance(this.ball, this.aimX, 'player'));
    } else if (this.versus) {
      this.animateHumanOpponent(dt);
    }

    if (!this.paused && this.phase === 'point') {
      this.pointClock -= dt;
      if (this.pointClock <= 0) this.beginServe();
    }

    if (this.phase === 'playing' && !frozen) {
      this.frame.trail.push({ x: this.ball.x, y: this.ball.y, z: this.ball.z });
      if (this.frame.trail.length > 16) this.frame.trail.shift();
    }

    this.frame.ball = this.ball;
    this.frame.playerX = this.aimX;
    this.frame.playerY = this.height;
    this.frame.playerAngle = this.angle;
    this.frame.opponentX = this.opponent.x;
    this.frame.opponentAnim = this.opponent.anim;
    this.frame.opponentSwing = this.opponent.swing;
    this.frame.opponentHand = this.opponent.hand;
    this.frame.phase = this.paused ? 'paused' : this.phase;
    this.frame.armedAge = this.pending.player ? this.pending.player.age : -1;
    this.frame.incoming = this.phase === 'playing' && this.facts.hitter === 'opponent' && this.ball.vz < 0;
  }

  dispose(): void {
    this.controls?.dispose();
  }

  /* ---------------------------------------------------------------- input */

  private playInput(side: Side, hand: HandCommand): void {
    const shot = hand.shot;
    if ((hand.action || shot) && this.phase === 'waiting') {
      if (side === 'player') requestGameAction('start');
      return;
    }
    if (this.phase === 'matchover') {
      if (side === 'player' && hand.action) requestGameAction('restart');
      return;
    }
    if (this.cooldown[side] > 0) return;
    if (this.phase === 'serve' && this.server === side && (hand.action || shot)) {
      if (side !== 'player') this.opponentSwing(shot ?? 'forehand');
      const angle = side === 'player' ? this.angle : this.opponentAngle;
      this.hitServe(side, Math.max(0.45, shot ? hand.intensity : 0.6), angle, 0);
      return;
    }
    if (shot && this.phase === 'playing') {
      if (side === 'player') this.frame.strokeKind = shot;
      else this.opponentSwing(shot);
      if (!this.ballComingTo(side)) {
        if (side === 'player') this.beginStroke(shot);
        // Rules: the ball is not yours to play yet (still on the far half, or your own shot).
        // The racket animates but the swing is an air shot and cannot touch the ball later.
        this.pending[side] = null;
        getTableAudio().play('swish');
        if (side === 'player' && this.facts.hitter !== 'player') this.swingNote = 'early';
        if (side === 'player') inputFor(1).noteDiag('swing ignored: ball not on your side yet');
        return;
      }
      this.pending[side] = {
        kind: shot,
        intensity: Math.max(0.4, hand.intensity || 0.7),
        angle: side === 'player' ? this.angle : this.opponentAngle,
        age: 0,
      };
      if (side === 'player') inputFor(1).noteDiag(`racket animation: ${shot}`);
      if (!this.tryPendingContact(side)) getTableAudio().play('swish');
    }
  }

  private xOf(side: Side): number {
    return side === 'player' ? this.aimX : this.opponent.x;
  }

  /** True when the ball is the side's to play: struck by the other side and on (or about to reach) its half. */
  private ballComingTo(side: Side): boolean {
    if (this.facts.hitter === side) return false;
    const b = this.ball;
    const toward = side === 'player' ? b.vz < 0 : b.vz > 0;
    const onHalf = side === 'player' ? b.z <= 0 : b.z >= 0;
    if (onHalf) return true;
    if (!toward) return false;
    const timeToNet = Math.abs(b.z) / Math.max(0.01, Math.abs(b.vz));
    return timeToNet <= ARM_LEAD;
  }

  private tryPendingContact(side: Side): boolean {
    const swing = this.pending[side];
    if (!swing || this.phase !== 'playing') return false;
    // Ownership: you can never hit your own shot again, and only after it bounced on your half.
    if (this.facts.hitter === side) return false;
    const x = this.xOf(side);
    const ready =
      sweptCanStrike(this.prevBall, this.ball, x, side, true, this.facts.bounces) ||
      hitAssistReady(this.ball, x, side, this.facts.bounces, swing.age);
    if (ready && this.ballStillArriving(side, swing)) return false;
    if (!ready) {
      if (swing.age > PENDING_WINDOW) {
        this.pending[side] = null;
        this.cooldown[side] = STROKE_COOLDOWN;
        if (side === 'player') {
          this.beginStroke(swing.kind);
          this.noteMissedSwing();
          inputFor(1).noteDiag('collision checked: miss');
        }
      }
      return false;
    }
    this.pending[side] = null;
    this.cooldown[side] = STROKE_COOLDOWN;
    if (side === 'player') inputFor(1).noteDiag('collision checked: hit');
    this.hitReturn(side, swing);
    return true;
  }

  /** True while the ball is legal but still short of the hitting zone, and will reach it in time. */
  private ballStillArriving(side: Side, swing: PendingSwing): boolean {
    const b = this.ball;
    const sign = side === 'player' ? -1 : 1;
    const depth = b.z * sign; // distance past the net toward this side's end
    if (depth >= HIT_ZONE) return false;
    const speed = b.vz * sign;
    if (speed < 1) return false;
    const arrive = (HIT_ZONE - depth) / speed;
    const fallsTooLow = b.y + b.vy * arrive - 4.9 * arrive * arrive < TABLE.surfaceY + 0.06;
    return !fallsTooLow && arrive < PENDING_WINDOW - swing.age - 0.04;
  }

  private simulate(dt: number): void {
    let left = dt;
    while (left > 0 && this.phase === 'playing') {
      const stepDt = Math.min(1 / 120, left);
      left -= stepDt;
      for (const side of ['player', 'opponent'] as const) {
        const pending = this.pending[side];
        if (pending) {
          pending.age += stepDt;
          if (pending.age > PENDING_WINDOW) {
            this.pending[side] = null;
            this.cooldown[side] = STROKE_COOLDOWN;
            if (side === 'player') {
              this.beginStroke(pending.kind);
              this.noteMissedSwing();
            }
          }
        }
      }
      this.prevBall = this.ball;
      const step = stepTableTennis(this.ball, stepDt);
      this.ball = step.ball;
      if (step.letClip) this.facts.letClip = true;
      if (step.event === 'net') {
        this.thump('net', 0.35);
        if (this.apply(ruleNet(this.facts))) return;
      } else if (step.event === 'table' && step.side) {
        this.thump('bounce', step.side === 'player' ? 0.5 : 0.22);
        const bounced = onBounce(this.facts, step.side);
        this.facts = bounced.facts;
        if (this.apply(bounced.ruling)) return;
      } else if (step.event === 'floor') {
        if (this.apply(ruleDead(this.facts))) return;
      }
      if (this.outOfPlay(this.ball) || this.resting(this.ball, stepDt)) {
        if (this.apply(ruleDead(this.facts))) return;
      }
      if (this.tryPendingContact('player')) {
        // Hit-stop: stop integrating here; the ball sits on the bat for a few frames.
        if (this.hitStop > 0) return;
        continue;
      }
      if (this.versus) {
        if (this.tryPendingContact('opponent')) continue;
      } else {
        const reply = opponentStrike(this.opponent, {
          ball: this.ball,
          hitter: this.facts.hitter,
          bounces: this.facts.bounces,
          flight: this.facts.flight,
          difficulty: this.difficulty,
          rally: this.rallyHits,
        });
        if (reply) {
          this.ball = strike(this.ball, reply);
          this.afterContact('opponent', reply.kind, reply.intensity, 0.48);
        }
      }
    }
  }

  private hitReturn(side: Side, swing: PendingSwing): void {
    const x = this.xOf(side);
    const aimError = clamp((this.ball.x - x) / STRIKE_REACH, -1, 1);
    const power =
      swing.kind === 'smash'
        ? Math.max(0.55, swing.intensity)
        : swing.kind === 'flick'
          ? Math.max(0.35, swing.intensity * 0.85)
          : Math.max(0.4, swing.intensity);
    const height = side === 'player' ? clamp(0.45 + this.height * 0.4, 0.08, 1) : 0.5;
    this.ball = strike(this.ball, { kind: swing.kind, intensity: power, angle: swing.angle, aimError, height, side });
    if (side === 'player') this.markContact(swing.kind, HIT_STOP);
    const quality = 1 - Math.abs(aimError) * 0.85;
    if (quality < 0.2) gameBus.callout('MISHIT');
    else if (swing.kind === 'smash') gameBus.callout('SMASH!');
    this.afterContact(side, swing.kind, power, side === 'player' ? 1 : 0.6);
    if (side === 'player') inputFor(1).noteHit();
  }

  private afterContact(side: Side, kind: TableShot, intensity: number, impact: number): void {
    this.facts = emptyFacts('rally', side);
    this.swingNote = 'none';
    this.still = 0;
    this.rallyHits += 1;
    matchLog.shot(side);
    gameBus.publish({ rally: this.rallyHits });
    this.thump('hit', impact);
    gameFeedback.send(side, 'hit', clamp(0.4 + intensity * 0.5, 0, 1), shotLabel(kind));
    this.publish({
      detail: `${this.label(side)} · ${shotLabel(kind)}`,
      phase: 'playing',
      speed: pace(this.ball),
      winner: null,
      context: '',
    });
  }

  private hitServe(side: Side, intensity: number, angle: number, aimError: number): void {
    const x = this.xOf(side);
    this.ball = serveStrike(tossBall(side, x), {
      kind: 'forehand',
      intensity,
      angle: side === 'player' ? angle : -angle,
      aimError,
      height: side === 'player' ? clamp(0.4 + this.height * 0.2, 0, 1) : 0.4,
      side,
    });
    if (side === 'player') this.markContact('forehand', SERVE_HIT_STOP);
    this.facts = emptyFacts('serve', side);
    this.swingNote = 'none';
    this.phase = 'playing';
    this.still = 0;
    this.rallyHits = 1;
    matchLog.shot(side);
    gameBus.publish({ rally: 1 });
    this.pending = { player: null, opponent: null };
    this.frame.trail.length = 0;
    this.thump(side === 'player' ? 'hit' : 'serve', 0.7);
    gameFeedback.send(side, 'serve', 0.6, 'Serve');
    this.publish({ phase: 'playing', detail: `${this.label(side)} serve`, server: side, winner: null, speed: pace(this.ball), context: '' });
  }

  private opponentSwing(kind: TableShot): void {
    this.opponent.swinging = true;
    this.opponent.swing = 0;
    this.opponent.hand = kind === 'backhand' ? 'backhand' : 'forehand';
    this.opponent.anim = this.opponent.hand;
  }

  /** Versus: Player 2's body follows their phone instead of the AI. */
  private animateHumanOpponent(dt: number): void {
    const o = this.opponent;
    if (o.swinging) {
      o.swing = Math.min(1, o.swing + dt / 0.14);
      o.anim = o.hand;
      if (o.swing >= 1) o.swinging = false;
      return;
    }
    if (o.swing > 0) {
      o.swing = Math.max(0, o.swing - dt / 0.24);
      o.anim = 'recover';
      return;
    }
    if (this.phase === 'serve' && this.server === 'opponent') o.anim = 'forehand-prep';
    else o.anim = this.phase === 'playing' ? (this.ball.x < o.x ? 'forehand-prep' : 'backhand-prep') : 'ready';
  }

  /* --------------------------------------------------------------- flow */

  private beginServe(): void {
    gameBus.publish({ rally: 0 });
    if (winnerOf(this.scores.player, this.scores.opponent)) return;
    this.server = serverFor(this.scores.player, this.scores.opponent);
    this.phase = 'serve';
    this.paused = false;
    this.serveClock = this.server === 'opponent' ? 0.75 : 0;
    this.opponent.swing = 0;
    this.opponent.swinging = false;
    this.opponent.live = false;
    this.opponent.anim = this.server === 'opponent' ? 'forehand-prep' : 'ready';
    this.pending = { player: null, opponent: null };
    this.ball = tossBall(this.server, this.xOf(this.server));
    this.frame.trail.length = 0;
    const deuce = this.scores.player >= 10 && this.scores.opponent >= 10 && this.scores.player === this.scores.opponent;
    const humanServes = this.server === 'player' || this.versus;
    if (humanServes) gameFeedback.send(this.server, 'your-turn', 0.35, 'Your serve');
    const detail = `${this.label(this.server)} to serve`;
    this.publish({ phase: 'serve', detail, server: this.server, winner: null, context: deuce ? 'Deuce' : gamePointContext(this.scores, this.label.bind(this)) });
  }

  private apply(ruling: Ruling): boolean {
    if (ruling.result === 'play') return false;
    if (ruling.result === 'let') {
      getTableAudio().play('net');
      gameBus.callout('LET');
      this.phase = 'serve';
      this.serveClock = this.server === 'opponent' ? 0.7 : 0;
      this.pending = { player: null, opponent: null };
      this.ball = tossBall(this.server, this.xOf(this.server));
      this.publish({ phase: 'serve', detail: 'Let · replay the serve', server: this.server, winner: null });
      return true;
    }
    this.award(ruling.winner ?? OTHER[this.facts.hitter], ruling.reason);
    return true;
  }

  private award(winner: Side, reason: string): void {
    const loser = OTHER[winner];
    const explained = this.explain(winner, reason);
    this.scores[winner] += 1;
    this.ball.vx = 0;
    this.ball.vy = 0;
    this.ball.vz = 0;
    this.pending = { player: null, opponent: null };
    this.opponent.swinging = false;
    this.opponent.swing = 1;
    this.opponent.anim = winner === 'opponent' ? 'win' : 'lose';
    if (winner === 'player') inputFor(1).notePoint('player');
    else inputFor(1).notePoint('opponent');

    gameBus.callout(explained.call, { hint: explained.hint, tone: explained.tone });
    matchLog.point({ winner, category: explained.category, hint: explained.hint, error: explained.error, rally: this.rallyHits });

    const match = winnerOf(this.scores.player, this.scores.opponent);
    gameFeedback.send(winner, match ? 'match-won' : 'point-won', match ? 1 : 0.8, reason);
    gameFeedback.send(loser, match ? 'match-lost' : 'point-lost', 0.5, reason);
    if (match) {
      this.phase = 'matchover';
      this.publish({
        player: this.scores.player,
        opponent: this.scores.opponent,
        phase: 'matchover',
        winner: match,
        lastPointTo: winner,
        detail: `${this.label(match)} won`,
        context: '',
      });
      getTableAudio().play(match === 'player' || this.versus ? 'matchWin' : 'matchLose');
      return;
    }
    this.phase = 'point';
    // Long enough to read the call-out and the reason under it before the next serve.
    this.pointClock = 1.7;
    this.publish({
      player: this.scores.player,
      opponent: this.scores.opponent,
      phase: 'point',
      winner: null,
      lastPointTo: winner,
      detail: `${reasonText(reason)} · ${this.label(winner)} point`,
    });
    getTableAudio().play(winner === 'player' || this.versus ? 'point' : 'lose');
  }

  /** A swing timed out without meeting the ball: too late, or the bat was never close enough. */
  private noteMissedSwing(): void {
    if (this.facts.hitter === 'player') return;
    this.swingNote = Math.abs(this.ball.x - this.aimX) > STRIKE_REACH ? 'reach' : 'late';
  }

  /**
   * The big call and one line saying why the point ended. In solo it is written to the player
   * ("Too early · wait for the bounce"); in versus it names who erred.
   */
  private explain(winner: Side, reason: string): { call: string; hint: string; tone: CalloutTone; category: string; error: boolean } {
    const hitter = this.facts.hitter;
    const erred = OTHER[winner];
    const solo = !this.versus;
    const tone: CalloutTone = solo ? (winner === 'player' ? 'good' : 'bad') : 'neutral';
    const who = (side: Side) => (solo && side === 'player' ? 'Your' : `${this.label(side)}'s`);

    if (reason === 'Net') {
      const tip = solo && erred === 'player' ? ' · tilt the phone up for more lift' : '';
      return { call: 'NET', hint: `${who(erred)} shot caught the net${tip}`, tone, category: 'Into the net', error: true };
    }
    if (reason === 'Fault') {
      return { call: 'FAULT', hint: `${who(erred)} serve must bounce once on each side`, tone, category: 'Serve fault', error: true };
    }
    if (reason === 'Out') {
      const b = this.ball;
      if (Math.abs(b.x) <= TABLE.halfWidth && Math.abs(b.z) <= TABLE.halfLength) {
        return { call: 'OUT', hint: `${who(hitter)} shot bounced on its own side`, tone, category: 'Bounced own side', error: true };
      }
      const wide = Math.abs(b.x) - TABLE.halfWidth > Math.abs(b.z) - TABLE.halfLength;
      const tip = solo && erred === 'player' ? (wide ? ' · keep the bat square' : ' · swing a little softer') : '';
      return { call: wide ? 'WIDE' : 'LONG', hint: `${who(hitter)} shot missed the table${tip}`, tone, category: wide ? 'Wide' : 'Long', error: true };
    }

    // The ball beat the receiver (passed them, or bounced twice on their side).
    const ace = this.rallyHits <= 1;
    if (solo && erred === 'player') {
      const hint =
        this.swingNote === 'early'
          ? 'Too early · wait for the bounce on your side'
          : this.swingNote === 'late'
            ? 'Too late · swing as the ball reaches the bat'
            : this.swingNote === 'reach'
              ? 'Out of reach · tilt to move the bat across'
              : 'No swing · swing as the ball comes to you';
      return { call: ace ? 'ACE' : 'MISSED', hint, tone, category: hint.split(' · ')[0]!, error: false };
    }
    const category = ace ? 'Ace' : 'Winner';
    if (solo) return { call: ace ? 'ACE!' : 'WINNER!', hint: ace ? 'The CPU could not return your serve' : 'The CPU could not reach it', tone, category, error: false };
    return { call: ace ? 'ACE!' : 'WINNER!', hint: `${this.label(erred)} could not return it`, tone, category, error: false };
  }

  private start(): void {
    if (this.phase === 'matchover') return;
    if (this.paused) {
      this.paused = false;
      this.publish({ phase: this.phase, detail: this.phase === 'serve' ? `${this.label(this.server)} to serve` : 'Rally', winner: null });
      return;
    }
    if (this.phase === 'waiting') this.beginServe();
  }

  private pause(): void {
    if (this.paused || this.phase === 'waiting' || this.phase === 'matchover') return;
    this.paused = true;
    this.publish({ phase: 'paused', detail: 'Paused', winner: null });
  }

  private restart(): void {
    matchLog.reset();
    this.scores = { player: 0, opponent: 0 };
    this.paused = false;
    this.opponent.x = 0;
    this.opponent.targetX = 0;
    this.opponent.live = false;
    this.aimX = 0;
    this.pending = { player: null, opponent: null };
    this.publish({ player: 0, opponent: 0, winner: null, speed: 0, server: 'player', detail: 'Ready', lastPointTo: null, context: '' });
    getTableAudio().play('ui');
    this.beginServe();
  }

  /** The player's bat met the ball: the view drives the stroke from this moment and point. */
  private markContact(kind: TableShot, stop: number): void {
    this.frame.strokeKind = kind;
    this.frame.strokeAge = 1;
    this.frame.contactAge = 0;
    this.frame.contact = { x: this.ball.x, y: this.ball.y, z: this.ball.z };
    this.frame.contactSeq += 1;
    this.hitStop = stop;
  }

  private beginStroke(kind: TableShot): void {
    this.frame.strokeKind = kind;
    this.frame.strokeAge = 0;
    this.justSwung = true;
  }

  private thump(kind: TableSound, impact: number): void {
    this.frame.impact = Math.max(this.frame.impact, impact);
    getTableAudio().play(kind, impact);
  }

  private outOfPlay(ball: Ball): boolean {
    return ball.y > 2.7 || Math.abs(ball.x) > 2.4 || ball.z > TABLE.halfLength + 1.25 || ball.z < -TABLE.halfLength - 1.25;
  }

  private resting(ball: Ball, dt: number): boolean {
    const slow =
      Math.abs(ball.x) <= TABLE.halfWidth &&
      Math.abs(ball.z) <= TABLE.halfLength &&
      ball.y < TABLE.surfaceY + 0.08 &&
      Math.hypot(ball.vx, ball.vz) < 0.22 &&
      Math.abs(ball.vy) < 0.35;
    this.still = slow ? this.still + dt : 0;
    return this.still > 0.55;
  }

  private publish(partial: Partial<GameSnapshot>): void {
    this.frame.phase = this.paused ? 'paused' : this.phase;
    gameBus.publish({ playerLabel: this.label('player'), opponentLabel: this.label('opponent'), mode: this.mode, ...partial });
  }
}

function pace(ball: Ball): number {
  return Math.round(Math.hypot(ball.vx, ball.vy, ball.vz) * 10) / 10;
}

function shotLabel(kind: TableShot): string {
  if (kind === 'backhand') return 'Backhand';
  if (kind === 'smash') return 'Smash';
  if (kind === 'flick') return 'Push';
  return 'Forehand';
}

function reasonText(reason: string): string {
  if (reason === 'Point') return 'Winner';
  return reason;
}

function gamePointContext(scores: Record<Side, number>, label: (side: Side) => string): string {
  for (const side of ['player', 'opponent'] as const) {
    const other = OTHER[side];
    if (scores[side] >= TABLE.matchPoints - 1 && scores[side] > scores[other]) return `Match point · ${label(side)}`;
  }
  return '';
}
