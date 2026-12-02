import { useSyncExternalStore } from 'react';
import type { LivePlaybackSpeed } from '../engine/liveStats';

export interface LivePlaybackState {
  fixtureId: string | null;
  index: number;
  progress: number;
  speed: LivePlaybackSpeed;
  halftimeSecondsLeft: number | null;
  halftimeTriggered: boolean;
  lastHandledEventId: string | null;
  localRevealResult?: boolean;
}

const DEFAULT_PLAYBACK_STATE: LivePlaybackState = {
  fixtureId: null,
  index: 0,
  progress: 0,
  speed: 1,
  halftimeSecondsLeft: null,
  halftimeTriggered: false,
  lastHandledEventId: null,
  localRevealResult: false,
};

type Listener = () => void;

class LivePlaybackStore {
  private state: LivePlaybackState = { ...DEFAULT_PLAYBACK_STATE };
  private listeners = new Set<Listener>();

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): LivePlaybackState => this.state;

  setState(
    updater:
      | LivePlaybackState
      | ((prev: LivePlaybackState) => LivePlaybackState)
  ): void {
    const next =
      typeof updater === 'function' ? updater(this.state) : updater;
    if (next === this.state) return;
    this.state = next;
    this.listeners.forEach((fn) => fn());
  }

  resetForFixture(nextFixtureId: string | null): void {
    this.setState((prev) => {
      if (prev.fixtureId === nextFixtureId) return prev;
      return {
        fixtureId: nextFixtureId,
        index: 0,
        progress: 0,
        speed: prev.speed,
        halftimeSecondsLeft: null,
        halftimeTriggered: false,
        lastHandledEventId: null,
        localRevealResult: false,
      };
    });
  }

  applyClockPlayhead(
    fixtureId: string,
    playhead: {
      index: number;
      progress: number;
      halftimeSecondsLeft: number | null;
      halftimeTriggered: boolean;
    }
  ): void {
    this.setState((prev) => {
      if (prev.fixtureId !== fixtureId || prev.localRevealResult) return prev;
      if (
        prev.index === playhead.index &&
        Math.abs(prev.progress - playhead.progress) < 0.005 &&
        prev.halftimeSecondsLeft === playhead.halftimeSecondsLeft &&
        prev.halftimeTriggered === playhead.halftimeTriggered &&
        prev.speed === 1
      ) {
        return prev;
      }
      return {
        ...prev,
        speed: 1,
        index: playhead.index,
        progress: playhead.progress,
        halftimeSecondsLeft: playhead.halftimeSecondsLeft,
        halftimeTriggered: playhead.halftimeTriggered,
      };
    });
  }

  revealResultLocally(eventsLength: number): void {
    const maxIdx = Math.max(0, eventsLength - 1);
    this.setState((prev) => ({
      ...prev,
      index: maxIdx,
      progress: 1,
      halftimeSecondsLeft: null,
      halftimeTriggered: true,
      localRevealResult: true,
    }));
  }

  setSpeed(speed: LivePlaybackSpeed): void {
    this.setState((prev) => (prev.speed === speed ? prev : { ...prev, speed }));
  }

  skipToEnd(eventsLength: number): void {
    const maxIdx = Math.max(0, eventsLength - 1);
    this.setState((prev) => ({
      ...prev,
      index: maxIdx,
      progress: 1,
      halftimeSecondsLeft: null,
      halftimeTriggered: true,
    }));
  }

  resumeSecondHalf(eventsLength: number): void {
    this.setState((prev) => {
      const nextIdx = prev.index + 1 < eventsLength ? prev.index + 1 : prev.index;
      return {
        ...prev,
        halftimeSecondsLeft: null,
        halftimeTriggered: true,
        index: nextIdx,
        progress: 0,
      };
    });
  }

  advanceToIndex(fixtureId: string, nextIndex: number): void {
    this.setState((prev) => {
      if (prev.fixtureId !== fixtureId) return prev;
      const safeNext = Math.max(prev.index, nextIndex);
      if (prev.index === safeNext && prev.progress === 0) return prev;
      return {
        ...prev,
        index: safeNext,
        progress: 0,
      };
    });
  }

  markEventHandled(eventId: string): void {
    this.setState((prev) =>
      prev.lastHandledEventId === eventId
        ? prev
        : { ...prev, lastHandledEventId: eventId }
    );
  }

  resetForTests(): void {
    this.state = { ...DEFAULT_PLAYBACK_STATE };
    this.listeners.forEach((fn) => fn());
  }
}

export const livePlaybackStore = new LivePlaybackStore();

export function useLivePlayback(): LivePlaybackState {
  return useSyncExternalStore(
    livePlaybackStore.subscribe,
    livePlaybackStore.getSnapshot,
    livePlaybackStore.getSnapshot
  );
}
