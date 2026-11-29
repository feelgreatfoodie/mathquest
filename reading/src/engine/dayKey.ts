// A copy of dayKey from src/engine/game.ts, which Reading cannot import (game.ts imports src/game/).
// dayKey.test.ts holds the two equal.

/** The local calendar day, as YYYY-MM-DD. */
export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
