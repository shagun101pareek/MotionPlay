/**
 * Standalone visual preview of each game's 3D scene, driven by scripted players.
 * Built by e2e/preview/build.mjs; open preview.html#badminton (or table-tennis / tennis / cricket,
 * add ?versus for the two-player camera).
 */
import type { ControllerSlot, GameId, PlayMode } from '@motionplay/shared';
import { gameCommands } from '@/lib/gameBridge';
import { badmintonSpec } from '@/games/badminton/badmintonSpec';
import { CricketMatch, FIELD } from '@/games/cricket/CricketMatch';
import { CricketView } from '@/games/cricket/CricketView';
import type { Controls, HandCommand } from '@/games/engine/controls';
import { RallyMatch } from '@/games/engine/rally';
import { RallyView } from '@/games/engine/three/rallyView';
import { TableTennisMatch } from '@/games/table-tennis/TableTennisMatch';
import { TableTennisView } from '@/games/table-tennis/view/TableTennisView';
import { tennisSpec } from '@/games/tennis/tennisSpec';
import { createFixedStepper } from '@/games/engine/runtime';

const gameId = (location.hash.slice(1) || 'badminton') as GameId;
const mode: PlayMode = location.search.includes('versus') ? 'versus' : 'single';
const parent = document.getElementById('stage')!;

function idleHand(): HandCommand {
  return { moveX: 0, moveY: 0, aim: 0, shot: null, intensity: 0.75, defend: false, action: false, phone: true };
}

function botControls(decide: (slot: ControllerSlot) => HandCommand): Controls {
  return { pauseRequested: false, restartRequested: false, endFrame() {}, dispose() {}, read: decide } as unknown as Controls;
}

let update: (dt: number) => void;
let render: (dt: number, t: number) => void;

if (gameId === 'badminton' || gameId === 'tennis') {
  const spec = gameId === 'tennis' ? tennisSpec : badmintonSpec;
  const armed: Record<ControllerSlot, boolean> = { 1: true, 2: true };
  let match: RallyMatch | null = null;
  const controls = botControls((slot) => {
    const hand = idleHand();
    const f = match?.frame;
    if (!f) return hand;
    const side = slot === 1 ? 'player' : 'opponent';
    const me = f.players[side];
    const toward = slot === 1 ? f.ball.vz < 0 : f.ball.vz > 0;
    if (f.phase === 'serve' && f.server === side) hand.shot = 'forehand';
    if (f.phase === 'playing' && toward && armed[slot] && Math.hypot(f.ball.x - me.x, f.ball.z - me.z) < spec.reach * 0.75) {
      hand.shot = f.ball.y > 2 ? 'smash' : 'forehand';
      armed[slot] = false;
    }
    if (!toward) armed[slot] = true;
    return hand;
  });
  match = new RallyMatch(spec, 'medium', mode, controls);
  const view = new RallyView(parent, spec, mode, {
    playerShirt: spec.colors.player,
    opponentShirt: spec.colors.opponent,
    ringPlayer: spec.colors.player,
    ringOpponent: spec.colors.opponent,
  });
  update = (dt) => match!.update(dt);
  let logged = 0;
  render = (dt, t) => {
    view.render(match!.frame, dt, t);
    if (location.search.includes('log') && t - logged > 0.5) {
      logged = t;
      const f = match!.frame;
      console.log(`DBG t=${t.toFixed(1)} dt=${dt.toFixed(3)} phase=${f.phase} P=${f.players.player.x.toFixed(2)},${f.players.player.z.toFixed(2)} O=${f.players.opponent.x.toFixed(2)} ball=${f.ball.x.toFixed(2)},${f.ball.z.toFixed(2)}`);
    }
  };
  window.addEventListener('resize', () => view.resize(innerWidth, innerHeight));
  view.resize(innerWidth, innerHeight);
} else if (gameId === 'table-tennis') {
  let match: TableTennisMatch | null = null;
  const armed: Record<ControllerSlot, boolean> = { 1: true, 2: true };
  const controls = botControls((slot) => {
    const hand = idleHand();
    const f = match?.frame;
    if (!f) return hand;
    const mySide = slot === 1 ? -1 : 1;
    hand.moveX = Math.max(-1, Math.min(1, f.ball.x / 0.7)) * (slot === 1 ? 1 : -1);
    hand.action = f.phase === 'serve';
    if (Math.sign(f.ball.z) === mySide && Math.sign(f.ball.vz) === mySide && armed[slot]) {
      hand.shot = 'forehand';
      armed[slot] = false;
    }
    if (Math.sign(f.ball.vz) !== mySide) armed[slot] = true;
    return hand;
  });
  match = new TableTennisMatch('medium', mode, controls);
  const view = new TableTennisView(parent);
  update = (dt) => match!.update(dt);
  render = (dt, t) => view.render(match!.frame, dt, t);
  view.resize(innerWidth, innerHeight);
  (window as unknown as { __state: () => unknown }).__state = () => {
    const f = match!.frame;
    const cam = (view as unknown as { camera: { position: { x: number; y: number; z: number } } }).camera.position;
    const r = (n: number) => Math.round(n * 100) / 100;
    const bat = (view as unknown as { racket: { position: { x: number; y: number; z: number } } }).racket.position;
    return {
      phase: f.phase,
      ball: [r(f.ball.x), r(f.ball.y), r(f.ball.z)],
      cam: [r(cam.x), r(cam.y), r(cam.z)],
      px: r(f.playerX),
      bat: [r(bat.x), r(bat.y), r(bat.z)],
      contactAge: r(f.contactAge),
      strokeAge: r(f.strokeAge),
      armedAge: r(f.armedAge),
      incoming: f.incoming,
    };
  };
} else {
  let match: CricketMatch | null = null;
  let armed = true;
  const controls = botControls((slot) => {
    const hand = idleHand();
    const f = match?.frame;
    if (!f) return hand;
    const batting = f.batting === (slot === 1 ? 'player' : 'opponent');
    if (!batting && f.step === 'runup') hand.shot = 'forehand';
    if (batting && f.step === 'delivery' && armed && f.ball.z < FIELD.contactZ + 2.4) {
      hand.shot = 'smash';
      armed = false;
    }
    if (f.step !== 'delivery') armed = true;
    return hand;
  });
  match = new CricketMatch('medium', mode, controls);
  const view = new CricketView(parent, mode);
  update = (dt) => match!.update(dt);
  render = (dt, t) => view.render(match!.frame, dt, t);
  view.resize(innerWidth, innerHeight);
}

gameCommands.push('start');
const advance = createFixedStepper();
let last = performance.now();
function loop(now: number) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  if (!location.search.includes('static')) advance(dt, update);
  render(dt, now / 1000);
  if (location.search.includes('log')) {
    const w = window as unknown as { __state?: () => unknown };
    document.body.dataset.state = JSON.stringify(w.__state?.() ?? null);
  }
}
requestAnimationFrame(loop);
