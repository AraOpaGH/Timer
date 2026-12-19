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
        className="font-clock font-extralight tracking-[-0.035em] leading-none text-white select-none transition-colors duration-700"
        style={{ fontSize: 'clamp(3.75rem, 9.5vw, 6.25rem)' }}
        aria-live="polite"
      >
        {formatClock(todaySeconds)}
      </div>

      <div className="mt-2.5 h-5 flex items-center justify-center font-mono tabular-nums text-[12px] tracking-[0.03em]">
        <span
          className={`text-green-400 transition-opacity duration-500 ${
            isRunning ? 'opacity-90' : 'opacity-0'
          }`}
        >
          +{formatClock(sessionSeconds)}
        </span>
      </div>

      <div className="mt-4">
        <button
          type="button"
          onClick={onToggleTimer}
          aria-pressed={isRunning}
          className={`inline-flex items-center justify-center gap-2.5 min-w-[144px] h-11 px-7 rounded-full text-[14px] font-normal tracking-[0.02em] transition-all duration-300 active:scale-[0.98] whitespace-nowrap shrink-0 ${
            isRunning
              ? 'bg-black/45 text-white border border-green-400/55 hover:border-green-300/80 hover:bg-green-950/35'
              : 'bg-white text-black hover:bg-neutral-200'
          }`}
        >
          {isRunning ? (
            <>
              <Square className="w-3 h-3 fill-green-400 text-green-400" aria-hidden="true" />
              <span>Stop</span>
            </>
          ) : (
            <>
              <Play className="w-3 h-3 fill-current ml-0.5" aria-hidden="true" />
              <span>Start</span>
            </>
          )}
        </button>
      </div>
    </section>
  );
}
