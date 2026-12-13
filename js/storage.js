/**
 * On-device persistence: the game in progress, per-difficulty statistics and the daily puzzle streak.
 * Everything lives in localStorage, which the Capacitor web view keeps between launches.
 */
const GAME_KEY = 'sudokuai.game.v1';
const STATS_KEY = 'sudokuai.stats.v1';

export const DIFFICULTIES = ['easy', 'medium', 'hard', 'expert'];

/** Local calendar day as YYYY-MM-DD; toISOString would shift the day for users east or west of UTC. */
export function localDay(date = new Date()) {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

/** Whole days between two YYYY-MM-DD local days. */
export function dayDistance(from, to) {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
}

function read(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/* ── Game in progress ─────────────────────────── */

export function saveGame(game) {
  return write(GAME_KEY, game);
}

export function loadGame() {
  const game = read(GAME_KEY);
  const isGrid = (g) => Array.isArray(g) && g.length === 9 && g.every((row) => Array.isArray(row) && row.length === 9);
  if (!game || !isGrid(game.grid) || !isGrid(game.solution) || !Array.isArray(game.originals)) return null;
  return game;
}

export function clearGame() {
  try { localStorage.removeItem(GAME_KEY); } catch { /* nothing saved */ }
}

/* ── Statistics ───────────────────────────────── */

function emptyStats() {
  const byDifficulty = {};
  for (const d of DIFFICULTIES) byDifficulty[d] = { started: 0, won: 0, bestSeconds: null };
  return { byDifficulty, daily: { lastWon: null, streak: 0, bestStreak: 0 } };
}

export function loadStats() {
  const stored = read(STATS_KEY);
  const stats = emptyStats();
  if (!stored) return stats;
  for (const d of DIFFICULTIES) Object.assign(stats.byDifficulty[d], stored.byDifficulty?.[d]);
  Object.assign(stats.daily, stored.daily);
  return stats;
}

export function recordStart(difficulty) {
  const stats = loadStats();
  if (!stats.byDifficulty[difficulty]) return stats;
  stats.byDifficulty[difficulty].started++;
  write(STATS_KEY, stats);
  return stats;
}

/** Records a win; returns whether the time is a new best for that difficulty. */
export function recordWin(difficulty, seconds, isDaily, today = localDay()) {
  const stats = loadStats();
  let newBest = false;
  const entry = stats.byDifficulty[difficulty];
  if (entry) {
    entry.won++;
    if (entry.bestSeconds === null || seconds < entry.bestSeconds) {
      newBest = entry.bestSeconds !== null;
      entry.bestSeconds = seconds;
    }
  }
  if (isDaily && stats.daily.lastWon !== today) {
    const gap = stats.daily.lastWon ? dayDistance(stats.daily.lastWon, today) : null;
    stats.daily.streak = gap === 1 ? stats.daily.streak + 1 : 1;
    stats.daily.lastWon = today;
    stats.daily.bestStreak = Math.max(stats.daily.bestStreak, stats.daily.streak);
  }
  write(STATS_KEY, stats);
  return { stats, newBest };
}

/** The streak still counts if the last daily win was today or yesterday. */
export function currentStreak(stats, today = localDay()) {
  const last = stats.daily.lastWon;
  if (!last) return 0;
  return dayDistance(last, today) <= 1 ? stats.daily.streak : 0;
}

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
