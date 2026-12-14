'use client';

import { useEffect, useRef, useState } from 'react';
import { ClientEvents, ServerEvents, STATE_SEND_INTERVAL_MS, getGame } from '@motionplay/shared';
import type { ControllerFeedbackPayload, ControllerSlot, FeedbackKind, GameId, GestureType } from '@motionplay/shared';
import { MotionController } from '@motionplay/controller-engine';
import type { CalibrationPhase, SensorCapabilities } from '@motionplay/controller-engine';
import { Logo } from '@/components/shared/Logo';
import { useSessionPresence } from '@/hooks/useSessionPresence';
import { getSocket } from '@/lib/socket';
import { getServerBaseUrl } from '@/lib/urls';

const P2_COLOR = '#f4f1ea';

interface Shot {
  type: GestureType;
  label: string;
}

/** What each physical swing does in each game — shown on the phone so players learn the moves. */
function shotsFor(gameId: GameId | null): Shot[] {
  if (gameId === 'cricket') {
    return [
      { type: 'FOREHAND_SWING', label: 'Drive' },
      { type: 'BACKHAND_SWING', label: 'Pull' },
      { type: 'OVERHEAD_SMASH', label: 'Loft' },
      { type: 'SPECIAL_ACTION', label: 'Block' },
    ];
  }
  if (gameId === 'table-tennis') {
    return [
      { type: 'FOREHAND_SWING', label: 'Forehand' },
      { type: 'BACKHAND_SWING', label: 'Backhand' },
      { type: 'OVERHEAD_SMASH', label: 'Smash' },
      { type: 'QUICK_FLICK', label: 'Push' },
    ];
  }
  return [
    { type: 'FOREHAND_SWING', label: 'Forehand' },
    { type: 'BACKHAND_SWING', label: 'Backhand' },
    { type: 'OVERHEAD_SMASH', label: 'Smash' },
    { type: 'QUICK_FLICK', label: 'Drop' },
  ];
}

const MOVES: Record<GameId, Array<[string, string]>> = {
  badminton: [
    ['Tilt', 'Run around the court'],
    ['Swing across', 'Forehand / backhand'],
    ['Swing overhead', 'Smash (high shuttle)'],
    ['Quick wrist flick', 'Drop shot'],
  ],
  'table-tennis': [
    ['Tilt left / right', 'Move the bat'],
    ['Turn the phone face', 'Aim left or right'],
    ['Swing across', 'Forehand / backhand'],
    ['Swing down hard', 'Smash'],
  ],
  tennis: [
    ['Tilt', 'Run along the baseline'],
    ['Swing across', 'Forehand / backhand'],
    ['Swing overhead', 'Serve hard / smash'],
    ['Quick flick', 'Drop shot'],
  ],
  cricket: [
    ['Tilt', 'Shuffle in the crease · aim the ball when bowling'],
    ['Swing forward', 'Drive along the ground'],
    ['Swing back across', 'Pull to leg side'],
    ['Swing up / overhead', 'Loft for six · bowl'],
  ],
};

const HAPTICS: Record<FeedbackKind, number | number[]> = {
  hit: 28,
  serve: 18,
  'your-turn': [12, 60, 12],
  'point-won': [40, 50, 70],
  'point-lost': [120],
  miss: [60],
  wicket: [160, 60, 160],
  boundary: [30, 40, 30, 40, 90],
  'match-won': [60, 60, 60, 60, 220],
  'match-lost': [300],
};

const FLASH: Record<FeedbackKind, { text: string; color: string } | null> = {
  hit: null,
  serve: null,
  'your-turn': { text: 'Your turn', color: '#3ec6ff' },
  'point-won': { text: 'Point!', color: '#4ade80' },
  'point-lost': { text: 'Point lost', color: '#ff6b7f' },
  miss: { text: 'Miss', color: '#ff6b7f' },
  wicket: { text: 'Wicket!', color: '#ffb347' },
  boundary: { text: 'Boundary!', color: '#4ade80' },
  'match-won': { text: 'You win!', color: '#4ade80' },
  'match-lost': { text: 'Match lost', color: '#ff6b7f' },
};

