import { useEffect, useMemo, useRef, useState } from 'react';
import type { DayColumn, SleepWakeBounds } from '../types';
import {
  formatDuration,
  formatMonthLabel,
  formatOffsetHourLabel,
  formatReadableDate,
} from '../utils/time';

export interface MonthBlock {
  monthKey: string;
  columns: DayColumn[];
}

interface TimelineMonthProps {
  months: MonthBlock[];
  sleepWake: SleepWakeBounds;
  nowMs: number;
  showGraph: boolean;
}

interface HoverInfo {
  col: DayColumn;
  monthKey: string;
  xPercent: number;
}

// Even 3-hour reference offsets measured from 1:00 AM top edge (4a, 7a, 10a, 1p, 4p, 7p, 10p)
const FULL_DAY_ANCHOR_OFFSETS = [3, 6, 9, 12, 15, 18, 21] as const;

export function TimelineMonth({
  months,
  sleepWake,
  nowMs,
  showGraph,
}: TimelineMonthProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [isHoveredStage, setIsHoveredStage] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [visibleMonthKey, setVisibleMonthKey] = useState<string>(
    () => months[months.length - 1]?.monthKey ?? ''
  );
  const didInitialScrollRef = useRef(false);

  const hasMultipleMonths = months.length > 1;
  const wakePct = (sleepWake.wakeOffsetHours / 24) * 100;
  const sleepPct = (sleepWake.sleepOffsetHours / 24) * 100;

  // On mount (or when toggling view), jump cleanly to the latest (current) month
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    if (hasMultipleMonths && !didInitialScrollRef.current) {
      el.scrollLeft = el.scrollWidth;
      didInitialScrollRef.current = true;
    }
    const last = months[months.length - 1]?.monthKey;
    if (last && !hoverInfo) {
      setVisibleMonthKey(last);
    }
  }, [hasMultipleMonths, months, hoverInfo, showGraph]);

  // Convert mouse wheel vertical scroll to smooth horizontal month scrolling when overflowing
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 1) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    }
  };

  // Track which month is centered while scrolling
  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el || months.length <= 1) return;
    const center = el.scrollLeft + el.clientWidth / 2;
    const blocks = el.querySelectorAll<HTMLElement>('[data-month-key]');
    for (const b of blocks) {
      const left = b.offsetLeft;
      const right = left + b.offsetWidth;
      if (center >= left && center <= right) {
        const key = b.dataset.monthKey;
        if (key) setVisibleMonthKey(key);
        break;
      }
    }
  };

  const maxHoursCeiling = useMemo(() => {
    let peak = 0;
    for (const m of months) {
      for (const c of m.columns) {
        if (c.totalSeconds > peak) peak = c.totalSeconds;
      }
    }
    const peakHours = peak / 3600;
    return peakHours <= 1 ? 1 : Math.ceil(peakHours);
  }, [months]);

  // Non-colliding 3-hour reference anchors around the calibrated wake/sleep dividers
  const timeAnchors = useMemo(() => {
    return FULL_DAY_ANCHOR_OFFSETS.map((offset) => {
      const tooCloseToWake = Math.abs(offset - sleepWake.wakeOffsetHours) < 1.25;
      const tooCloseToSleep = Math.abs(offset - sleepWake.sleepOffsetHours) < 1.25;
      return {
        offset,
        pct: (offset / 24) * 100,
        label: formatOffsetHourLabel(offset),
        showLabel: !tooCloseToWake && !tooCloseToSleep,
        isMidday: offset === 12,
      };
    });
  }, [sleepWake.wakeOffsetHours, sleepWake.sleepOffsetHours]);

  const activeMonthLabelKey =
    hoverInfo?.monthKey ?? visibleMonthKey ?? months[months.length - 1]?.monthKey ?? '';

  const hoveredDayKey = hoverInfo?.col.dateKey ?? null;

  const handleHoverDay = (el: HTMLDivElement, col: DayColumn, monthKey: string) => {
    const stage = stageRef.current;
    if (!stage) return;
    const sRect = stage.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const center = eRect.left + eRect.width / 2 - sRect.left;
    const rawPct = sRect.width > 0 ? (center / sRect.width) * 100 : 50;
    setHoverInfo({
      col,
      monthKey,
      xPercent: Math.min(88, Math.max(12, rawPct)),
    });
  };

  // Helper computing non-colliding day marker numbers within each month block
  const getShownDayNumbers = (cols: DayColumn[]) => {
    const lastDay = cols.length;
    const mid = Math.ceil(lastDay / 2);
    const anchors = [1, mid, lastDay];
    const todayCol = cols.find((c) => c.isToday);
    const shown = new Set<number>();
    if (todayCol) {
      shown.add(todayCol.dayOfMonth);
      for (const a of anchors) {
        if (Math.abs(a - todayCol.dayOfMonth) >= 3) shown.add(a);
      }
    } else {
      for (const a of anchors) shown.add(a);
    }
    return shown;
  };

  const revealClass = `transition-opacity duration-300 ease-out ${
    isHoveredStage ? 'opacity-100' : 'opacity-0'
  }`;

  return (
    <section
      aria-label={showGraph ? 'Daily hours graph' : '24-hour daily timeline'}
      className="w-full"
      onMouseEnter={() => setIsHoveredStage(true)}
      onMouseLeave={() => {
        setIsHoveredStage(false);
        setHoverInfo(null);
      }}
    >
      {/* Symmetric outer row: equal left/right gutters so bars sit dead-center under the clock */}
      <div className="w-full px-[38px] sm:px-[52px]">
        {/* Hover-revealed month/year heading + minimal floating tooltip (fixed height -> zero layout shift) */}
        <div className="relative h-7 mb-2.5 flex items-center justify-between">
          <span
            className={`text-[12px] font-mono tabular-nums text-white/55 whitespace-nowrap select-none ${revealClass}`}
          >
            {activeMonthLabelKey ? formatMonthLabel(activeMonthLabelKey) : ''}
          </span>

          {hoverInfo && (
            <div
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-mono tabular-nums bg-black/95 border border-white/20 px-2.5 py-0.5 rounded z-40"
              style={{ left: `${hoverInfo.xPercent}%` }}
            >
              <span className="text-white/75">{formatReadableDate(hoverInfo.col.dateKey)}</span>
              <span className="mx-1.5 text-white/25">·</span>
              <span
                className={hoverInfo.col.totalSeconds > 0 ? 'text-green-400' : 'text-white/40'}
              >
                {hoverInfo.col.totalSeconds > 0
                  ? formatDuration(hoverInfo.col.totalSeconds)
                  : '0m'}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Main centered visualization area with balanced symmetric left/right axis gutters */}
      <div className="relative flex items-stretch w-full">
        {/* Left Y-axis gutter (labels hidden until hover) */}
        <div
          className={`relative w-[38px] sm:w-[52px] shrink-0 h-[clamp(224px,36vh,304px)] pr-2.5 sm:pr-3 select-none ${revealClass}`}
        >
          {!showGraph ? (
            <>
              <span className="absolute right-2.5 sm:right-3 top-0 -translate-y-1/2 text-[11px] font-mono tabular-nums text-white/40">
                1a
              </span>
              {timeAnchors.map(
                (a) =>
                  a.showLabel && (
                    <span
                      key={`lbl-${a.offset}`}
                      className={`absolute right-2.5 sm:right-3 -translate-y-1/2 text-[11px] font-mono tabular-nums ${
                        a.isMidday ? 'text-white/40' : 'text-white/25'
                      }`}
                      style={{ top: `${a.pct}%` }}
                    >
                      {a.label}
                    </span>
                  )
              )}
              <span
                className="absolute right-2.5 sm:right-3 -translate-y-1/2 text-[11px] font-mono tabular-nums text-white/65"
                style={{ top: `${wakePct}%` }}
              >
                {sleepWake.wakeLabel}
              </span>
              <span
                className="absolute right-2.5 sm:right-3 -translate-y-1/2 text-[11px] font-mono tabular-nums text-white/65"
                style={{ top: `${sleepPct}%` }}
              >
                {sleepWake.sleepLabel}
              </span>
              <span className="absolute right-2.5 sm:right-3 bottom-0 translate-y-1/2 text-[11px] font-mono tabular-nums text-white/40">
                1a
              </span>
            </>
          ) : (
            <>
              <span className="absolute right-2.5 sm:right-3 top-0 -translate-y-1/2 text-[11px] font-mono tabular-nums text-white/45">
                {maxHoursCeiling}h
              </span>
              <span className="absolute right-2.5 sm:right-3 top-1/2 -translate-y-1/2 text-[11px] font-mono tabular-nums text-white/30">
                {maxHoursCeiling / 2}h
              </span>
              <span className="absolute right-2.5 sm:right-3 bottom-0 translate-y-1/2 text-[11px] font-mono tabular-nums text-white/45">
                0
              </span>
            </>
          )}
        </div>

        {/* Centered bar stage (fixed height, smooth hidden-scrollbar horizontal month scrolling) */}
        <div
          ref={stageRef}
          className="relative flex-1 min-w-0 h-[clamp(224px,36vh,304px)]"
        >
          {/* Reference hairlines (hidden when idle, revealed gracefully on hover) */}
          {!showGraph ? (
            <div aria-hidden="true" className={`pointer-events-none absolute inset-0 ${revealClass}`}>
              <div className="absolute inset-x-0 top-0 border-t border-white/[0.12]" />
              <div className="absolute inset-x-0 bottom-0 border-b border-white/[0.12]" />
              {timeAnchors.map((a) => (
                <div
                  key={`line-${a.offset}`}
                  className={`absolute inset-x-0 z-[5] border-t ${
                    a.isMidday ? 'border-white/[0.10]' : 'border-white/[0.05]'
                  }`}
                  style={{ top: `${a.pct}%` }}
                />
              ))}
              <div
                className="absolute inset-x-0 z-10 border-t border-white/25 border-dashed"
                style={{ top: `${wakePct}%` }}
              />
              <div
                className="absolute inset-x-0 z-10 border-t border-white/25 border-dashed"
                style={{ top: `${sleepPct}%` }}
              />
            </div>
          ) : (
            <div aria-hidden="true" className={`pointer-events-none absolute inset-0 ${revealClass}`}>
              <div className="absolute inset-x-0 top-0 border-t border-white/[0.06]" />
              <div className="absolute inset-x-0 top-1/2 border-t border-white/[0.08] border-dashed" />
              <div className="absolute inset-x-0 bottom-0 border-b border-white/20" />
            </div>
          )}

          {/* Smooth trackpad / mouse-wheel scrollable month strip */}
          <div
            ref={scrollerRef}
            onWheel={handleWheel}
            onScroll={handleScroll}
            className="no-scrollbar relative z-20 flex w-full overflow-x-auto pb-8 -mb-8"
          >
            {months.map((monthBlock, mIdx) => {
              const shownNums = getShownDayNumbers(monthBlock.columns);
              const isFirstMonth = mIdx === 0;

              return (
                <div
                  key={monthBlock.monthKey}
                  data-month-key={monthBlock.monthKey}
                  className={`relative flex h-[clamp(224px,36vh,304px)] ${
                    hasMultipleMonths ? 'w-full shrink-0' : 'w-full flex-1'
                  }`}
                >
                  {/* Visual month start/end divider marker between months */}
                  {!isFirstMonth && (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute left-0 top-0 bottom-0 w-[1px] transition-opacity duration-300 ${
                        isHoveredStage ? 'bg-white/30' : 'bg-white/15'
                      }`}
                    />
                  )}

                  {/* End-of-month edge ticks subtle cue when hovering or multiple months exist */}
                  {isFirstMonth && hasMultipleMonths && (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute left-0 top-0 bottom-0 w-[1px] ${
                        isHoveredStage ? 'bg-white/18' : 'bg-transparent'
                      } transition-colors duration-300`}
                    />
                  )}

                  {monthBlock.columns.map((col) => {
                    const isHovered = hoveredDayKey === col.dateKey;
                    const awakeColor = isHovered
                      ? 'rgba(255,255,255,0.34)'
                      : col.isToday
                        ? 'rgba(255,255,255,0.30)'
                        : col.isFuture
                          ? 'rgba(255,255,255,0.09)'
                          : 'rgba(255,255,255,0.18)';

                    // Sleep portions vanish completely when not hovering the timeline!
                    const sleepColor = !isHoveredStage
                      ? 'rgba(255,255,255,0)'
                      : isHovered
                        ? 'rgba(255,255,255,0.13)'
                        : col.isToday
                          ? 'rgba(255,255,255,0.10)'
                          : col.isFuture
                            ? 'rgba(255,255,255,0.03)'
                            : 'rgba(255,255,255,0.06)';

                    const nowPct =
                      col.isToday && nowMs >= col.windowStart && nowMs <= col.windowEnd
                        ? ((nowMs - col.windowStart) / (col.windowEnd - col.windowStart)) * 100
                        : null;

                    const barHeightPct =
                      col.totalSeconds > 0
                        ? Math.min(100, (col.totalSeconds / (maxHoursCeiling * 3600)) * 100)
                        : 0;
                    const hasLive = col.segments.some((s) => s.isLive);

                    return (
                      <div
                        key={col.dateKey}
                        onMouseEnter={(e) =>
                          handleHoverDay(e.currentTarget, col, monthBlock.monthKey)
                        }
                        className={`relative flex-1 min-w-0 h-full flex ${
                          showGraph ? 'items-end justify-center' : 'justify-center'
                        } transition-colors duration-150 ${isHovered ? 'bg-white/[0.04]' : ''}`}
                      >
                        {!showGraph ? (
                          <>
                            {/* Current-time tick on today's line (fades in quietly on hover) */}
                            {nowPct !== null && (
                              <span
                                aria-hidden="true"
                                className={`pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-[9px] h-[1px] bg-white/85 z-30 ${revealClass}`}
                                style={{ top: `${nowPct}%` }}
                              />
                            )}

                            {/* Vertical 24-hour track: awake bar + fading sleep extension + always-visible green segments */}
                            <div className="relative h-full w-[2.5px] sm:w-[4px]">
                              {/* Top sleep zone segment (vanishes when idle) */}
                              <span
                                aria-hidden="true"
                                className="absolute inset-x-0 top-0 rounded-t-[1px] transition-opacity duration-300"
                                style={{
                                  height: `${Math.max(0, wakePct)}%`,
                                  backgroundColor: sleepColor,
                                }}
                              />
                              {/* Awake zone segment (always visible as minimal floating bar) */}
                              <span
                                aria-hidden="true"
                                className="absolute inset-x-0 rounded-[1px] transition-colors duration-200"
                                style={{
                                  top: `${wakePct}%`,
                                  height: `${Math.max(0, sleepPct - wakePct)}%`,
                                  backgroundColor: awakeColor,
                                }}
                              />
                              {/* Bottom sleep zone segment (vanishes when idle) */}
                              <span
                                aria-hidden="true"
                                className="absolute inset-x-0 bottom-0 rounded-b-[1px] transition-opacity duration-300"
                                style={{
                                  height: `${Math.max(0, 100 - sleepPct)}%`,
                                  backgroundColor: sleepColor,
                                }}
                              />

                              {/* Real studied segments — always visible even during sleep hours */}
                              {col.segments.map((seg, i) => {
                                const topPct = Math.max(0, Math.min(100, seg.startFrac * 100));
                                const heightPct = Math.max(
                                  0,
                                  Math.min(100 - topPct, (seg.endFrac - seg.startFrac) * 100)
                                );
                                return (
                                  <span
                                    key={`${seg.startedAt}-${i}`}
                                    className="absolute inset-x-0 rounded-[1px] z-10"
                                    style={{
                                      top: `${topPct}%`,
                                      height: `${heightPct}%`,
                                      minHeight: '2px',
                                      backgroundColor:
                                        seg.isLive || isHovered ? '#4ade80' : '#22c55e',
                                    }}
                                  />
                                );
                              })}
                            </div>
                          </>
                        ) : (
                          col.totalSeconds > 0 && (
                            <span
                              className="block w-[5px] sm:w-[9px] rounded-t-[1.5px] transition-colors duration-150"
                              style={{
                                height: `${barHeightPct}%`,
                                minHeight: '3px',
                                backgroundColor: hasLive || isHovered ? '#4ade80' : '#22c55e',
                              }}
                            />
                          )
                        )}

                        {/* Today dot (always visible) + Day number (revealed only on hover) */}
                        <span className="pointer-events-none absolute left-0 right-0 top-full pt-2 flex flex-col items-center">
                          <span className="h-[5px] flex items-center justify-center">
                            {col.isToday && (
                              <span
                                className="w-[3.5px] h-[3.5px] rounded-full bg-white"
                                aria-hidden="true"
                              />
                            )}
                          </span>
                          {(shownNums.has(col.dayOfMonth) || col.isToday) && (
                            <span
                              className={`mt-1 text-[11px] font-mono tabular-nums whitespace-nowrap ${revealClass} ${
                                col.isToday ? 'text-white' : 'text-white/40'
                              }`}
                            >
                              {col.dayOfMonth}
                            </span>
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>

        {/* Symmetric right gutter matching the left axis gutter so bars stay optically dead-center */}
        <div className="w-[38px] sm:w-[52px] shrink-0" aria-hidden="true" />
      </div>

      {/* Reserve clean bottom space matching the absolutely positioned day labels so spacing stays balanced */}
      <div className="h-8" aria-hidden="true" />
    </section>
  );
}
