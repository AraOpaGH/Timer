import { X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SleepWakeBounds, StudySession } from '../types';
import {
  formatDuration,
  formatReadableDate,
  getStudyDayBounds,
  getStudyDayKey,
  pad2,
} from '../utils/time';

interface DayEditorProps {
  dateKey: string;
  sessions: StudySession[];
  activeStartedAt: number | null;
  nowMs: number;
  sleepWake: SleepWakeBounds;
  onClose: () => void;
  onUpdateSession: (id: string, startedAt: number, endedAt: number) => void;
  onDeleteSession: (id: string) => void;
  onCreateSession: (startedAt: number, endedAt: number) => void;
  onAdjustActiveStart: (nextActiveStartedAt: number) => void;
}

interface RawBlock {
  id: string;
  isLive: boolean;
  rawStartedAt: number;
  rawEndedAt: number;
  startedAt: number;
  endedAt: number;
}

interface DisplayRange {
  startedAt: number;
  endedAt: number;
}

type DragState =
  | {
      kind: 'start' | 'end' | 'move';
      blockId: string;
      isLive: boolean;
      rawStartedAt: number;
      rawEndedAt: number;
      origStart: number;
      origEnd: number;
      pointerStartMs: number;
      previewStart: number;
      previewEnd: number;
    }
  | {
      kind: 'create';
      anchorMs: number;
      previewStart: number;
      previewEnd: number;
    };

const HALF_HOUR_MS = 30 * 60_000;
const HOUR_MS = 60 * 60_000;
const MIN_ZOOM_SPAN_MS = 2 * HOUR_MS;

