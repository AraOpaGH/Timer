/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { TimerHero } from './components/TimerHero';
import { TimelineMonth } from './components/TimelineMonth';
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

  const isRunning = state.activeStartedAt !== null;
  const todayKey = getStudyDayKey(nowMs);

  const monthKeys = useMemo(
    () => getAvailableMonthKeys(state.sessions, todayKey),
    [state.sessions, todayKey]
  );

  const [monthIndex, setMonthIndex] = useState<number>(() => Math.max(0, monthKeys.length - 1));

  // Keep monthIndex within bounds if history changes
  useEffect(() => {
    setMonthIndex((prev) => Math.min(Math.max(0, prev), monthKeys.length - 1));
  }, [monthKeys.length]);

  const activeMonthKey = monthKeys[monthIndex] ?? todayKey.slice(0, 7);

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

  // Spacebar shortcut to start / stop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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
  }, [handleToggleTimer]);

  const columns = useMemo(
    () => buildCalendarMonthColumns(activeMonthKey, state.sessions, state.activeStartedAt, nowMs),
    [activeMonthKey, state.sessions, state.activeStartedAt, nowMs]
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
          className={`text-[12px] font-mono tracking-[0.02em] px-2.5 py-1 rounded border border-white/15 bg-black/70 text-white/75 hover:text-white hover:border-white/35 transition-all duration-200 focus-visible:opacity-100 whitespace-nowrap ${
            showGraph
              ? 'opacity-55 group-hover:opacity-100'
              : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {showGraph ? 'Timeline' : 'Graph'}
        </button>
      </div>

      {/* Single non-scrolling centered viewport canvas */}
      <main className="relative z-10 flex-1 min-h-0 w-full max-w-[1060px] mx-auto px-4 sm:px-10 py-6 sm:py-10 flex flex-col items-center justify-center gap-[clamp(1.75rem,6vh,4.25rem)]">
        <TimerHero
          todaySeconds={todaySeconds}
          sessionSeconds={activeSessionSeconds}
          isRunning={isRunning}
          onToggleTimer={handleToggleTimer}
        />

        <TimelineMonth
          monthKey={activeMonthKey}
          columns={columns}
          sleepWake={sleepWake}
          nowMs={nowMs}
          showGraph={showGraph}
          canPrev={monthIndex > 0}
          canNext={monthIndex < monthKeys.length - 1}
          onPrevMonth={() => setMonthIndex((i) => Math.max(0, i - 1))}
          onNextMonth={() => setMonthIndex((i) => Math.min(monthKeys.length - 1, i + 1))}
        />
      </main>
    </div>
  );
}
