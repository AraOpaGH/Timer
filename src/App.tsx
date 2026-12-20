/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { DayEditor } from './components/DayEditor';
import { TimerHero } from './components/TimerHero';
import { TimelineMonth, type MonthBlock } from './components/TimelineMonth';
import { useOnlineStatus } from './hooks/usePWAInstall';
import type { StudySession, TrackerState } from './types';
import { updateFavicon } from './utils/favicon';
import { loadTrackerState, saveTrackerState } from './utils/storage';
import {
  buildCalendarMonthColumns,
  calibrateSleepWakeBounds,
  createId,
  formatClock,
  formatDuration,
  getAvailableMonthKeys,
  getStudyDayKey,
  getStudyDayTotalSeconds,
} from './utils/time';

export default function App() {
  const [state, setState] = useState<TrackerState>(() => loadTrackerState());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showGraph, setShowGraph] = useState(false);
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const isOnline = useOnlineStatus();

  const isRunning = state.activeStartedAt !== null;
  const todayKey = getStudyDayKey(nowMs);

  const monthKeys = useMemo(
    () => getAvailableMonthKeys(state.sessions, todayKey),
    [state.sessions, todayKey]
  );

  // Close editor cleanly if the 1 AM study-day boundary rolls over
  useEffect(() => {
    if (editingDate && editingDate !== todayKey) {
      setEditingDate(null);
    }
  }, [editingDate, todayKey]);

  // Persist every state change to localStorage
  useEffect(() => {
    saveTrackerState(state);
  }, [state]);

  // Cross-tab sync
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'hours_study_tracker_v1') {
        setState(loadTrackerState());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Epoch-based tick immune to background tab throttling
  useEffect(() => {
    if (isRunning) {
      setNowMs(Date.now());
      const id = window.setInterval(() => setNowMs(Date.now()), 250);
      return () => window.clearInterval(id);
    }
    const idleId = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(idleId);
  }, [isRunning]);

  const activeSessionSeconds =
    state.activeStartedAt !== null
      ? Math.max(0, Math.floor((nowMs - state.activeStartedAt) / 1000))
      : 0;

  const todaySeconds = useMemo(
    () => getStudyDayTotalSeconds(todayKey, state.sessions, state.activeStartedAt, nowMs),
    [todayKey, state.sessions, state.activeStartedAt, nowMs]
  );

  // Live browser tab title and favicon
  useEffect(() => {
    updateFavicon(isRunning);
    if (isRunning) {
      document.title = formatClock(todaySeconds);
    } else if (todaySeconds > 0) {
      document.title = `${formatDuration(todaySeconds)} · Study`;
    } else {
      document.title = 'Study';
    }
  }, [isRunning, todaySeconds]);

  const handleToggleTimer = useCallback(() => {
    const now = Date.now();
    setNowMs(now);

    setState((prev) => {
      if (prev.activeStartedAt === null) {
        const nextAnchor =
          prev.sessions.length === 0 ? getStudyDayKey(now) : prev.anchorDate;
        return {
          ...prev,
          anchorDate: nextAnchor,
          activeStartedAt: now,
        };
      }

      const durationSeconds = Math.floor((now - prev.activeStartedAt) / 1000);
      if (durationSeconds < 1) {
        return {
          ...prev,
          activeStartedAt: null,
        };
      }

      const session: StudySession = {
        id: createId(),
        startedAt: prev.activeStartedAt,
        endedAt: now,
        durationSeconds,
      };

      return {
        ...prev,
        activeStartedAt: null,
        sessions: [...prev.sessions, session],
      };
    });
  }, []);

  // Spacebar shortcut to start / stop, Escape to close day editor
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && editingDate) {
        setEditingDate(null);
        return;
      }

      if (e.code === 'Space' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toUpperCase();
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          tag === 'BUTTON' ||
          tag === 'A' ||
          target?.isContentEditable
        ) {
          return;
        }
        e.preventDefault();
        handleToggleTimer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleToggleTimer, editingDate]);

  const handleUpdateSession = useCallback((id: string, startedAt: number, endedAt: number) => {
    const durationSeconds = Math.floor((endedAt - startedAt) / 1000);
    if (durationSeconds < 1) return;
    setState((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) =>
        s.id === id ? { ...s, startedAt, endedAt, durationSeconds } : s
      ),
    }));
  }, []);

  const handleDeleteSession = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      sessions: prev.sessions.filter((s) => s.id !== id),
    }));
  }, []);

  const handleCreateSession = useCallback((startedAt: number, endedAt: number) => {
    const durationSeconds = Math.floor((endedAt - startedAt) / 1000);
    if (durationSeconds < 1) return;
    const entry: StudySession = {
      id: createId(),
      startedAt,
      endedAt,
      durationSeconds,
    };
    setState((prev) => {
      const entryKey = getStudyDayKey(startedAt);
      const nextAnchor = entryKey < prev.anchorDate ? entryKey : prev.anchorDate;
      return {
        ...prev,
        anchorDate: nextAnchor,
        sessions: [...prev.sessions, entry],
      };
    });
  }, []);

  const handleAdjustActiveStart = useCallback((nextActiveStartedAt: number) => {
    setState((prev) => {
      if (prev.activeStartedAt === null) return prev;
      return {
        ...prev,
        activeStartedAt: nextActiveStartedAt,
      };
    });
  }, []);

  const months: MonthBlock[] = useMemo(
    () =>
      monthKeys.map((monthKey) => ({
        monthKey,
        columns: buildCalendarMonthColumns(
          monthKey,
          state.sessions,
          state.activeStartedAt,
          nowMs
        ),
      })),
    [monthKeys, state.sessions, state.activeStartedAt, nowMs]
  );

  const sleepWake = useMemo(
    () => calibrateSleepWakeBounds(state.sessions),
    [state.sessions]
  );

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-black text-white flex flex-col">
      {/* Dual-layer smooth full-viewport minimalist green gradient when timer is running */}
      <div
        aria-hidden="true"
        className={`running-ambient-base pointer-events-none fixed inset-0 z-0 ${
          isRunning ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div
        aria-hidden="true"
        className={`running-ambient-bloom pointer-events-none fixed inset-0 z-0 ${
          isRunning ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Corner-reveal graph toggle (invisible until hovering the top-right corner) */}
      <div className="fixed top-0 right-0 w-36 h-20 z-30 flex items-start justify-end p-5 group">
        <button
          type="button"
          onClick={() => setShowGraph((v) => !v)}
          aria-pressed={showGraph}
          className="text-[12px] font-mono tracking-[0.02em] px-2.5 py-1 rounded border border-white/15 bg-black/70 text-white/75 hover:text-white hover:border-white/35 transition-all duration-200 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 whitespace-nowrap"
        >
          {showGraph ? 'Timeline' : 'Graph'}
        </button>
      </div>

      {/* Subtle offline label (only shown when disconnected) */}
      {!isOnline && (
        <div
          aria-live="polite"
          className="fixed bottom-4 left-5 z-30 text-[11px] font-mono tracking-[0.02em] text-white/45 select-none"
        >
          Offline
        </div>
      )}

      {/* Balanced single non-scrolling viewport canvas (clock never shifts when editing) */}
      <main className="relative z-10 flex-1 min-h-0 w-full max-w-[1040px] mx-auto px-4 sm:px-8 py-10 flex flex-col items-center justify-center gap-[clamp(2.75rem,7.5vh,4.75rem)]">
        <TimerHero
          todaySeconds={todaySeconds}
          sessionSeconds={activeSessionSeconds}
          isRunning={isRunning}
          onToggleTimer={handleToggleTimer}
        />

        {editingDate ? (
          <DayEditor
            dateKey={editingDate}
            sessions={state.sessions}
            activeStartedAt={state.activeStartedAt}
            nowMs={nowMs}
            sleepWake={sleepWake}
            onClose={() => setEditingDate(null)}
            onUpdateSession={handleUpdateSession}
            onDeleteSession={handleDeleteSession}
            onCreateSession={handleCreateSession}
            onAdjustActiveStart={handleAdjustActiveStart}
          />
        ) : (
          <TimelineMonth
            months={months}
            sleepWake={sleepWake}
            nowMs={nowMs}
            showGraph={showGraph}
            onSelectToday={(dateKey) => {
              if (dateKey === todayKey) setEditingDate(todayKey);
            }}
          />
        )}
      </main>
    </div>
  );
}
