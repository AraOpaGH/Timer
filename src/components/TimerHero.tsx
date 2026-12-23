import { Play, Square } from 'lucide-react';
import { formatClock } from '../utils/time';

interface TimerHeroProps {
  todaySeconds: number;
  sessionSeconds: number;
  isRunning: boolean;
  onToggleTimer: () => void;
}

export function TimerHero({
  todaySeconds,
  sessionSeconds,
  isRunning,
  onToggleTimer,
}: TimerHeroProps) {
  return (
    <section
      aria-label="Study timer"
      className="flex flex-col items-center justify-center text-center"
    >
      <div
        className="font-clock font-extralight tracking-[-0.02em] leading-none text-white select-none transition-colors duration-700"
        style={{ fontSize: 'clamp(3.75rem, 9vw, 6rem)' }}
        aria-live="polite"
      >
        {formatClock(todaySeconds)}
      </div>

      <div className="mt-8 flex items-center justify-center">
        <button
          type="button"
          onClick={onToggleTimer}
          onKeyDown={(e) => {
            if (e.code === 'Space' || e.key === ' ') e.preventDefault();
          }}
          aria-pressed={isRunning}
          aria-label={isRunning ? 'Stop timer' : 'Start timer'}
          className={`inline-flex items-center justify-center h-11 rounded-full transition-all duration-300 active:scale-[0.97] whitespace-nowrap shrink-0 ${
            isRunning
              ? 'gap-2.5 px-6 bg-black/45 text-green-400 border border-green-400/50 hover:border-green-300/80 hover:bg-green-950/35 tabular-nums text-[15px] font-light tracking-[0.03em]'
              : 'w-14 bg-white text-black hover:bg-neutral-200'
          }`}
        >
          {isRunning ? (
            <>
              <Square className="w-2.5 h-2.5 fill-green-400 text-green-400 shrink-0" aria-hidden="true" />
              <span>{formatClock(sessionSeconds)}</span>
            </>
          ) : (
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" aria-hidden="true" />
          )}
        </button>
      </div>
    </section>
  );
}
