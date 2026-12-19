import type {
  DayColumn,
  HourDensityBin,
  SleepWakeBounds,
  StudySession,
  TimelineSegment,
} from '../types';

export const DAY_START_HOUR = 1; // 1:00 AM at top edge, next 1:00 AM at bottom edge

export function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

export function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function toMonthKey(year: number, monthIndex: number): string {
  return `${year}-${pad2(monthIndex + 1)}`;
}

export function parseMonthKey(monthKey: string): { year: number; monthIndex: number } {
  const [y, m] = monthKey.split('-').map(Number);
  return { year: y, monthIndex: (m || 1) - 1 };
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

/**
 * Returns the study-day key for a given epoch timestamp using the 1 AM -> 1 AM boundary.
 * e.g., 12:30 AM on Dec 19 belongs to Dec 18's study-day window.
 */
export function getStudyDayKey(ms: number): string {
  const d = new Date(ms);
  if (d.getHours() < DAY_START_HOUR) {
    d.setDate(d.getDate() - 1);
  }
  return toDateKey(d);
}

/** Exact local epoch bounds [01:00, next 01:00) for a study-day key. */
export function getStudyDayBounds(dateKey: string): { windowStart: number; windowEnd: number } {
  const [y, m, d] = dateKey.split('-').map(Number);
  const windowStart = new Date(y, (m || 1) - 1, d || 1, DAY_START_HOUR, 0, 0, 0).getTime();
  const windowEnd = new Date(y, (m || 1) - 1, (d || 1) + 1, DAY_START_HOUR, 0, 0, 0).getTime();
  return { windowStart, windowEnd };
}

export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe === 0) return '0m';
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

