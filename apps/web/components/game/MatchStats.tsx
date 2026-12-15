import type { MatchSummary } from '@/lib/matchSummary';

/** End-of-match card: rally record, shots, winners and errors, and one thing to work on. */
export function MatchStats({
  stats,
  best,
  newBest,
  accent,
  playerLabel,
  solo,
}: {
  stats: MatchSummary;
  best: number;
  newBest: boolean;
  accent: string;
  playerLabel: string;
  solo: boolean;
}) {
  const me = solo ? 'Your' : `${playerLabel}`;
  const tiles = [
    { label: 'Longest rally', value: stats.longestRally, note: newBest ? 'New best' : best > stats.longestRally ? `Best ${best}` : '' },
    { label: `${me} shots`, value: stats.shots.player, note: '' },
    { label: `${me} winners`, value: stats.winners.player, note: stats.aces.player ? `${stats.aces.player} ace${stats.aces.player > 1 ? 's' : ''}` : '' },
    { label: `${me} errors`, value: stats.errors.player, note: '' },
  ];
  return (
    <div className="mt-6 rounded-[24px] border border-white/10 bg-navy/70 p-5 text-left backdrop-blur-md">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map((tile) => (
          <div key={tile.label} className="rounded-2xl bg-white/[0.04] px-4 py-3">
            <dt className="text-[11px] tracking-[0.14em] text-mist">{tile.label.toUpperCase()}</dt>
            <dd className="mt-1 flex items-baseline gap-2">
              <span className="font-display text-3xl tabular-nums text-foam">{tile.value}</span>
              {tile.note && (
                <span className="rounded-md px-1.5 py-0.5 text-xs font-semibold" style={{ background: `${accent}26`, color: accent }}>
                  {tile.note}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {solo && stats.weakness && (
        <p className="mt-4 border-t border-white/10 pt-4 text-sm leading-6 text-mist">
          <span className="font-medium text-foam">Work on: {stats.weakness.category}</span> ({stats.weakness.count} points lost)
          {stats.weakness.tip ? ` · ${stats.weakness.tip}` : ''}
        </p>
      )}
    </div>
  );
}
