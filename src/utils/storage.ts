import type { StudySession, TrackerState } from '../types';
import { getStudyDayKey } from './time';

const STORAGE_KEY = 'hours_study_tracker_v1';

function isValidSession(raw: unknown): raw is StudySession {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Record<string, unknown>;
  return (
    typeof s.id === 'string' &&
    s.id.length > 0 &&
    typeof s.startedAt === 'number' &&
    Number.isFinite(s.startedAt) &&
    typeof s.endedAt === 'number' &&
    Number.isFinite(s.endedAt) &&
    s.endedAt > s.startedAt &&
    typeof s.durationSeconds === 'number' &&
    Number.isFinite(s.durationSeconds) &&
    s.durationSeconds > 0
  );
}

export function createInitialState(): TrackerState {
  return {
    version: 2,
    anchorDate: getStudyDayKey(Date.now()),
    activeStartedAt: null,
    sessions: [],
  };
}

export function loadTrackerState(): TrackerState {
  const fallback = createInitialState();
  if (typeof window === 'undefined') return fallback;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    const activeStartedAt =
      typeof parsed.activeStartedAt === 'number' &&
      Number.isFinite(parsed.activeStartedAt) &&
      parsed.activeStartedAt > 0 &&
      parsed.activeStartedAt <= Date.now() + 60_000
        ? parsed.activeStartedAt
        : null;

    const sessions = Array.isArray(parsed.sessions)
      ? parsed.sessions
          .filter(isValidSession)
          .map((s) => ({
            id: s.id,
            startedAt: s.startedAt,
            endedAt: s.endedAt,
            durationSeconds: s.durationSeconds,
          }))
      : [];

    let anchorDate =
      typeof parsed.anchorDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.anchorDate)
        ? parsed.anchorDate
        : getStudyDayKey(Date.now());

    // Keep anchorDate synced to earliest session if upgrading from v1
    for (const s of sessions) {
      const k = getStudyDayKey(s.startedAt);
      if (k < anchorDate) anchorDate = k;
    }

    return {
      version: 2,
      anchorDate,
      activeStartedAt,
      sessions,
    };
  } catch {
    return fallback;
  }
}

export function saveTrackerState(state: TrackerState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}
