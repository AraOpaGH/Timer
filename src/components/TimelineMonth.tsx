import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { DayColumn, SleepWakeBounds } from '../types';
import {
  formatClock12Short,
  formatDuration,
  formatMonthLabel,
  formatOffsetHourLabel,
  formatReadableDate,
} from '../utils/time';

interface TimelineMonthProps {
  monthKey: string;
  columns: DayColumn[];
  sleepWake: SleepWakeBounds;
  nowMs: number;
  showGraph: boolean;
  canPrev: boolean;
  canNext: boolean;
  onPrevMonth: () => void;
  onNextMonth: () => void;
}

interface HoverInfo {
  col: DayColumn;
  xPercent: number;
}

// Even 3-hour reference offsets measured from 1:00 AM top edge (4a, 7a, 10a, 1p, 4p, 7p, 10p)
const FULL_DAY_ANCHOR_OFFSETS = [3, 6, 9, 12, 15, 18, 21] as const;

export function TimelineMonth({
  monthKey,
  columns,
  sleepWake,
  nowMs,
  showGraph,
  canPrev,
  canNext,
  onPrevMonth,
  onNextMonth,
}: TimelineMonthProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);

  const wakePct = (sleepWake.wakeOffsetHours / 24) * 100;
  const sleepPct = (sleepWake.sleepOffsetHours / 24) * 100;
  const hasPager = canPrev || canNext;

  const maxHoursCeiling = useMemo(() => {
    let peak = 0;
    for (const c of columns) {
      if (c.totalSeconds > peak) peak = c.totalSeconds;
    }
    const peakHours = peak / 3600;
    return peakHours <= 1 ? 1 : Math.ceil(peakHours);
  }, [columns]);

  // Build non-colliding full-day time anchor labels around the calibrated wake/sleep dividers
  const timeAnchors = useMemo(() => {
    return FULL_DAY_ANCHOR_OFFSETS.map((offset) => {
      const tooCloseToWake = Math.abs(offset - sleepWake.wakeOffsetHours) < 1.25;
      const tooCloseToSleep = Math.abs(offset - sleepWake.sleepOffsetHours) < 1.25;
      return {
        offset,
        pct: (offset / 24) * 100,
        label: formatOffsetHourLabel(offset),
        showLabel: !tooCloseToWake && !tooCloseToSleep,
        isMidday: offset === 12, // 1:00 PM center of the 1a–1a cycle
      };
    });
  }, [sleepWake.wakeOffsetHours, sleepWake.sleepOffsetHours]);

  const lastDayNum = columns.length;
  const hoveredDayKey = hoverInfo?.col.dateKey ?? null;

  const handleHoverDay = (el: HTMLDivElement, col: DayColumn) => {
    const track = trackRef.current;
    if (!track) return;
    const tRect = track.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const center = eRect.left + eRect.width / 2 - tRect.left;
    const rawPct = tRect.width > 0 ? (center / tRect.width) * 100 : 50;
    setHoverInfo({
      col,
      xPercent: Math.min(86, Math.max(14, rawPct)),
    });
  };

  const hoveredRanges = useMemo(() => {
    if (!hoverInfo || hoverInfo.col.segments.length === 0) {
      return null;
    }
    const segs = hoverInfo.col.segments;
    const shown = segs.slice(0, 2).map(
      (s) =>
        `${formatClock12Short(s.startedAt)}–${s.isLive ? 'now' : formatClock12Short(s.endedAt)}`
    );
    if (segs.length > 2) shown.push(`+${segs.length - 2}`);
    return shown.join(', ');
  }, [hoverInfo]);

  const dayNumbers = useMemo(() => {
    const todayCol = columns.find((c) => c.isToday);
    const mid = Math.ceil(lastDayNum / 2);
    const anchors = [1, mid, lastDayNum];
    const shown = new Set<number>();
    if (todayCol) {
      shown.add(todayCol.dayOfMonth);
      for (const a of anchors) {
        if (Math.abs(a - todayCol.dayOfMonth) >= 3) {
          shown.add(a);
        }
      }
    } else {
      for (const a of anchors) shown.add(a);
    }
    return shown;
  }, [columns, lastDayNum]);

  return (
    <section
      aria-label={showGraph ? 'Daily hours graph' : '24-hour daily timeline'}
      className="w-full"
      onMouseLeave={() => setHoverInfo(null)}
    >
      {/* Minimal month header (no Peak readout, no duplicate green total) */}
      <div className="flex items-center justify-between gap-4 mb-2.5 pl-[48px] pr-1">
        <span className="text-[12px] font-mono tabular-nums text-white/55">
          {formatMonthLabel(monthKey)}
        </span>

        {hasPager && (
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onPrevMonth}
              disabled={!canPrev}
              aria-label="Previous month"
              className="w-7 h-7 flex items-center justify-center rounded text-white/55 hover:text-white hover:bg-white/[0.08] disabled:opacity-25 disabled:pointer-events-none transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onNextMonth}
              disabled={!canNext}
              aria-label="Next month"
              className="w-7 h-7 flex items-center justify-center rounded text-white/55 hover:text-white hover:bg-white/[0.08] disabled:opacity-25 disabled:pointer-events-none transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Whisper-quiet floating tooltip row */}
      <div className="relative h-6 mb-1.5 ml-[48px]" aria-live="polite">
        {hoverInfo && (
          <div
            className="pointer-events-none absolute bottom-0 -translate-x-1/2 whitespace-nowrap text-[11px] font-mono tabular-nums bg-black/95 border border-white/20 px-2.5 py-0.5 rounded"
            style={{ left: `${hoverInfo.xPercent}%` }}
          >
            <span className="text-white/75">{formatReadableDate(hoverInfo.col.dateKey)}</span>
            <span className="mx-1.5 text-white/25">·</span>
            <span className={hoverInfo.col.totalSeconds > 0 ? 'text-green-400' : 'text-white/40'}>
              {hoverInfo.col.totalSeconds > 0 ? formatDuration(hoverInfo.col.totalSeconds) : '0m'}
            </span>
            {hoveredRanges && (
              <>
                <span className="mx-1.5 text-white/25">·</span>
                <span className="text-white/55">{hoveredRanges}</span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Fixed-height non-scrolling main view */}
      {!showGraph ? (
        <div className="flex items-stretch w-full">
          {/* Left Y-axis: full-day 3-hour time anchors + calibrated wake/sleep labels */}
          <div className="relative w-[48px] shrink-0 h-[clamp(228px,38vh,320px)] pr-2.5 select-none">
            <span className="absolute right-2.5 top-0 -translate-y-1/2 text-[11px] font-mono tabular-nums text-white/45">
              1a
            </span>

            {timeAnchors.map(
              (a) =>
                a.showLabel && (
                  <span
                    key={`lbl-${a.offset}`}
                    className={`absolute right-2.5 -translate-y-1/2 text-[11px] font-mono tabular-nums ${
                      a.isMidday ? 'text-white/40' : 'text-white/25'
                    }`}
                    style={{ top: `${a.pct}%` }}
                  >
                    {a.label}
                  </span>
                )
            )}

            <span
              className="absolute right-2.5 -translate-y-1/2 text-[11px] font-mono tabular-nums text-white/65"
              style={{ top: `${wakePct}%` }}
            >
              {sleepWake.wakeLabel}
            </span>
            <span
              className="absolute right-2.5 -translate-y-1/2 text-[11px] font-mono tabular-nums text-white/65"
              style={{ top: `${sleepPct}%` }}
            >
              {sleepWake.sleepLabel}
            </span>

            <span className="absolute right-2.5 bottom-0 translate-y-1/2 text-[11px] font-mono tabular-nums text-white/45">
              1a
            </span>
          </div>

          {/* 24-Hour Vertical-Line Track (1st -> end of month) */}
          <div
            ref={trackRef}
            className="relative flex-1 min-w-0 h-[clamp(228px,38vh,320px)] border-y border-white/[0.14]"
          >
            {/* Subtle awake-zone contrast band */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-0 right-0 bg-white/[0.016]"
              style={{
                top: `${wakePct}%`,
                height: `${Math.max(0, sleepPct - wakePct)}%`,
              }}
            />

            {/* Minimal full-day horizontal hour reference lines (4a, 7a, 10a, 1p, 4p, 7p, 10p) */}
            {timeAnchors.map((a) => (
              <div
                key={`line-${a.offset}`}
                aria-hidden="true"
                className={`pointer-events-none absolute left-0 right-0 z-[5] border-t ${
                  a.isMidday ? 'border-white/[0.10]' : 'border-white/[0.055]'
                }`}
                style={{ top: `${a.pct}%` }}
              />
            ))}

            {/* Horizontal divider: approximate wake time (~7a) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-0 right-0 border-t border-white/25 border-dashed z-10"
              style={{ top: `${wakePct}%` }}
            />

            {/* Horizontal divider: approximate sleep time (~10:30p) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-0 right-0 border-t border-white/25 border-dashed z-10"
              style={{ top: `${sleepPct}%` }}
            />

            {/* Vertical 24-hour lines for every day of the calendar month */}
            <div className="relative z-20 flex h-full w-full">
              {columns.map((col) => {
                const isHovered = hoveredDayKey === col.dateKey;
                const baseTrackColor = isHovered
                  ? 'rgba(255,255,255,0.32)'
                  : col.isToday
                    ? 'rgba(255,255,255,0.28)'
                    : col.isFuture
                      ? 'rgba(255,255,255,0.08)'
                      : 'rgba(255,255,255,0.16)';
                const nowPct =
                  col.isToday && nowMs >= col.windowStart && nowMs <= col.windowEnd
                    ? ((nowMs - col.windowStart) / (col.windowEnd - col.windowStart)) * 100
                    : null;

                return (
                  <div
                    key={col.dateKey}
                    onMouseEnter={(e) => handleHoverDay(e.currentTarget, col)}
                    className={`relative flex-1 min-w-0 h-full flex justify-center transition-colors duration-100 ${
                      isHovered ? 'bg-white/[0.045]' : ''
                    }`}
                  >
                    {/* Crisp 1px current-time horizontal tick on today's vertical line */}
                    {nowPct !== null && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-[9px] h-[1px] bg-white/85 z-30"
                        style={{ top: `${nowPct}%` }}
                      />
                    )}

                    {/* Vertical 24-hour track */}
                    <div
                      className="relative h-full w-[2.5px] sm:w-[4px] rounded-[1px] overflow-hidden"
                      style={{ backgroundColor: baseTrackColor }}
                    >
                      {col.segments.map((seg, i) => {
                        const topPct = Math.max(0, Math.min(100, seg.startFrac * 100));
                        const heightPct = Math.max(
                          0,
                          Math.min(100 - topPct, (seg.endFrac - seg.startFrac) * 100)
                        );
                        return (
                          <span
                            key={`${seg.startedAt}-${i}`}
                            className="absolute left-0 right-0 rounded-[1px]"
                            style={{
                              top: `${topPct}%`,
                              height: `${heightPct}%`,
                              minHeight: '2px',
                              backgroundColor: seg.isLive || isHovered ? '#4ade80' : '#22c55e',
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* Optional Daily Hours Bar Graph revealed via corner hover */
        <div className="flex items-stretch w-full">
          <div className="relative w-[48px] shrink-0 h-[clamp(228px,38vh,320px)] pr-2.5 select-none">
            <span className="absolute right-2.5 top-0 -translate-y-1/2 text-[11px] font-mono tabular-nums text-white/45">
              {maxHoursCeiling}h
            </span>
            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-mono tabular-nums text-white/30">
              {maxHoursCeiling / 2}h
            </span>
            <span className="absolute right-2.5 bottom-0 translate-y-1/2 text-[11px] font-mono tabular-nums text-white/45">
              0
            </span>
          </div>

          <div
            ref={trackRef}
            className="relative flex-1 min-w-0 h-[clamp(228px,38vh,320px)] border-b border-white/20 flex items-end"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-0 right-0 top-0 border-t border-white/[0.06]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-0 right-0 top-1/2 border-t border-white/[0.08] border-dashed"
            />

            {columns.map((col) => {
              const isHovered = hoveredDayKey === col.dateKey;
              const heightPct =
                col.totalSeconds > 0
                  ? Math.min(100, (col.totalSeconds / (maxHoursCeiling * 3600)) * 100)
                  : 0;
              const hasLive = col.segments.some((s) => s.isLive);

              return (
                <div
                  key={`g-${col.dateKey}`}
                  onMouseEnter={(e) => handleHoverDay(e.currentTarget, col)}
                  className={`relative flex-1 min-w-0 h-full flex items-end justify-center transition-colors duration-100 ${
                    isHovered ? 'bg-white/[0.045]' : ''
                  }`}
                >
                  {col.totalSeconds > 0 && (
                    <span
                      className="block w-[5px] sm:w-[9px] rounded-t-[1.5px] transition-colors duration-150"
                      style={{
                        height: `${heightPct}%`,
                        minHeight: '3px',
                        backgroundColor: hasLive || isHovered ? '#4ade80' : '#22c55e',
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Calendar month day markers: 1 .. mid .. end, plus subtle today dot */}
      <div className="ml-[48px] flex items-start mt-1.5 select-none">
        {columns.map((col) => {
          const showNum = dayNumbers.has(col.dayOfMonth) || col.isToday;
          return (
            <div key={`tick-${col.dateKey}`} className="flex-1 min-w-0 flex flex-col items-center">
              <span className="h-[5px] flex items-center justify-center">
                {col.isToday && (
                  <span
                    className="w-[3.5px] h-[3.5px] rounded-full bg-white"
                    aria-hidden="true"
                  />
                )}
              </span>
              {showNum && (
                <span
                  className={`mt-1 text-[10px] font-mono tabular-nums whitespace-nowrap ${
                    col.isToday ? 'text-white' : 'text-white/40'
                  }`}
                >
                  {col.dayOfMonth}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