function formatExactClock12(ms: number): string {
  const d = new Date(ms);
  const h24 = d.getHours();
  const m = d.getMinutes();
  const suffix = h24 >= 12 ? 'p' : 'a';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${pad2(m)}${suffix}`;
}

function formatHourShort(ms: number): string {
  const d = new Date(ms);
  const h24 = d.getHours();
  const m = d.getMinutes();
  const suffix = h24 >= 12 ? 'p' : 'a';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return m === 0 ? `${h12}${suffix}` : `${h12}:${pad2(m)}${suffix}`;
}

function floorToHalfHour(ms: number): number {
  return Math.floor(ms / HALF_HOUR_MS) * HALF_HOUR_MS;
}

function ceilToHalfHour(ms: number): number {
  return Math.ceil(ms / HALF_HOUR_MS) * HALF_HOUR_MS;
}

/** Merges overlapping or adjacent locked sessions so translucent green bars never stack. */
function mergeRanges(ranges: DisplayRange[]): DisplayRange[] {
  if (ranges.length <= 1) return ranges;
  const sorted = [...ranges].sort((a, b) => a.startedAt - b.startedAt);
  const merged: DisplayRange[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const prev = merged[merged.length - 1];
    if (cur.startedAt <= prev.endedAt + 15_000) {
      prev.endedAt = Math.max(prev.endedAt, cur.endedAt);
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

export function DayEditor({
  dateKey,
  sessions,
  activeStartedAt,
  nowMs,
  sleepWake,
  onClose,
  onUpdateSession,
  onDeleteSession,
  onCreateSession,
  onAdjustActiveStart,
}: DayEditorProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [hoveredLast, setHoveredLast] = useState(false);
  const [hoverTrackMs, setHoverTrackMs] = useState<number | null>(null);

  // Keep latest callbacks in refs so pointerup listeners never run stale closures
  const callbacksRef = useRef({
    onUpdateSession,
    onDeleteSession,
    onCreateSession,
    onAdjustActiveStart,
  });
  callbacksRef.current = {
    onUpdateSession,
    onDeleteSession,
    onCreateSession,
    onAdjustActiveStart,
  };

  const { windowStart, windowEnd } = useMemo(() => getStudyDayBounds(dateKey), [dateKey]);
  const isToday = dateKey === getStudyDayKey(nowMs);
  const maxEditableEnd = isToday ? Math.min(windowEnd, Math.max(windowStart, nowMs)) : windowEnd;

  // Keep raw blocks sorted; ONLY the last block is editable.
  const { lockedRanges, lastBlock, editableFloor, allBlocksTotalMs } = useMemo(() => {
    const raw: RawBlock[] = [];

    for (const s of sessions) {
      if (s.endedAt <= windowStart || s.startedAt >= windowEnd) continue;
      const clippedStart = Math.max(s.startedAt, windowStart);
      const clippedEnd = Math.min(s.endedAt, windowEnd);
      if (clippedEnd <= clippedStart) continue;
      raw.push({
        id: s.id,
        isLive: false,
        rawStartedAt: s.startedAt,
        rawEndedAt: s.endedAt,
        startedAt: clippedStart,
        endedAt: clippedEnd,
      });
    }

    if (activeStartedAt !== null && nowMs > activeStartedAt) {
      if (nowMs > windowStart && activeStartedAt < windowEnd) {
        raw.push({
          id: '__live__',
          isLive: true,
          rawStartedAt: activeStartedAt,
          rawEndedAt: nowMs,
          startedAt: Math.max(activeStartedAt, windowStart),
          endedAt: Math.min(nowMs, windowEnd),
        });
      }
    }

    raw.sort((a, b) => a.startedAt - b.startedAt);

    const totalMs = raw.reduce((acc, b) => acc + Math.max(0, b.endedAt - b.startedAt), 0);
    const last = raw.length > 0 ? raw[raw.length - 1] : null;
    const lockedRaw = raw.length >= 2 ? raw.slice(0, -1) : [];
    const floor = lockedRaw.length > 0 ? lockedRaw[lockedRaw.length - 1].endedAt : windowStart;

    return {
      lockedRanges: mergeRanges(
        lockedRaw.map((b) => ({ startedAt: b.startedAt, endedAt: b.endedAt }))
      ),
      lastBlock: last,
      editableFloor: floor,
      allBlocksTotalMs: totalMs,
    };
  }, [sessions, activeStartedAt, nowMs, windowStart, windowEnd]);

  // Stabilize zoom window when opening a day so the scale never jumps mid-drag
  const [zoomBounds, setZoomBounds] = useState<{ start: number; end: number }>(() => {
    if (!lastBlock) {
      const wakeMs = windowStart + sleepWake.wakeOffsetHours * HOUR_MS;
      const sleepMs = windowStart + sleepWake.sleepOffsetHours * HOUR_MS;
      return {
        start: Math.max(windowStart, floorToHalfHour(wakeMs)),
        end: Math.min(windowEnd, ceilToHalfHour(sleepMs)),
      };
    }

    const rawStart = lastBlock.startedAt - HALF_HOUR_MS;
    const rawEnd = Math.max(lastBlock.endedAt, isToday ? nowMs : lastBlock.endedAt) + HALF_HOUR_MS;
    let start = Math.max(windowStart, floorToHalfHour(rawStart));
    let end = Math.min(windowEnd, ceilToHalfHour(rawEnd));

    if (end - start < MIN_ZOOM_SPAN_MS) {
      const deficit = MIN_ZOOM_SPAN_MS - (end - start);
      const addBefore = Math.floor(deficit / 2 / HALF_HOUR_MS) * HALF_HOUR_MS;
      const addAfter = deficit - addBefore;
      start = Math.max(windowStart, start - addBefore);
      end = Math.min(windowEnd, Math.max(start + MIN_ZOOM_SPAN_MS, end + addAfter));
      if (end - start < MIN_ZOOM_SPAN_MS) {
        start = Math.max(windowStart, end - MIN_ZOOM_SPAN_MS);
      }
    }

    return { start, end };
  });

  // Reset zoom cleanly only when switching to a different day
  const prevDateKeyRef = useRef(dateKey);
  useEffect(() => {
    if (prevDateKeyRef.current === dateKey) return;
    prevDateKeyRef.current = dateKey;
    if (!lastBlock) {
      const wakeMs = windowStart + sleepWake.wakeOffsetHours * HOUR_MS;
      const sleepMs = windowStart + sleepWake.sleepOffsetHours * HOUR_MS;
      setZoomBounds({
        start: Math.max(windowStart, floorToHalfHour(wakeMs)),
        end: Math.min(windowEnd, ceilToHalfHour(sleepMs)),
      });
      return;
    }
    const start = Math.max(windowStart, floorToHalfHour(lastBlock.startedAt - HALF_HOUR_MS));
    const end = Math.min(
      windowEnd,
      Math.max(start + MIN_ZOOM_SPAN_MS, ceilToHalfHour(lastBlock.endedAt + HALF_HOUR_MS))
    );
    setZoomBounds({ start, end });
  }, [dateKey, lastBlock, sleepWake.sleepOffsetHours, sleepWake.wakeOffsetHours, windowEnd, windowStart]);

  const zoomStart = zoomBounds.start;
  const zoomEnd = zoomBounds.end;
  const zoomSpan = Math.max(HALF_HOUR_MS, zoomEnd - zoomStart);

  // Subtle evenly spaced tick labels (3–5 crisp ticks inside the zoomed window)
  const ticks = useMemo(() => {
    const spanHours = zoomSpan / HOUR_MS;
    const stepMs =
      spanHours <= 3 ? HALF_HOUR_MS : spanHours <= 8 ? HOUR_MS : spanHours <= 14 ? 2 * HOUR_MS : 3 * HOUR_MS;
    const result: Array<{ ms: number; pct: number; label: string }> = [];
    const first = Math.ceil(zoomStart / stepMs) * stepMs;
    for (let ms = first; ms <= zoomEnd; ms += stepMs) {
      const pct = ((ms - zoomStart) / zoomSpan) * 100;
      if (pct < 2 || pct > 98) continue;
      result.push({ ms, pct, label: formatHourShort(ms) });
    }
    return result;
  }, [zoomStart, zoomEnd, zoomSpan]);

  // Day total including live drag preview
  const displayTotalSeconds = useMemo(() => {
    let delta = 0;
    if (drag) {
      if (drag.kind === 'create') {
        delta = Math.max(0, drag.previewEnd - drag.previewStart);
      } else {
        delta =
          Math.max(0, drag.previewEnd - drag.previewStart) -
          Math.max(0, drag.origEnd - drag.origStart);
      }
    }
    return Math.floor(Math.max(0, allBlocksTotalMs + delta) / 1000);
  }, [allBlocksTotalMs, drag]);

  const clientYToMs = (
    clientY: number,
    snapMinutes: number,
    minMs: number,
    maxMs: number
  ): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return minMs;
    const frac = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const raw = zoomStart + frac * zoomSpan;
    const stepMs = snapMinutes * 60_000;
    const snapped = Math.round(raw / stepMs) * stepMs;
    return Math.max(minMs, Math.min(maxMs, snapped));
  };

  // Update both ref and React state so pointerup commits safely OUTSIDE any state updater
  const setDragSynced = (next: DragState | null) => {
    dragRef.current = next;
    setDrag(next);
  };

  const isDragging = drag !== null;

  useEffect(() => {
    if (!isDragging) return;

    const handleMove = (e: PointerEvent) => {
      const prev = dragRef.current;
      if (!prev) return;
      const snapMins = e.shiftKey ? 1 : 5;

      if (prev.kind === 'create') {
        const minCreate = lastBlock && !lastBlock.isLive ? lastBlock.endedAt : editableFloor;
        if (maxEditableEnd <= minCreate) return;
        const cur = clientYToMs(e.clientY, snapMins, Math.max(zoomStart, minCreate), Math.min(zoomEnd, maxEditableEnd));
        setDragSynced({
          ...prev,
          previewStart: Math.min(prev.anchorMs, cur),
          previewEnd: Math.max(prev.anchorMs, cur),
        });
        return;
      }

      if (prev.kind === 'start') {
        const minAllowed = Math.max(windowStart, editableFloor);
        const maxStart = prev.isLive
          ? Math.min(nowMs - 1000, prev.origEnd - 1000)
          : prev.origEnd - 60_000;
        const cur = clientYToMs(e.clientY, snapMins, Math.max(zoomStart, minAllowed), Math.max(minAllowed, maxStart));
        setDragSynced({ ...prev, previewStart: cur });
        return;
      }

      if (prev.kind === 'end') {
        const minEnd = prev.origStart + 60_000;
        const cur = clientYToMs(
          e.clientY,
          snapMins,
          Math.min(minEnd, maxEditableEnd),
          Math.min(zoomEnd, maxEditableEnd)
        );
        setDragSynced({ ...prev, previewEnd: Math.max(minEnd, cur) });
        return;
      }

      // Move whole last block inside [editableFloor, maxEditableEnd]
      const curMs = clientYToMs(e.clientY, snapMins, zoomStart, zoomEnd);
      const delta = curMs - prev.pointerStartMs;
      const duration = prev.origEnd - prev.origStart;
      let nextStart = prev.origStart + delta;
      let nextEnd = nextStart + duration;
      if (nextStart < editableFloor) {
        nextStart = editableFloor;
        nextEnd = editableFloor + duration;
      }
      if (nextEnd > maxEditableEnd) {
        nextEnd = maxEditableEnd;
        nextStart = Math.max(editableFloor, maxEditableEnd - duration);
      }
      setDragSynced({ ...prev, previewStart: nextStart, previewEnd: nextEnd });
    };

    const handleUp = () => {
      const finished = dragRef.current;
      // Clear drag state FIRST, then commit parent state safely outside any updater callback
      setDragSynced(null);
      if (!finished) return;

      const cbs = callbacksRef.current;

      if (finished.kind === 'create') {
        if (finished.previewEnd - finished.previewStart >= 60_000) {
          cbs.onCreateSession(finished.previewStart, finished.previewEnd);
        }
        return;
      }

      if (finished.isLive && finished.kind === 'start') {
        const clamped = Math.max(editableFloor, Math.min(Date.now() - 1000, finished.previewStart));
        cbs.onAdjustActiveStart(clamped);
        return;
      }

      if (!finished.isLive) {
        const nextRawStart =
          finished.rawStartedAt < windowStart && finished.previewStart === windowStart
            ? finished.rawStartedAt
            : finished.previewStart;
        const nextRawEnd =
          finished.rawEndedAt > windowEnd && finished.previewEnd === windowEnd
            ? finished.rawEndedAt
            : finished.previewEnd;

        if (nextRawEnd - nextRawStart >= 60_000) {
          if (nextRawStart !== finished.rawStartedAt || nextRawEnd !== finished.rawEndedAt) {
            cbs.onUpdateSession(finished.blockId, nextRawStart, nextRawEnd);
          }
        } else {
          cbs.onDeleteSession(finished.blockId);
        }
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [isDragging, zoomStart, zoomEnd, zoomSpan, editableFloor, maxEditableEnd, lastBlock, nowMs, windowStart, windowEnd]);

  const startCreate = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    if (lastBlock?.isLive) return;
    const minCreate = Math.max(zoomStart, lastBlock ? lastBlock.endedAt : editableFloor);
    const maxCreate = Math.min(zoomEnd, maxEditableEnd);
    if (maxCreate <= minCreate) return;

    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return;
    const frac = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const clickedMs = zoomStart + frac * zoomSpan;
    if (clickedMs < minCreate || clickedMs > maxCreate) return;

    e.preventDefault();
    const snapMins = e.shiftKey ? 1 : 5;
    const anchor = clientYToMs(e.clientY, snapMins, minCreate, maxCreate);
    setDragSynced({
      kind: 'create',
      anchorMs: anchor,
      previewStart: anchor,
      previewEnd: anchor,
    });
  };

  const startBlockDrag = (
    e: React.PointerEvent,
    block: RawBlock,
    kind: 'start' | 'end' | 'move'
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const snapMins = e.shiftKey ? 1 : 5;
    const pointerStartMs = clientYToMs(e.clientY, snapMins, zoomStart, zoomEnd);
    setDragSynced({
      kind,
      blockId: block.id,
      isLive: block.isLive,
      rawStartedAt: block.rawStartedAt,
      rawEndedAt: block.rawEndedAt,
      origStart: block.startedAt,
      origEnd: block.endedAt,
      pointerStartMs,
      previewStart: block.startedAt,
      previewEnd: block.endedAt,
    });
  };

  const minCreateFloor = Math.max(zoomStart, lastBlock ? lastBlock.endedAt : editableFloor);
  const canShowHoverCrosshair =
    !drag &&
    hoverTrackMs !== null &&
    !hoveredLast &&
    !lastBlock?.isLive &&
    hoverTrackMs >= minCreateFloor &&
    hoverTrackMs <= Math.min(zoomEnd, maxEditableEnd);

  const editableFloorPct =
    editableFloor > zoomStart && editableFloor < zoomEnd
      ? ((editableFloor - zoomStart) / zoomSpan) * 100
      : null;

  const activeTimeHint = useMemo(() => {
    if (!drag) return null;
    if (drag.kind === 'create' && drag.previewEnd - drag.previewStart < 60_000) {
      return formatExactClock12(drag.anchorMs);
    }
    return `${formatExactClock12(drag.previewStart)} – ${formatExactClock12(drag.previewEnd)}`;
  }, [drag]);

  return (
    <section
      aria-label={`Edit timeline for ${formatReadableDate(dateKey)}`}
      className="w-full flex flex-col items-center select-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Top row matching TimelineMonth exact height (h-7 mb-2.5) so clock NEVER shifts */}
      <div className="w-full max-w-[420px] h-7 mb-2.5 flex items-center justify-between text-[12px] font-mono tabular-nums">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-white/75 whitespace-nowrap">{formatReadableDate(dateKey)}</span>
          <span aria-hidden="true" className="text-white/25">·</span>
          <span
            className={
              displayTotalSeconds > 0
                ? 'text-green-400 whitespace-nowrap'
                : 'text-white/40 whitespace-nowrap'
            }
          >
            {formatDuration(displayTotalSeconds)}
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="text-[12px] font-mono text-white/45 hover:text-white transition-colors whitespace-nowrap"
        >
          Done
        </button>
      </div>

      {/* Centered zoomed bar matching TimelineMonth exact height so clock NEVER moves */}
      <div
        className="relative flex items-center justify-center w-full max-w-[420px] h-[clamp(224px,36vh,304px)]"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {/* Subtle horizontal zoom ticks */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-[58px] right-[58px]"
        >
          <div className="absolute inset-x-0 top-0 border-t border-white/[0.14]" />
          <div className="absolute inset-x-0 bottom-0 border-b border-white/[0.14]" />
          {ticks.map((t) => (
            <div
              key={`tl-${t.ms}`}
              className="absolute inset-x-0 border-t border-white/[0.07]"
              style={{ top: `${t.pct}%` }}
            />
          ))}
        </div>

        {/* Left zoomed time labels */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-[52px] text-right">
          <span className="absolute right-2 top-0 -translate-y-1/2 text-[11px] font-mono tabular-nums text-white/45">
            {formatHourShort(zoomStart)}
          </span>
          {ticks.map((t) => (
            <span
              key={`tt-${t.ms}`}
              className="absolute right-2 -translate-y-1/2 text-[11px] font-mono tabular-nums text-white/30"
              style={{ top: `${t.pct}%` }}
            >
              {t.label}
            </span>
          ))}
          <span className="absolute right-2 bottom-0 translate-y-1/2 text-[11px] font-mono tabular-nums text-white/45">
            {formatHourShort(zoomEnd)}
          </span>
        </div>

        {/* Wide tactile zoomed bar */}
        <div
          ref={trackRef}
          onPointerDown={startCreate}
          onPointerMove={(e) => {
            if (!drag) {
              const rect = trackRef.current?.getBoundingClientRect();
              if (!rect || rect.height <= 0) return;
              const frac = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
              const raw = zoomStart + frac * zoomSpan;
              const snapped = Math.round(raw / 300_000) * 300_000;
              setHoverTrackMs(Math.max(zoomStart, Math.min(zoomEnd, snapped)));
            }
          }}
          onPointerLeave={() => setHoverTrackMs(null)}
          className="relative z-10 h-full w-[34px] sm:w-[40px] rounded-[2px] bg-white/[0.12] touch-none"
          role="region"
          aria-label="Zoomed editable timeline tail"
        >
          {/* Subtle locked floor divider */}
          {editableFloorPct !== null && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-x-2 border-t border-white/25 z-20"
              style={{ top: `${editableFloorPct}%` }}
            />
          )}

          {/* Earlier locked blocks (merged so translucent green never stacks into stripes) */}
          {lockedRanges.map((r) => {
            if (r.endedAt <= zoomStart || r.startedAt >= zoomEnd) return null;
            const cs = Math.max(r.startedAt, zoomStart);
            const ce = Math.min(r.endedAt, zoomEnd);
            const topPct = ((cs - zoomStart) / zoomSpan) * 100;
            const heightPct = ((ce - cs) / zoomSpan) * 100;
            if (heightPct <= 0) return null;

            return (
              <div
                key={`lk-${r.startedAt}-${r.endedAt}`}
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0"
                style={{
                  top: `${topPct}%`,
                  height: `${heightPct}%`,
                  backgroundColor: 'rgba(34, 197, 94, 0.34)',
                }}
              />
            );
          })}

          {/* Subtle cursor crosshair on editable open space */}
          {canShowHoverCrosshair && hoverTrackMs !== null && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-x-2 h-[1px] bg-white/35 z-20"
              style={{ top: `${((hoverTrackMs - zoomStart) / zoomSpan) * 100}%` }}
            />
          )}

          {/* Editable LAST block */}
          {lastBlock &&
            (() => {
              const isDraggingThis =
                drag !== null && drag.kind !== 'create' && drag.blockId === lastBlock.id;
              const start = isDraggingThis ? drag.previewStart : lastBlock.startedAt;
              const end = isDraggingThis ? drag.previewEnd : lastBlock.endedAt;
              const cs = Math.max(start, zoomStart);
              const ce = Math.min(end, zoomEnd);
              const topPct = Math.max(0, Math.min(100, ((cs - zoomStart) / zoomSpan) * 100));
              const heightPct = Math.max(
                0,
                Math.min(100 - topPct, ((ce - cs) / zoomSpan) * 100)
              );
              const active = hoveredLast || isDraggingThis;

              return (
                <div
                  key={lastBlock.id}
                  onMouseEnter={() => setHoveredLast(true)}
                  onMouseLeave={() => setHoveredLast(false)}
                  onPointerDown={(e) => {
                    if (!lastBlock.isLive) startBlockDrag(e, lastBlock, 'move');
                  }}
                  className={`absolute inset-x-0 rounded-[2px] z-20 transition-colors duration-100 ${
                    lastBlock.isLive ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
                  }`}
                  style={{
                    top: `${topPct}%`,
                    height: `${heightPct}%`,
                    minHeight: '5px',
                    backgroundColor: lastBlock.isLive || active ? '#4ade80' : '#22c55e',
                  }}
                >
                  {/* External top edge handle — strictly above block */}
                  <div
                    onPointerDown={(e) => startBlockDrag(e, lastBlock, 'start')}
                    className="absolute bottom-full inset-x-[-6px] h-[14px] cursor-ns-resize flex items-end justify-center pb-[3px]"
                  >
                    <span
                      className={`block w-6 h-[1.5px] rounded-full bg-white transition-opacity duration-150 ${
                        active ? 'opacity-95' : 'opacity-45'
                      }`}
                    />
                  </div>

                  {/* External bottom edge handle — strictly below block (completed only) */}
                  {!lastBlock.isLive && (
                    <div
                      onPointerDown={(e) => startBlockDrag(e, lastBlock, 'end')}
                      className="absolute top-full inset-x-[-6px] h-[14px] cursor-ns-resize flex items-start justify-center pt-[3px]"
                    >
                      <span
                        className={`block w-6 h-[1.5px] rounded-full bg-white transition-opacity duration-150 ${
                          active ? 'opacity-95' : 'opacity-45'
                        }`}
                      />
                    </div>
                  )}

                  {/* Clean right-side time readout + delete trigger */}
                  {!drag && (
                    <div
                      onPointerDown={(e) => e.stopPropagation()}
                      className="absolute left-full top-1/2 -translate-y-1/2 ml-4 flex items-center gap-2 whitespace-nowrap z-30"
                    >
                      <span className="text-[11px] font-mono tabular-nums text-white/75">
                        {formatExactClock12(start)} –{' '}
                        {lastBlock.isLive ? 'now' : formatExactClock12(end)}
                      </span>
                      {!lastBlock.isLive && (
                        <button
                          type="button"
                          onClick={() => onDeleteSession(lastBlock.id)}
                          aria-label="Delete last session"
                          className={`w-5 h-5 flex items-center justify-center rounded-full text-white/45 hover:text-white hover:bg-white/15 transition-all duration-150 ${
                            active ? 'opacity-100' : 'opacity-0 focus-visible:opacity-100'
                          }`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

          {/* Drag-to-create preview block */}
          {drag?.kind === 'create' && drag.previewEnd > drag.previewStart && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 rounded-[2px] bg-green-400/80 z-20"
              style={{
                top: `${((drag.previewStart - zoomStart) / zoomSpan) * 100}%`,
                height: `${((drag.previewEnd - drag.previewStart) / zoomSpan) * 100}%`,
                minHeight: '3px',
              }}
            />
          )}
        </div>

        {/* Right-edge cursor time cue while hovering editable blank tail or actively dragging */}
        <div className="pointer-events-none absolute inset-y-0 right-0 w-[140px] flex items-center justify-start pl-4">
          {canShowHoverCrosshair && hoverTrackMs !== null && (
            <span
              className="absolute left-4 -translate-y-1/2 text-[11px] font-mono tabular-nums text-white/35"
              style={{ top: `${((hoverTrackMs - zoomStart) / zoomSpan) * 100}%` }}
            >
              {formatExactClock12(hoverTrackMs)}
            </span>
          )}
          {activeTimeHint && (
            <span className="text-[11px] font-mono tabular-nums text-green-400 whitespace-nowrap">
              {activeTimeHint}
            </span>
          )}
        </div>
      </div>

      {/* Bottom spacer matching TimelineMonth (h-8) so clock position is 100% locked */}
      <div className="h-8 flex items-center justify-center text-[11px] font-mono text-white/30 whitespace-nowrap">
        {drag ? 'Release to save' : 'Last session & open tail editable'}
      </div>
    </section>
  );
}
