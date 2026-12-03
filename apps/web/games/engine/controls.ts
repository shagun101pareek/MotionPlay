import type { ControllerSlot, GestureType, PlayMode } from '@motionplay/shared';
import { axisFromKeys, inputFor } from '@/lib/gameBridge';

export type ShotKind = 'forehand' | 'backhand' | 'smash' | 'flick';

/** One frame of intent from one human player (phone, keyboard, or both). */
export interface HandCommand {
  moveX: number;
  moveY: number;
  /** Racket face / aim, −1 (left) … 1 (right). */
  aim: number;
  /** A swing that happened since the last read — consumed, so it can only be used once. */
  shot: ShotKind | null;
  intensity: number;
  defend: boolean;
  /** Tap on the phone, or the serve key. */
  action: boolean;
  /** Whether a phone is driving this player. */
  phone: boolean;
}

const SHOT_FOR_GESTURE: Partial<Record<GestureType, ShotKind>> = {
  FOREHAND_SWING: 'forehand',
  BACKHAND_SWING: 'backhand',
  OVERHEAD_SMASH: 'smash',
  QUICK_FLICK: 'flick',
};

interface KeyMap {
  left: string[];
  right: string[];
  up: string[];
  down: string[];
  forehand: string[];
  backhand: string[];
  smash: string[];
  flick: string[];
  action: string[];
  defend: string[];
}

const SOLO_KEYS: KeyMap = {
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  up: ['ArrowUp', 'KeyW'],
  down: ['ArrowDown', 'KeyS'],
  forehand: ['KeyJ'],
  backhand: ['KeyK'],
  smash: ['KeyL'],
  flick: ['KeyU'],
  action: ['Space'],
  defend: ['ShiftLeft', 'ShiftRight'],
};

/** Two players sharing one keyboard (fallback only — phones are the real controllers). */
const VERSUS_KEYS: Record<ControllerSlot, KeyMap> = {
  1: {
    left: ['KeyA'],
    right: ['KeyD'],
    up: ['KeyW'],
    down: ['KeyS'],
    forehand: ['KeyF'],
    backhand: ['KeyG'],
    smash: ['KeyT'],
    flick: ['KeyV'],
    action: ['Space'],
    defend: ['ShiftLeft'],
  },
  2: {
    left: ['ArrowLeft'],
    right: ['ArrowRight'],
    up: ['ArrowUp'],
    down: ['ArrowDown'],
    forehand: ['Comma'],
    backhand: ['Period'],
    smash: ['Slash'],
    flick: ['KeyM'],
    action: ['Enter'],
    defend: ['ShiftRight'],
  },
};

const CAPTURED = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Space',
]);

function editable(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  return Boolean(target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)));
}

/**
 * Reads both players. Each slot reads only its own phone's input store — the store is filled
 * from server-stamped slots — so Player 2's swings can never be applied to Player 1.
 */
export class Controls {
  private readonly held = new Set<string>();
  private readonly edges = new Set<string>();
  private readonly axes: Record<ControllerSlot, { x: number; y: number }> = { 1: { x: 0, y: 0 }, 2: { x: 0, y: 0 } };
  /** Global keys: pause / restart. */
  pauseRequested = false;
  restartRequested = false;

  private readonly down = (event: KeyboardEvent) => {
    if (editable(event) || event.repeat) return;
    if (CAPTURED.has(event.code)) event.preventDefault();
    this.edges.add(event.code);
    this.held.add(event.code);
    if (event.code === 'KeyP' || event.code === 'Escape') this.pauseRequested = true;
    if (event.code === 'KeyR' && this.mode === 'single') this.restartRequested = true;
  };

  private readonly up = (event: KeyboardEvent) => {
    this.held.delete(event.code);
  };

  private readonly blur = () => this.held.clear();

  constructor(private readonly mode: PlayMode) {
    // Headless runs (tests, the end-to-end flow script) have phones but no keyboard.
    if (typeof window === 'undefined') return;
    window.addEventListener('keydown', this.down);
    window.addEventListener('keyup', this.up);
    window.addEventListener('blur', this.blur);
  }

  dispose(): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.down);
    window.removeEventListener('keyup', this.up);
    window.removeEventListener('blur', this.blur);
  }

  /** Call once per frame after reading both slots. */
  endFrame(): void {
    this.edges.clear();
    this.pauseRequested = false;
    this.restartRequested = false;
  }

  read(slot: ControllerSlot, dt: number, swingWindowMs = 420): HandCommand {
    const keys = this.mode === 'versus' ? VERSUS_KEYS[slot] : SOLO_KEYS;
    const any = (codes: string[]) => codes.some((code) => this.held.has(code));
    const edge = (codes: string[]) => codes.some((code) => this.edges.has(code));
    const input = inputFor(slot);
    const sample = input.sample();
    const phone = input.isConnected();

    const left = any(keys.left);
    const right = any(keys.right);
    const upKey = any(keys.up);
    const downKey = any(keys.down);
    const axis = this.axes[slot];
    axis.x = axisFromKeys(axis.x, left, right, dt);
    axis.y = axisFromKeys(axis.y, downKey, upKey, dt);
    const keyboardMoving = left || right || upKey || downKey || Math.abs(axis.x) > 0.02 || Math.abs(axis.y) > 0.02;

    let shot: ShotKind | null = null;
    let intensity = 0.75;
    if (edge(keys.forehand)) shot = 'forehand';
    else if (edge(keys.backhand)) shot = 'backhand';
    else if (edge(keys.smash)) shot = 'smash';
    else if (edge(keys.flick)) shot = 'flick';
    let defend = any(keys.defend) || sample.buttons.special;

    if (!shot) {
      input.expire(swingWindowMs);
      const gesture = input.takeLatest(swingWindowMs);
      if (gesture) {
        const mapped = SHOT_FOR_GESTURE[gesture.type];
        if (mapped) {
          shot = mapped;
          intensity = gesture.intensity;
        } else if (gesture.type === 'SPECIAL_ACTION') {
          defend = true;
          shot = 'flick';
          intensity = 0.4;
        }
      }
    }

    return {
      moveX: keyboardMoving ? axis.x : sample.movement.horizontal,
      moveY: keyboardMoving ? axis.y : sample.movement.vertical,
      aim: keyboardMoving ? axis.x * 0.6 : sample.racketAngle,
      shot,
      intensity,
      defend,
      action: edge(keys.action) || input.consumeAction(),
      phone,
    };
  }
}
