import type { MatchLog, Side } from './gameBridge';

export interface MatchSummary {
  points: number;
  longestRally: number;
  shots: Record<Side, number>;
  /** Points a side won outright: the other side could not return the ball. Aces included. */
  winners: Record<Side, number>;
  /** Points a side gave away with its own shot: net, out, fault. */
  errors: Record<Side, number>;
  aces: Record<Side, number>;
  /** The most common way Player 1 lost points, when it happened at least twice. */
  weakness: { category: string; count: number; tip: string } | null;
}

const OTHER: Record<Side, Side> = { player: 'opponent', opponent: 'player' };

export function summarize(log: MatchLog): MatchSummary {
  const zero = () => ({ player: 0, opponent: 0 });
  const winners = zero();
  const errors = zero();
  const aces = zero();
  let longestRally = 0;
  const lost = new Map<string, { count: number; tip: string }>();

  for (const point of log.points) {
    longestRally = Math.max(longestRally, point.rally);
    if (point.error) errors[OTHER[point.winner]] += 1;
    else winners[point.winner] += 1;
    if (point.category === 'Ace') aces[point.winner] += 1;
    if (point.winner === 'opponent') {
      const entry = lost.get(point.category) ?? { count: 0, tip: '' };
      entry.count += 1;
      // The coaching half of a hint comes after the separator: "Too late · start the swing…".
      entry.tip = point.hint.split(' · ')[1] ?? entry.tip;
      lost.set(point.category, entry);
    }
  }

  let weakness: MatchSummary['weakness'] = null;
  for (const [category, entry] of lost) {
    if (entry.count >= 2 && (!weakness || entry.count > weakness.count)) weakness = { category, count: entry.count, tip: entry.tip };
  }

  return { points: log.points.length, longestRally, shots: { ...log.shots }, winners, errors, aces, weakness };
}
