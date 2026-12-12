// Holds the open event's data and keeps it fresh (live updates + polling fallback).
import { api, liveConnect } from './api.js';

export function createEventStore(id) {
  const state = { snap: null, points: null, error: null };
  const subs = new Set();
  const emit = () => subs.forEach((fn) => fn(state));
  let timer = null, pending = new Set(), stopLive = null;

  async function loadSnap() {
    try { state.snap = await api.event(id); state.error = null; } catch (e) { state.error = e; }
    emit();
  }
  async function loadPoints() {
    try { state.points = await api.points(id); } catch (e) { state.pointsError = e; }
    emit();
  }
  // Coalesce bursts of change messages into one refresh.
  function refresh(what = 'event') {
    pending.add(what);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const w = pending; pending = new Set();
      loadSnap();
      if (w.has('points') || w.has('poll') || state.points) loadPoints();
    }, 150);
  }

  return {
    state,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    async start() {
      await loadSnap();
      stopLive = liveConnect(id, (m) => refresh(m.what));
    },
    stop() { stopLive && stopLive(); clearTimeout(timer); subs.clear(); },
    loadSnap, loadPoints, refresh,
    rerender: emit,
  };
}
