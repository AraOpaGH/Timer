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
  onSelectToday: (dateKey: string) => void;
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
  onSelectToday,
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

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 1) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    }
  };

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

  // Scale ceiling & active-day reference stats (mean, median, max) for graph view
  const { maxHoursCeiling, avgSeconds, medianSeconds, peakSeconds, activeDayCount } = useMemo(() => {
    const activeTotals: number[] = [];
    let total = 0;
    for (const m of months) {
      for (const c of m.columns) {
        if (c.totalSeconds > 0) {
          activeTotals.push(c.totalSeconds);
          total += c.totalSeconds;
        }
      }
    }
    activeTotals.sort((a, b) => a - b);
    const count = activeTotals.length;
    const peak = count > 0 ? activeTotals[count - 1] : 0;
    const mean = count > 0 ? total / count : 0;
    const mid = Math.floor(count / 2);
    const median =
      count === 0
        ? 0
        : count % 2 === 1
          ? activeTotals[mid]
          : (activeTotals[mid - 1] + activeTotals[mid]) / 2;

    const peakHours = peak / 3600;
    const ceiling = peakHours <= 1 ? 1 : Math.ceil(peakHours);
    return {
      maxHoursCeiling: ceiling,
      avgSeconds: mean,
      medianSeconds: median,
      peakSeconds: peak,
      activeDayCount: count,
    };
  }, [months]);

  const ceilingSeconds = maxHoursCeiling * 3600;
  const avgPctFromBottom =
    avgSeconds > 0 ? Math.min(100, (avgSeconds / ceilingSeconds) * 100) : null;
  const rawMedianPct =
    activeDayCount >= 3 && medianSeconds > 0
      ? Math.min(100, (medianSeconds / ceilingSeconds) * 100)
      : null;
  const rawPeakPct =
    activeDayCount >= 2 && peakSeconds > 0
      ? Math.min(100, (peakSeconds / ceilingSeconds) * 100)
      : null;

  // Draw secondary lines only when visually distinct from mean (≥ 2% apart)
  const peakPctFromBottom =
    rawPeakPct !== null &&
    (avgPctFromBottom === null || Math.abs(rawPeakPct - avgPctFromBottom) >= 2)
      ? rawPeakPct
      : null;
  const medianPctFromBottom =
    rawMedianPct !== null &&
    (avgPctFromBottom === null || Math.abs(rawMedianPct - avgPctFromBottom) >= 2) &&
    (peakPctFromBottom === null || Math.abs(rawMedianPct - peakPctFromBottom) >= 2)
      ? rawMedianPct
      : null;

  // Always render a label for every drawn line, gently nudging colliding labels apart
  const rightGutterLabels = useMemo(() => {
    const items: Array<{
      key: 'avg' | 'med' | 'max';
      prefix: string;
      value: string;
      linePct: number;
      labelPct: number;
      valueClass: string;
      prefixClass: string;
    }> = [];

    if (avgPctFromBottom !== null) {
      items.push({
        key: 'avg',
        prefix: 'avg',
        value: formatDuration(avgSeconds),
        linePct: avgPctFromBottom,
        labelPct: avgPctFromBottom,
        valueClass: 'text-green-400/90',
        prefixClass: 'text-green-400/55',
      });
    }
    if (medianPctFromBottom !== null) {
      items.push({
        key: 'med',
        prefix: 'med',
        value: formatDuration(medianSeconds),
        linePct: medianPctFromBottom,
        labelPct: medianPctFromBottom,
        valueClass: 'text-white/60',
        prefixClass: 'text-white/35',
      });
    }
    if (peakPctFromBottom !== null) {
      items.push({
        key: 'max',
        prefix: 'max',
        value: formatDuration(peakSeconds),
        linePct: peakPctFromBottom,
        labelPct: peakPctFromBottom,
        valueClass: 'text-white/45',
        prefixClass: 'text-white/30',
      });
    }

    items.sort((a, b) => a.linePct - b.linePct);
    const MIN_GAP = 9.5;
    const MIN_PCT = 3;
    const MAX_PCT = 97;

    for (let iter = 0; iter < 6; iter++) {
      for (let i = 0; i < items.length - 1; i++) {
        const gap = items[i + 1].labelPct - items[i].labelPct;
        if (gap < MIN_GAP) {
          const shift = (MIN_GAP - gap) / 2;
          items[i].labelPct -= shift;
          items[i + 1].labelPct += shift;
        }
      }
      for (const item of items) {
        item.labelPct = Math.max(MIN_PCT, Math.min(MAX_PCT, item.labelPct));
      }
    }

    // Final safety pass in case clamping squeezed neighbors near an edge
    for (let i = 1; i < items.length; i++) {
      if (items[i].labelPct - items[i - 1].labelPct < MIN_GAP) {
        items[i].labelPct = Math.min(MAX_PCT, items[i - 1].labelPct + MIN_GAP);
      }
    }
    for (let i = items.length - 2; i >= 0; i--) {
      if (items[i + 1].labelPct - items[i].labelPct < MIN_GAP) {
        items[i].labelPct = Math.max(MIN_PCT, items[i + 1].labelPct - MIN_GAP);
      }
    }

    return items;
  }, [avgPctFromBottom, avgSeconds, medianPctFromBottom, medianSeconds, peakPctFromBottom, peakSeconds]);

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
      <div className="w-full px-[44px] sm:px-[72px]">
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

      {/* Main centered visualization area with balanced symmetric gutters */}
      <div className="relative flex items-stretch w-full">
        {/* Left Y-axis ruler gutter (hidden until hover) */}
        <div
          className={`relative w-[44px] sm:w-[72px] shrink-0 h-[clamp(224px,36vh,304px)] pr-2.5 sm:pr-3 select-none ${revealClass}`}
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
              <span className="absolute right-2.5 sm:right-3 top-1/2 -translate-y-1/2 text-[11px] font-mono tabular-nums text-white/25">
                {maxHoursCeiling / 2}h
              </span>
              <span className="absolute right-2.5 sm:right-3 bottom-0 translate-y-1/2 text-[11px] font-mono tabular-nums text-white/40">
                0
              </span>
            </>
          )}
        </div>

        {/* Centered bar stage */}
        <div ref={stageRef} className="relative flex-1 min-w-0 h-[clamp(224px,36vh,304px)]">
          {/* Reference hairlines (revealed gently on hover) */}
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
              <div className="absolute inset-x-0 top-1/2 border-t border-white/[0.06]" />
              {peakPctFromBottom !== null && (
                <div
                  className="absolute inset-x-0 z-10 border-t border-white/25"
                  style={{ bottom: `${peakPctFromBottom}%` }}
                />
              )}
              {medianPctFromBottom !== null && (
                <div
                  className="absolute inset-x-0 z-10 border-t border-white/40 border-dotted"
                  style={{ bottom: `${medianPctFromBottom}%` }}
                />
              )}
              {avgPctFromBottom !== null && (
                <div
                  className="absolute inset-x-0 z-10 border-t border-green-400/50 border-dashed"
                  style={{ bottom: `${avgPctFromBottom}%` }}
                />
              )}
              <div className="absolute inset-x-0 bottom-0 border-b border-white/15" />
            </div>
          )}

          {/* Scrollable month strip */}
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
                  {/* Visual month divider */}
                  {!isFirstMonth && (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute left-0 top-0 bottom-0 w-[1px] transition-opacity duration-300 ${
                        isHoveredStage ? 'bg-white/30' : 'bg-white/15'
                      }`}
                    />
                  )}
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
                    const isDimmedInGraph =
                      showGraph && hoveredDayKey !== null && !isHovered;

                    const awakeColor = isHovered
                      ? 'rgba(255,255,255,0.34)'
                      : col.isToday
                        ? 'rgba(255,255,255,0.30)'
                        : col.isFuture
                          ? 'rgba(255,255,255,0.09)'
                          : 'rgba(255,255,255,0.18)';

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
                    const highlightBar = isHovered || col.isToday || hasLive;

                    // Only TODAY is clickable to open the editor
                    const canEdit = col.isToday;

                    return (
                      <div
                        key={col.dateKey}
                        role={canEdit ? 'button' : undefined}
                        tabIndex={canEdit ? 0 : undefined}
                        aria-label={canEdit ? 'Edit today timeline' : undefined}
                        onClick={canEdit ? () => onSelectToday(col.dateKey) : undefined}
                        onKeyDown={
                          canEdit
                            ? (e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  onSelectToday(col.dateKey);
                                }
                              }
                            : undefined
                        }
                        onMouseEnter={(e) =>
                          handleHoverDay(e.currentTarget, col, monthBlock.monthKey)
                        }
                        className={`relative flex-1 min-w-0 h-full flex ${
                          showGraph ? 'items-end justify-center' : 'justify-center'
                        } ${canEdit ? 'cursor-pointer' : 'cursor-default'} transition-colors duration-150 ${
                          !showGraph && isHovered ? 'bg-white/[0.04]' : ''
                        }`}
                      >
                        {!showGraph ? (
                          <>
                            {nowPct !== null && (
                              <span
                                aria-hidden="true"
                                className={`pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-[9px] h-[1px] bg-white/85 z-30 ${revealClass}`}
                                style={{ top: `${nowPct}%` }}
                              />
                            )}

                            <div className="relative h-full w-[2.5px] sm:w-[4px]">
                              <span
                                aria-hidden="true"
                                className="absolute inset-x-0 top-0 rounded-t-[1px] transition-opacity duration-300"
                                style={{
                                  height: `${Math.max(0, wakePct)}%`,
                                  backgroundColor: sleepColor,
                                }}
                              />
                              <span
                                aria-hidden="true"
                                className="absolute inset-x-0 rounded-[1px] transition-colors duration-200"
                                style={{
                                  top: `${wakePct}%`,
                                  height: `${Math.max(0, sleepPct - wakePct)}%`,
                                  backgroundColor: awakeColor,
                                }}
                              />
                              <span
                                aria-hidden="true"
                                className="absolute inset-x-0 bottom-0 rounded-b-[1px] transition-opacity duration-300"
                                style={{
                                  height: `${Math.max(0, 100 - sleepPct)}%`,
                                  backgroundColor: sleepColor,
                                }}
                              />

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
                        ) : col.totalSeconds > 0 ? (
                          <div
                            className={`relative w-[6px] sm:w-[11px] rounded-t-[1px] transition-opacity duration-200 ${
                              isDimmedInGraph ? 'opacity-40' : 'opacity-100'
                            }`}
                            style={{
                              height: `${barHeightPct}%`,
                              minHeight: '3px',
                              backgroundColor: highlightBar ? '#4ade80' : '#22c55e',
                            }}
                          />
                        ) : null}

                        {/* Today dot (always visible) + Day number (revealed on hover) */}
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

        {/* Symmetric right gutter: empty in timeline mode, reference line values in graph mode on hover */}
        <div
          className={`relative w-[44px] sm:w-[72px] shrink-0 h-[clamp(224px,36vh,304px)] pl-2.5 sm:pl-3 select-none ${revealClass}`}
          aria-hidden={!showGraph}
        >
          {showGraph &&
            rightGutterLabels.map((item) => (
              <span
                key={item.key}
                className={`absolute left-2.5 sm:left-3 translate-y-1/2 text-[10px] sm:text-[11px] font-mono tabular-nums whitespace-nowrap ${item.valueClass}`}
                style={{ bottom: `${item.labelPct}%` }}
              >
                <span className={`hidden sm:inline mr-1 ${item.prefixClass}`}>{item.prefix}</span>
                {item.value}
              </span>
            ))}
        </div>
      </div>

      <div className="h-8" aria-hidden="true" />
    </section>
  );
}