export function formatMonthLabel(monthKey: string): string {
  const { year, monthIndex } = parseMonthKey(monthKey);
  return new Date(year, monthIndex, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
}

export function formatReadableDate(dateKey: string): string {
  const d = parseDateKey(dateKey);
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function formatClock12Short(ms: number): string {
  const d = new Date(ms);
  const h24 = d.getHours();
  const m = d.getMinutes();
  const suffix = h24 >= 12 ? 'p' : 'a';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${pad2(m)}${suffix}`;
}

/**
 * Formats an hour offset measured from DAY_START_HOUR (1 AM) into a short clock string.
 * e.g., 6.0 -> "7a", 21.5 -> "10:30p"
 */
export function formatOffsetHourLabel(offsetHours: number): string {
  const totalMinutes = Math.round(((DAY_START_HOUR + offsetHours) % 24) * 60);
  const h24 = Math.floor(totalMinutes / 60) % 24;
  const m = totalMinutes % 60;
  const suffix = h24 >= 12 ? 'p' : 'a';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return m === 0 ? `${h12}${suffix}` : `${h12}:${pad2(m)}${suffix}`;
}

export function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Builds every day column of the specified calendar month (1st -> 28/29/30/31st).
 * Every completed session and any live timer is mapped accurately onto each day's
 * 01:00 AM -> next 01:00 AM vertical timeline.
 */
export function buildCalendarMonthColumns(
  monthKey: string,
  sessions: StudySession[],
  activeStartedAt: number | null,
  nowMs: number
): DayColumn[] {
  const { year, monthIndex } = parseMonthKey(monthKey);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const todayKey = getStudyDayKey(nowMs);
  const columns: DayColumn[] = [];

  for (let day = 1; day <= daysInMonth; day++) {
    const dateKey = `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
    const { windowStart, windowEnd } = getStudyDayBounds(dateKey);
    const windowSpan = windowEnd - windowStart;
    const segments: TimelineSegment[] = [];
    let totalMs = 0;

    for (const s of sessions) {
      if (s.endedAt <= windowStart || s.startedAt >= windowEnd) continue;
      const clippedStart = Math.max(s.startedAt, windowStart);
      const clippedEnd = Math.min(s.endedAt, windowEnd);
      if (clippedEnd <= clippedStart) continue;

      totalMs += clippedEnd - clippedStart;
      segments.push({
        startFrac: (clippedStart - windowStart) / windowSpan,
        endFrac: (clippedEnd - windowStart) / windowSpan,
        startedAt: clippedStart,
        endedAt: clippedEnd,
        isLive: false,
      });
    }

    if (activeStartedAt !== null && nowMs > activeStartedAt) {
      if (nowMs > windowStart && activeStartedAt < windowEnd) {
        const clippedStart = Math.max(activeStartedAt, windowStart);
        const clippedEnd = Math.min(nowMs, windowEnd);
        if (clippedEnd > clippedStart) {
          totalMs += clippedEnd - clippedStart;
          segments.push({
            startFrac: (clippedStart - windowStart) / windowSpan,
            endFrac: (clippedEnd - windowStart) / windowSpan,
            startedAt: clippedStart,
            endedAt: clippedEnd,
            isLive: true,
          });
        }
      }
    }

    segments.sort((a, b) => a.startedAt - b.startedAt);

    columns.push({
      dateKey,
      dayOfMonth: day,
      windowStart,
      windowEnd,
      segments,
      totalSeconds: Math.floor(totalMs / 1000),
      isToday: dateKey === todayKey,
      isFuture: dateKey > todayKey,
    });
  }

  return columns;
}

/**
 * Computes exact total seconds studied inside the given 24h study day (01:00 -> next 01:00).
 */
export function getStudyDayTotalSeconds(
  dateKey: string,
  sessions: StudySession[],
  activeStartedAt: number | null,
  nowMs: number
): number {
  const { windowStart, windowEnd } = getStudyDayBounds(dateKey);
  let totalMs = 0;

  for (const s of sessions) {
    if (s.endedAt <= windowStart || s.startedAt >= windowEnd) continue;
    const clippedStart = Math.max(s.startedAt, windowStart);
    const clippedEnd = Math.min(s.endedAt, windowEnd);
    if (clippedEnd > clippedStart) totalMs += clippedEnd - clippedStart;
  }

  if (activeStartedAt !== null && nowMs > activeStartedAt) {
    const clippedStart = Math.max(activeStartedAt, windowStart);
    const clippedEnd = Math.min(nowMs, windowEnd);
    if (clippedEnd > clippedStart) totalMs += clippedEnd - clippedStart;
  }

  return Math.floor(totalMs / 1000);
}

/**
 * Aggregates study duration into 24 one-hour buckets across the displayed month
 * so subtle horizontal cues reveal which hours of the day you focus most.
 */
export function buildHourlyDensity(columns: DayColumn[]): {
  bins: HourDensityBin[];
  peakBin: HourDensityBin | null;
} {
  const totals = new Array<number>(24).fill(0);

  for (const col of columns) {
    for (const seg of col.segments) {
      const startH = seg.startFrac * 24;
      const endH = seg.endFrac * 24;
      const firstBucket = Math.max(0, Math.floor(startH));
      const lastBucket = Math.min(23, Math.floor(Math.max(startH, endH - 1e-6)));

      for (let h = firstBucket; h <= lastBucket; h++) {
        const overlap = Math.min(endH, h + 1) - Math.max(startH, h);
        if (overlap > 0) {
          totals[h] += overlap * 3600;
        }
      }
    }
  }

  let peakSeconds = 0;
  let peakIndex = -1;
  for (let h = 0; h < 24; h++) {
    if (totals[h] > peakSeconds) {
      peakSeconds = totals[h];
      peakIndex = h;
    }
  }

  const bins: HourDensityBin[] = totals.map((sec, offsetHour) => {
    const label = formatOffsetHourLabel(offsetHour);
    const nextLabel = formatOffsetHourLabel(offsetHour + 1);
    return {
      offsetHour,
      label,
      rangeLabel: `${label}–${nextLabel}`,
      totalSeconds: Math.round(sec),
      ratio: peakSeconds > 0 ? sec / peakSeconds : 0,
    };
  });

  return {
    bins,
    peakBin: peakIndex >= 0 && peakSeconds >= 1 ? bins[peakIndex] : null,
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, p * (sorted.length - 1)));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/**
 * Calibrates approximate wake (~7:00 am) and sleep (~10:30 pm) divider lines
 * from real historical study intervals using smooth shrinkage toward the defaults.
 */
export function calibrateSleepWakeBounds(sessions: StudySession[]): SleepWakeBounds {
  const defaultWakeOffset = 6.0; // 7:00 AM (6h after 1:00 AM)
  const defaultSleepOffset = 21.5; // 10:30 PM (21.5h after 1:00 AM)

  const wakeCandidates: number[] = [];
  const sleepCandidates: number[] = [];

  for (const s of sessions) {
    if (s.durationSeconds < 60) continue;
    const startKey = getStudyDayKey(s.startedAt);
    const { windowStart, windowEnd } = getStudyDayBounds(startKey);
    const spanHours = (windowEnd - windowStart) / 3_600_000;
    const startOffset = ((s.startedAt - windowStart) / (windowEnd - windowStart)) * spanHours;
    const endOffset =
      ((Math.min(s.endedAt, windowEnd) - windowStart) / (windowEnd - windowStart)) * spanHours;

    if (startOffset >= 2 && startOffset <= 11) {
      wakeCandidates.push(startOffset);
    }
    if (endOffset >= 18 && endOffset <= 24) {
      sleepCandidates.push(endOffset);
    }
  }

  wakeCandidates.sort((a, b) => a - b);
  sleepCandidates.sort((a, b) => a - b);

  let wakeOffset = defaultWakeOffset;
  if (wakeCandidates.length > 0) {
    const empiricalWake = percentile(wakeCandidates, 0.1);
    const weight = wakeCandidates.length / (wakeCandidates.length + 6);
    wakeOffset = defaultWakeOffset * (1 - weight) + empiricalWake * weight;
    wakeOffset = Math.min(10, Math.max(3, wakeOffset));
  }

  let sleepOffset = defaultSleepOffset;
  if (sleepCandidates.length > 0) {
    const empiricalSleep = percentile(sleepCandidates, 0.9);
    const weight = sleepCandidates.length / (sleepCandidates.length + 6);
    sleepOffset = defaultSleepOffset * (1 - weight) + empiricalSleep * weight;
    sleepOffset = Math.min(23.5, Math.max(19, sleepOffset));
  }

  wakeOffset = Math.round(wakeOffset * 4) / 4;
  sleepOffset = Math.round(sleepOffset * 4) / 4;

  return {
    wakeOffsetHours: wakeOffset,
    sleepOffsetHours: sleepOffset,
    wakeLabel: formatOffsetHourLabel(wakeOffset),
    sleepLabel: formatOffsetHourLabel(sleepOffset),
  };
}

/**
 * Returns sorted calendar month keys ("YYYY-MM") spanning from the earliest session
 * month through today's month.
 */
export function getAvailableMonthKeys(sessions: StudySession[], todayKey: string): string[] {
  const currentMonthKey = todayKey.slice(0, 7);
  let earliestMonthKey = currentMonthKey;

  for (const s of sessions) {
    const k = getStudyDayKey(s.startedAt).slice(0, 7);
    if (k < earliestMonthKey) earliestMonthKey = k;
  }

  const keys: string[] = [];
  const start = parseMonthKey(earliestMonthKey);
  const end = parseMonthKey(currentMonthKey);

  let y = start.year;
  let m = start.monthIndex;
  while (y < end.year || (y === end.year && m <= end.monthIndex)) {
    keys.push(toMonthKey(y, m));
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
  }

  return keys.length > 0 ? keys : [currentMonthKey];
}
