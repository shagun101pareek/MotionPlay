export const GAME_IDS = ['badminton', 'table-tennis', 'tennis', 'cricket'] as const;
export type GameId = (typeof GAME_IDS)[number];

/** Library entries that appear on the console but cannot create rooms yet. */
export const COMING_SOON_IDS = ['squash', 'pickleball', 'padel', 'racquetball'] as const;
export type ComingSoonId = (typeof COMING_SOON_IDS)[number];

export type CatalogId = GameId | ComingSoonId;

export const PLAY_MODES = ['single', 'versus'] as const;
export type PlayMode = (typeof PLAY_MODES)[number];

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export type GameStatus = 'playable' | 'coming-soon';

export interface GameCatalogEntry {
  id: CatalogId;
  slug: CatalogId;
  title: string;
  genre: string;
  players: string;
  control: string;
  status: GameStatus;
  summary: string;
  pointsLabel: string;
  mode: PlayMode | 'preview';
  /** Theme colours used by the lobby, HUD and the phone controller. */
  accent: string;
  accentSoft: string;
}

export const GAME_CATALOG: readonly GameCatalogEntry[] = [
  {
    id: 'badminton',
    slug: 'badminton',
    title: 'Badminton',
    genre: 'Racket sport',
    players: '1–2 players',
    control: 'Tilt to move · swing to hit',
    status: 'playable',
    summary: 'Glide across an indoor arena court and swing the phone to drive, clear, drop, or smash the shuttle.',
    pointsLabel: 'First to 11, win by 2',
    mode: 'single',
    accent: '#8d7bff',
    accentSoft: '#2a2350',
  },
  {
    id: 'table-tennis',
    slug: 'table-tennis',
    title: 'Table Tennis',
    genre: 'Racket sport',
    players: '1–2 players',
    control: 'Tilt to place · swing to hit',
    status: 'playable',
    summary: 'Fast exchanges under arena lights. Tilt to place the bat, then flick forehands, backhands, and smashes.',
    pointsLabel: 'First to 11, win by 2',
    mode: 'single',
    accent: '#ff8a3d',
    accentSoft: '#3a2214',
  },
  {
    id: 'tennis',
    slug: 'tennis',
    title: 'Lawn Tennis',
    genre: 'Racket sport',
    players: '1–2 players',
    control: 'Tilt to move · swing to hit',
    status: 'playable',
    summary: 'Centre-court grass in the afternoon sun. Swing to serve, then rally with forehands, backhands, and volleys.',
    pointsLabel: 'First to 3 games · 15 / 30 / 40',
    mode: 'single',
    accent: '#c6f54e',
    accentSoft: '#1f3317',
  },
  {
    id: 'cricket',
    slug: 'cricket',
    title: 'Cricket',
    genre: 'Bat and ball',
    players: '1–2 players',
    control: 'Swing to bat · swing to bowl',
    status: 'playable',
    summary: 'Floodlit stadium, two-over chase. Time the swing to the delivery — or hand a phone to a friend to bowl at you.',
    pointsLabel: 'Two overs · 3 wickets',
    mode: 'single',
    accent: '#3ec6ff',
    accentSoft: '#11283a',
  },
  {
    id: 'squash',
    slug: 'squash',
    title: 'Squash',
    genre: 'Racket sport',
    players: '1 player',
    control: 'Tilt, swing',
    status: 'coming-soon',
    summary: 'Glass-walled court pressure and front-wall drives. MotionPlay squash is in development.',
    pointsLabel: 'Coming soon',
    mode: 'preview',
    accent: '#6b7a90',
    accentSoft: '#1a2130',
  },
  {
    id: 'pickleball',
    slug: 'pickleball',
    title: 'Pickleball',
    genre: 'Racket sport',
    players: '1 player',
    control: 'Tilt, swing',
    status: 'coming-soon',
    summary: 'Kitchen rules, soft hands, and punch volleys. Motion controls are being tuned.',
    pointsLabel: 'Coming soon',
    mode: 'preview',
    accent: '#6b7a90',
    accentSoft: '#1a2130',
  },
  {
    id: 'padel',
    slug: 'padel',
    title: 'Padel',
    genre: 'Racket sport',
    players: '1 player',
    control: 'Tilt, swing',
    status: 'coming-soon',
    summary: 'Enclosed court walls and collaborative rallies. Playable padel arrives next.',
    pointsLabel: 'Coming soon',
    mode: 'preview',
    accent: '#6b7a90',
    accentSoft: '#1a2130',
  },
  {
    id: 'racquetball',
    slug: 'racquetball',
    title: 'Racquetball',
    genre: 'Racket sport',
    players: '1 player',
    control: 'Tilt, swing',
    status: 'coming-soon',
    summary: 'High-speed indoor wall play with pinch and splat shots. Currently listed as coming soon.',
    pointsLabel: 'Coming soon',
    mode: 'preview',
    accent: '#6b7a90',
    accentSoft: '#1a2130',
  },
] as const;

export function isGameId(value: unknown): value is GameId {
  return typeof value === 'string' && (GAME_IDS as readonly string[]).includes(value);
}

export function isComingSoonId(value: unknown): value is ComingSoonId {
  return typeof value === 'string' && (COMING_SOON_IDS as readonly string[]).includes(value);
}

export function isCatalogId(value: unknown): value is CatalogId {
  return isGameId(value) || isComingSoonId(value);
}

export function isPlayMode(value: unknown): value is PlayMode {
  return value === 'single' || value === 'versus';
}

/** Controller seats. Slot 1 is always the near-side player; slot 2 exists only in versus rooms. */
export const CONTROLLER_SLOTS = [1, 2] as const;
export type ControllerSlot = (typeof CONTROLLER_SLOTS)[number];

export function isControllerSlot(value: unknown): value is ControllerSlot {
  return value === 1 || value === 2;
}

export function slotsForMode(mode: PlayMode): readonly ControllerSlot[] {
  return mode === 'versus' ? CONTROLLER_SLOTS : [1];
}

export function isDifficulty(value: unknown): value is Difficulty {
  return value === 'easy' || value === 'medium' || value === 'hard';
}

export function getGame(id: CatalogId): GameCatalogEntry {
  const entry = GAME_CATALOG.find((game) => game.id === id);
  if (!entry) throw new Error(`Unknown game: ${id}`);
  return entry;
}

export function getPlayableGames(): readonly GameCatalogEntry[] {
  return GAME_CATALOG.filter((game) => game.status === 'playable');
}

export function canCreateRoom(id: unknown): id is GameId {
  return isGameId(id) && getGame(id).status === 'playable';
}
