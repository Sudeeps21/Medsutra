import clsx from 'clsx';
import { getActiveBarsCount, useNoiseMeter, type NoiseLevel } from '../noise';

export interface NoiseMeterProps {
  enabled?: boolean;
  db?: number;
  level?: NoiseLevel;
}

export function NoiseMeter({ enabled = true, db: propDb, level: propLevel }: NoiseMeterProps) {
  const live = useNoiseMeter(enabled && propDb === undefined);
  const db = propDb ?? live.db;
  const level = propLevel ?? live.level;
  const activeBars = getActiveBarsCount(db);

  const barHeights = ['h-2', 'h-3', 'h-4', 'h-5', 'h-6'];

  return (
    <div
      className="inline-flex items-end gap-1.5 px-3 py-1.5 rounded-full bg-white border border-slate-200 shadow-sm"
      aria-label={`Ambient noise ${db} dBFS (${level})`}
      data-testid="noise-meter"
      data-level={level}
    >
      <div className="flex items-end gap-1 h-6">
        {barHeights.map((heightCls, idx) => {
          const active = idx < activeBars;
          const colorCls = !active
            ? 'bg-slate-200'
            : level === 'loud'
              ? 'bg-red-600'
              : level === 'moderate'
                ? 'bg-amber-500'
                : 'bg-teal-600';
          return (
            <span
              key={heightCls}
              className={clsx('w-1.5 rounded-sm transition-colors', heightCls, colorCls)}
            />
          );
        })}
      </div>
      <span className="text-[16px] font-medium text-slate-700 tabular-nums">
        {level === 'loud' ? 'Loud' : level === 'moderate' ? 'Moderate' : 'Quiet'} ({Math.round(db)} dB)
      </span>
    </div>
  );
}
