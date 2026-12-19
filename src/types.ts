export interface StudySession {
  id: string;
  /** Epoch ms when the session started */
  startedAt: number;
  /** Epoch ms when the session ended */
  endedAt: number;
  /** Duration in whole seconds */
  durationSeconds: number;
}

export interface TrackerState {
  version: 2;
  /** Local YYYY-MM-DD key representing earliest tracked day */
  anchorDate: string;
  /** Epoch ms of currently running session, or null when stopped */
  activeStartedAt: number | null;
  /** Completed sessions */
  sessions: StudySession[];
}

export interface TimelineSegment {
  /** Fraction [0, 1] from top of the 24h vertical line (0 = 1:00 AM, 1 = next 1:00 AM) */
  startFrac: number;
  /** Fraction [0, 1] from top of the 24h vertical line */
  endFrac: number;
  /** Actual epoch timestamps clipped to this day window */
  startedAt: number;
  endedAt: number;
  /** Whether this segment is part of the live currently running session */
  isLive: boolean;
}

export interface DayColumn {
  /** Study-day key YYYY-MM-DD (window is date 01:00 -> next date 01:00 local time) */
  dateKey: string;
  /** Day of month number (1..31) */
  dayOfMonth: number;
  /** Exact epoch bounds of this 24-hour study day */
  windowStart: number;
  windowEnd: number;
  /** Clipped study intervals mapped onto [0, 1] vertically */
  segments: TimelineSegment[];
  /** Total studied seconds inside this 24-hour window */
  totalSeconds: number;
  isToday: boolean;
  isFuture: boolean;
}

export interface SleepWakeBounds {
  /** Hours offset from 1:00 AM top edge (e.g., 7:00 AM => 6.0) */
  wakeOffsetHours: number;
  /** Hours offset from 1:00 AM top edge (e.g., 10:30 PM => 21.5) */
  sleepOffsetHours: number;
  /** Formatted clock strings for the subtle horizontal axis labels */
  wakeLabel: string;
  sleepLabel: string;
}

export interface HourDensityBin {
  /** Hour offset from 1:00 AM top edge (0..23) */
  offsetHour: number;
  /** Label like "9a–10a" or "9p" */
  label: string;
  rangeLabel: string;
  /** Total seconds focused in this hour across the displayed month */
  totalSeconds: number;
  /** Normalized intensity [0, 1] relative to the peak hour of this month */
  ratio: number;
}
