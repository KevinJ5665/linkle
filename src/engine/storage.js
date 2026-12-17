const STORAGE_KEY = "linkle_prod_cache_v1";

function loadStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { puzzles: {}, stats: { played: 0, won: 0, streak: 0, maxStreak: 0, bestMs: null }, prefs: { sound: true } };
    const parsed = JSON.parse(raw);
    return {
      puzzles: parsed.puzzles || {},
      stats: {
        played: 0,
        won: 0,
        streak: 0,
        maxStreak: 0,
        bestMs: null,
        ...(parsed.stats || {}),
      },
      prefs: { sound: true, ...(parsed.prefs || {}) },
    };
  } catch {
    return { puzzles: {}, stats: { played: 0, won: 0, streak: 0, maxStreak: 0, bestMs: null }, prefs: { sound: true } };
  }
}

function saveStore(store) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

export function getPuzzleRecord(key) {
  const store = loadStore();
  return store.puzzles[key] || null;
}

export function savePuzzleProgress(key, record) {
  const store = loadStore();
  store.puzzles[key] = record;
  saveStore(store);
}

export function finalizePuzzleRecord(key, record, isDailyRanked) {
  const store = loadStore();
  const prev = store.puzzles[key];
  // Strict anti-replay guard: never overwrite an already finished/locked daily puzzle
  if (isDailyRanked && prev && (prev.status === "won" || prev.status === "gaveup")) {
    return store.stats;
  }

  store.puzzles[key] = record;
  if (isDailyRanked) {
    store.stats.played += 1;
    if (record.status === "won") {
      store.stats.won += 1;
      store.stats.streak += 1;
      store.stats.maxStreak = Math.max(store.stats.maxStreak, store.stats.streak);
      if (store.stats.bestMs === null || record.elapsedMs < store.stats.bestMs) {
        store.stats.bestMs = record.elapsedMs;
      }
    } else {
      store.stats.streak = 0;
    }
  }
  saveStore(store);
  return store.stats;
}

export function getUserStats() {
  return loadStore().stats;
}

export function getSoundPref() {
  return loadStore().prefs.sound;
}

export function setSoundPref(enabled) {
  const store = loadStore();
  store.prefs.sound = Boolean(enabled);
  saveStore(store);
}