type WakeLockLike = { release: () => Promise<void> };

export function ControllerApp({ roomId, slot = 1 }: { roomId: string; slot?: ControllerSlot }) {
  const presence = useSessionPresence(roomId, 'controller', slot);
  const controllerRef = useRef<MotionController | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [phase, setPhase] = useState<CalibrationPhase>('uncalibrated');
  const [capabilities, setCapabilities] = useState<SensorCapabilities | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gesture, setGesture] = useState<{ label: string; key: number } | null>(null);
  const [flash, setFlash] = useState<{ text: string; color: string; key: number } | null>(null);
  const [hitPulse, setHitPulse] = useState(0);
  const [sensitivity, setSensitivity] = useState(1);
  const [latency, setLatency] = useState<number | null>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0, aim: 0 });
  const [hand, setHand] = useState<'right' | 'left'>('right');
  const [touch, setTouch] = useState(false);
  const [showMoves, setShowMoves] = useState(false);
  const joinedRef = useRef(false);
  const roomRef = useRef(presence.roomId);
  const gestureQueueRef = useRef<Array<{ roomId: string; gesture: unknown; sequence: number; timestamp: number }>>([]);
  const wakeRef = useRef<WakeLockLike | null>(null);
  joinedRef.current = presence.joined;
  roomRef.current = presence.roomId;

  useEffect(() => {
    const controller = new MotionController();
    controllerRef.current = controller;
    controller.initialize();
    // The physical screen angle decides which way is "left": follow it exactly (0/90/180/270).
    const syncAngle = () => {
      const angle = typeof screen !== 'undefined' && screen.orientation ? screen.orientation.angle : (window.orientation as number | undefined) ?? 0;
      controller.setScreenAngle(Number(angle) || 0);
    };
    syncAngle();
    screen.orientation?.addEventListener?.('change', syncAngle);
    window.addEventListener('orientationchange', syncAngle);
    let lastSend = 0;
    let lastUi = 0;
    let gestureKey = 0;
    const unsubscribe = controller.subscribe((event) => {
      if (event.type === 'calibration') setPhase(event.phase);
      if (event.type === 'capabilities') setCapabilities(event.capabilities);
      if (event.type === 'error') setError(event.message);
      if (event.type === 'gesture') {
        gestureKey += 1;
        setGesture({ label: event.gesture.type, key: gestureKey });
        const payload = { roomId: roomRef.current, gesture: event.gesture, sequence: event.sequence, timestamp: event.timestamp };
        const socket = getSocket();
        if (joinedRef.current && socket.connected) {
          socket.emit(ClientEvents.CONTROLLER_GESTURE, payload);
        } else {
          // Queue briefly while reconnecting so a swing is not silently lost.
          gestureQueueRef.current.push(payload);
          if (gestureQueueRef.current.length > 4) gestureQueueRef.current.shift();
        }
      }
      if (event.type === 'button' && joinedRef.current && getSocket().connected) {
        getSocket().emit(ClientEvents.CONTROLLER_BUTTON, {
          roomId: roomRef.current,
          button: event.button,
          pressed: event.pressed,
          sequence: event.sequence,
          timestamp: event.timestamp,
        });
      }
      if (event.type === 'state') {
        const now = performance.now();
        if (now - lastUi > 50) {
          lastUi = now;
          setTilt({ x: event.state.movement.horizontal, y: event.state.movement.vertical, aim: event.state.racketAngle });
        }
        if (!joinedRef.current || now - lastSend < STATE_SEND_INTERVAL_MS) return;
        lastSend = now;
        const socket = getSocket();
        if (!socket.connected) return;
        // Volatile: a late tilt sample is worthless, so never buffer them behind a Wi-Fi hiccup.
        socket.volatile.emit(ClientEvents.CONTROLLER_INPUT, { roomId: roomRef.current, state: { ...event.state, timestamp: Date.now() } });
      }
    });
    return () => {
      unsubscribe();
      screen.orientation?.removeEventListener?.('change', syncAngle);
      window.removeEventListener('orientationchange', syncAngle);
      controller.stop();
    };
  }, []);

  // Round-trip latency, measured with a tiny ping instead of acking every state message.
  useEffect(() => {
    const id = window.setInterval(() => {
      const socket = getSocket();
      if (!socket.connected) return;
      const started = performance.now();
      socket.timeout(1500).emit(ClientEvents.PING, {}, (err: unknown) => {
        if (!err) setLatency(Math.round((performance.now() - started) / 2));
      });
    }, 2000);
    return () => window.clearInterval(id);
  }, []);

  // Game → phone feedback: buzz and flash.
  useEffect(() => {
    const socket = getSocket();
    let key = 0;
    const onFeedback = (payload: ControllerFeedbackPayload) => {
      if (payload.roomId !== roomRef.current) return;
      try {
        navigator.vibrate?.(HAPTICS[payload.kind] ?? 20);
      } catch {
        /* Vibration is optional (iOS Safari has none). */
      }
      if (payload.kind === 'hit' || payload.kind === 'serve') setHitPulse((n) => n + 1);
      const look = FLASH[payload.kind];
      if (look) {
        key += 1;
        setFlash({ text: payload.label && payload.kind === 'your-turn' ? payload.label : look.text, color: look.color, key });
      }
    };
    socket.on(ServerEvents.CONTROLLER_FEEDBACK, onFeedback);
    return () => {
      socket.off(ServerEvents.CONTROLLER_FEEDBACK, onFeedback);
    };
  }, []);

  useEffect(() => {
    if (!gesture) return;
    const id = window.setTimeout(() => setGesture(null), 650);
    return () => window.clearTimeout(id);
  }, [gesture]);

  useEffect(() => {
    if (!flash) return;
    const id = window.setTimeout(() => setFlash(null), 1300);
    return () => window.clearTimeout(id);
  }, [flash]);

  // After the grip is captured, skip the optional swing sample: default thresholds are tuned.
  useEffect(() => {
    if (phase === 'swing') controllerRef.current?.completeWithDefaults();
  }, [phase]);

  useEffect(() => {
    if (!presence.valid) return;
    let cancelled = false;
    void fetch(`${getServerBaseUrl()}/rooms/${presence.roomId}`)
      .then((response) => {
        if (cancelled || response.ok) return;
        if (response.status === 404) setLookupError('This QR code has expired, or the laptop closed the room.');
      })
      .catch(() => {
        if (!cancelled) setLookupError('This phone cannot reach the game server. Join the same Wi-Fi as the laptop.');
      });
    return () => {
      cancelled = true;
    };
  }, [presence.roomId, presence.valid]);

  // Flush queued swings after a reconnect.
  useEffect(() => {
    if (!presence.joined || presence.connection !== 'online') return;
    const socket = getSocket();
    if (!socket.connected) return;
    const queued = gestureQueueRef.current.splice(0, gestureQueueRef.current.length);
    const fresh = queued.filter((payload) => performance.now() - payload.timestamp < 400);
    for (const payload of fresh) socket.emit(ClientEvents.CONTROLLER_GESTURE, { ...payload, roomId: presence.roomId });
  }, [presence.joined, presence.connection, presence.roomId]);

  // Keep the screen awake while playing.
  useEffect(() => {
    if (phase !== 'ready') return;
    const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockLike> } };
    const acquire = () => {
      if (!nav.wakeLock || document.visibilityState !== 'visible') return;
      nav.wakeLock
        .request('screen')
        .then((lock) => {
          wakeRef.current = lock;
        })
        .catch(() => undefined);
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      document.removeEventListener('visibilitychange', acquire);
      void wakeRef.current?.release().catch(() => undefined);
      wakeRef.current = null;
    };
  }, [phase]);

  const enable = async () => {
    const controller = controllerRef.current;
    if (!controller) return;
    setError(null);
    const status = await controller.requestPermissions();
    if (status === 'granted') {
      controller.start();
      controller.beginCalibration();
    } else {
      setTouch(true);
      controller.completeWithDefaults();
    }
  };

  const setGrip = () => controllerRef.current?.captureNeutral();
  const recenter = () => controllerRef.current?.calibrate();
  const toggleHand = () => {
    const next = hand === 'right' ? 'left' : 'right';
    setHand(next);
    controllerRef.current?.setHandedness(next);
  };

  if (!presence.valid) {
    return (
      <main className="flex h-full flex-col justify-center px-6">
        <Logo />
        <h1 className="mt-8 font-display text-3xl">This controller link is not valid.</h1>
      </main>
    );
  }

  const gameId = presence.gameId;
  const game = gameId ? getGame(gameId) : null;
  const accent = slot === 2 ? P2_COLOR : (game?.accent ?? '#8d7bff');
  const soft = game?.accentSoft ?? '#1a2130';
  const blocking = ['ROOM_NOT_FOUND', 'ROOM_EXPIRED', 'CONTROLLER_TAKEN', 'UNAUTHORIZED', 'ROOM_FULL'].includes(presence.errorCode ?? '');
  const linked = presence.joined && presence.connection === 'online';
  const sensorsLive = capabilities?.orientation !== false;
  const shots = shotsFor(gameId);
  const ready = phase === 'ready';

  return (
    <main
      className="relative flex h-full flex-col overflow-hidden px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] text-foam"
      style={{ background: `radial-gradient(120% 70% at 50% 0%, ${soft} 0%, #07080d 70%)` }}
    >
      {/* Top bar: whose controller this is, link and latency. */}
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-full font-display text-lg text-ink" style={{ background: accent }}>
            {slot}
          </span>
          <div className="leading-tight">
            <p className="font-mono text-[10px] tracking-[0.22em] text-foam/60">PLAYER {slot}</p>
            <p className="font-display text-lg" style={{ color: game?.accent }}>
              {game?.title ?? 'Connecting…'}
            </p>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className="flex items-center gap-1.5 text-xs">
            <span className={`h-2 w-2 rounded-full ${linked ? 'bg-emerald-400' : 'animate-pulse bg-amber-400'}`} />
            {linked ? 'Linked' : presence.connection === 'offline' ? 'Reconnecting' : 'Joining'}
          </span>
          <span className="font-mono text-[10px] text-foam/50">
            {presence.roomId}
            {latency !== null ? ` · ${latency} ms` : ''}
          </span>
        </div>
      </header>

      {(presence.error || lookupError || error) && !blocking && (
        <p className="mt-3 rounded-2xl bg-white/5 px-4 py-3 text-sm leading-6 text-foam/80">{presence.error || lookupError || error}</p>
      )}

      {blocking ? (
        <div className="flex flex-1 flex-col justify-center">
          <h1 className="font-display text-3xl">Can&apos;t join this room.</h1>
          <p className="mt-3 text-foam/70">{presence.error}</p>
        </div>
      ) : (
        <>
          {/* Swing zone: live visual of the phone as a racket/bat. */}
          <section
            key={hitPulse}
            className="relative mt-4 flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[32px] border border-white/10 bg-black/30"
            style={{ boxShadow: flash ? `inset 0 0 80px ${flash.color}66` : hitPulse ? `inset 0 0 60px ${accent}33` : undefined }}
          >
            <Equipment gameId={gameId} tilt={tilt} accent={accent} />
            {gesture && (
              <p key={gesture.key} className="animate-rise absolute inset-x-0 top-5 text-center font-display text-3xl italic" style={{ color: accent }}>
                {gestureLabel(gesture.label as GestureType, shots)}
              </p>
            )}
            {flash && (
              <p key={flash.key} className="animate-rise absolute inset-x-0 bottom-6 text-center font-display text-4xl" style={{ color: flash.color }}>
                {flash.text}
              </p>
            )}
            {ready && !gesture && !flash && (
              <p className="absolute inset-x-0 bottom-5 text-center font-mono text-[10px] tracking-[0.22em] text-foam/40">
                {sensorsLive ? 'SWING THE PHONE TO PLAY' : 'USE THE TOUCH CONTROLS'}
              </p>
            )}
          </section>

          {/* Setup: two steps, no jargon. */}
          {!ready && (
            <section className="mt-4 rounded-[28px] border border-white/10 bg-white/5 p-5">
              {phase === 'uncalibrated' && (
                <>
                  <p className="font-mono text-[10px] tracking-[0.22em] text-foam/50">STEP 1 OF 2</p>
                  <h2 className="mt-1 font-display text-2xl">Turn this phone into your {gameId === 'cricket' ? 'bat' : 'racket'}</h2>
                  <p className="mt-2 text-sm leading-6 text-foam/70">Allow motion access. Your phone never leaves your hand — the laptop is the screen.</p>
                  <BigButton accent={accent} onClick={() => void enable()}>
                    Enable motion
                  </BigButton>
                </>
              )}
              {phase === 'neutral' && (
                <>
                  <p className="font-mono text-[10px] tracking-[0.22em] text-foam/50">STEP 2 OF 2</p>
                  <h2 className="mt-1 font-display text-2xl">Hold it like a {gameId === 'cricket' ? 'bat handle' : 'racket grip'}</h2>
                  <p className="mt-2 text-sm leading-6 text-foam/70">
                    Screen facing you, comfortable and relaxed. This becomes &ldquo;centre&rdquo; — tilt away from it to move.
                  </p>
                  <div className="mt-3 flex items-center gap-2 text-sm">
                    <span className="text-foam/60">Playing hand</span>
                    <button type="button" onClick={toggleHand} className="rounded-full border border-white/15 px-3 py-1">
                      {hand === 'right' ? 'Right-handed' : 'Left-handed'}
                    </button>
                  </div>
                  <BigButton accent={accent} onClick={setGrip}>
                    Set my grip
                  </BigButton>
                </>
              )}
              {phase === 'swing' && <p className="text-center text-sm text-foam/70">Finishing setup…</p>}
            </section>
          )}

          {ready && (
            <section className="mt-3 flex flex-col gap-3">
              <button
                type="button"
                className="select-none rounded-[24px] py-5 font-display text-2xl text-ink active:scale-[0.98]"
                style={{ background: accent }}
                onPointerDown={() => controllerRef.current?.setButton('action', true)}
                onPointerUp={() => controllerRef.current?.setButton('action', false)}
                onPointerCancel={() => controllerRef.current?.setButton('action', false)}
                onPointerLeave={() => controllerRef.current?.setButton('action', false)}
              >
                {gameId === 'cricket' ? 'Tap · start / bowl' : 'Tap · start / serve'}
              </button>

              {touch && (
                <div className="grid grid-cols-[auto_1fr] gap-3">
                  <Pad onChange={(x, y) => controllerRef.current?.setPointerMovement(x, y)} />
                  <div className="grid grid-cols-2 gap-2">
                    {shots.map((shot) => (
                      <button
                        key={`${gameId}-${shot.type}`}
                        type="button"
                        className="rounded-2xl bg-white/10 px-3 py-4 text-sm font-semibold active:bg-white/20"
                        onPointerDown={() => {
                          if (shot.type === 'SPECIAL_ACTION') controllerRef.current?.setButton('special', true);
                          controllerRef.current?.triggerGesture(shot.type, 0.8, 1);
                        }}
                        onPointerUp={() => {
                          if (shot.type === 'SPECIAL_ACTION') controllerRef.current?.setButton('special', false);
                        }}
                      >
                        {shot.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Chip onClick={recenter}>Recenter</Chip>
                <Chip onClick={toggleHand}>{hand === 'right' ? 'Right hand' : 'Left hand'}</Chip>
                <Chip onClick={() => setTouch((v) => !v)}>{touch ? 'Hide touch' : 'Touch controls'}</Chip>
                <Chip onClick={() => setShowMoves((v) => !v)}>{showMoves ? 'Hide moves' : 'How to play'}</Chip>
              </div>
              <label className="flex items-center gap-3 text-xs text-foam/60">
                Tilt sensitivity
                <input
                  className="flex-1"
                  type="range"
                  min={0.65}
                  max={1.45}
                  step={0.05}
                  value={sensitivity}
                  style={{ accentColor: accent }}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    setSensitivity(value);
                    controllerRef.current?.setSensitivity(value);
                  }}
                />
              </label>
              {showMoves && gameId && (
                <ul className="space-y-1.5 rounded-2xl bg-white/5 p-3 text-sm">
                  {MOVES[gameId].map(([move, does]) => (
                    <li key={move} className="flex justify-between gap-3">
                      <span className="text-foam">{move}</span>
                      <span className="text-right text-foam/60">{does}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}

/** Racket / bat silhouette that follows the phone: lean = move, face turn = aim. */
function Equipment({ gameId, tilt, accent }: { gameId: GameId | null; tilt: { x: number; y: number; aim: number }; accent: string }) {
  const bat = gameId === 'cricket';
  const style = {
    transform: `translate(${tilt.x * 28}%, ${-tilt.y * 14}%) rotate(${tilt.x * 22 + tilt.aim * 14}deg)`,
    transition: 'transform 60ms linear',
  };
  return (
    <div className="flex flex-col items-center" style={style} aria-hidden>
      {bat ? (
        <>
          <div className="h-44 w-16 rounded-b-[18px] rounded-t-md border-2 border-white/30 bg-gradient-to-b from-[#f3dfb1] to-[#d9bd84] shadow-2xl" />
          <div className="h-20 w-4 rounded-b-full" style={{ background: accent }} />
        </>
      ) : (
        <>
          <div
            className="grid h-40 w-32 place-items-center rounded-[50%] border-[6px] shadow-2xl"
            style={{
              borderColor: accent,
              background: gameId === 'table-tennis' ? '#c8283c' : 'repeating-linear-gradient(0deg, rgba(255,255,255,0.18) 0 2px, transparent 2px 10px), repeating-linear-gradient(90deg, rgba(255,255,255,0.18) 0 2px, transparent 2px 10px)',
            }}
          />
          <div className="h-6 w-3" style={{ background: accent }} />
          <div className="h-20 w-5 rounded-b-xl bg-[#1d1f26] ring-1 ring-white/20" />
        </>
      )}
    </div>
  );
}

function BigButton({ children, onClick, accent }: { children: React.ReactNode; onClick: () => void; accent: string }) {
  return (
    <button type="button" onClick={onClick} className="mt-4 w-full rounded-2xl py-4 font-display text-xl text-ink active:scale-[0.98]" style={{ background: accent }}>
      {children}
    </button>
  );
}

function Chip({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="rounded-full border border-white/15 bg-white/5 px-3 py-2 text-foam/80 active:bg-white/15">
      {children}
    </button>
  );
}

function Pad({ onChange }: { onChange: (x: number | null, y: number | null) => void }) {
  const hold = (x: number, y: number) => onChange(x, y);
  return (
    <div className="grid h-36 w-28 grid-cols-3 grid-rows-3 gap-1">
      <span />
      <PadKey label="Up" onDown={() => hold(0, 1)} onUp={() => onChange(null, null)} />
      <span />
      <PadKey label="Left" onDown={() => hold(-1, 0)} onUp={() => onChange(null, null)} />
      <span className="rounded-full bg-white/5" />
      <PadKey label="Right" onDown={() => hold(1, 0)} onUp={() => onChange(null, null)} />
      <span />
      <PadKey label="Down" onDown={() => hold(0, -1)} onUp={() => onChange(null, null)} />
      <span />
    </div>
  );
}

function PadKey({ label, onDown, onUp }: { label: string; onDown: () => void; onUp: () => void }) {
  return (
    <button type="button" aria-label={label} className="rounded-xl bg-white/10 text-xs" onPointerDown={onDown} onPointerUp={onUp} onPointerLeave={onUp}>
      {label[0]}
    </button>
  );
}

function gestureLabel(type: GestureType, shots: Shot[]): string {
  const named = shots.find((shot) => shot.type === type);
  if (named) return named.label;
  return type.replaceAll('_', ' ').toLowerCase();
}
