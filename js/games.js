// What a game record says, in one place (pure; tested in tests/games.test.mjs).
// A game is one record in the database, keyed by its name: board, mode (solo or together),
// status (active, completed, cancelled), created and ended times, and for together games players and results.
export const DAY = 86400000;
export const LIST_SIZE = 30;

// A game that has sat active for more than a day counts as cancelled: no cleanup job needed.
export function gameStatus(g, now) {
  if (!g) return "gone";
  if (g.status === "active" && typeof g.created === "number" && now - g.created > DAY) return "cancelled";
  return g.status;
}

// The Games list: active together games to join first, then the other recent ones, newest first.
export function listGames(map, now, limit = LIST_SIZE) {
  const all = Object.entries(map || {})
    .map(([name, g]) => ({ name, ...g, state: gameStatus(g, now) }))
    .sort((a, b) => (b.created || 0) - (a.created || 0))
    .slice(0, limit);
  const open = all.filter((g) => g.mode === "together" && g.state === "active");
  return { open, recent: all.filter((g) => !open.includes(g)) };
}
