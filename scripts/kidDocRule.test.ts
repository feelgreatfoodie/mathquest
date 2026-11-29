import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Reading Quest adds rules beside the kid doc and must not change the kid-doc rule itself: that rule is what bounds a
// Reading gem write (kidRaiseOk). This compares firestore.rules with the release it was added to (be8b006). A later PR that
// means to change the kid-doc rule updates the fixture in the same diff, where a reviewer sees it.
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NOW = read('firestore.rules');
const BASE = read('scripts/fixtures/firestore-be8b006.rules');

/** The kid doc's own allow statements: from `match /kids/{kidId} {` to the first nested match, comments removed. */
function kidDocAllows(rules: string): string {
  const start = rules.indexOf('match /kids/{kidId} {');
  const block = rules.slice(start, rules.indexOf('match /', start + 10));
  return block.split('\n').filter((l) => !/^\s*(\/\/|$)/.test(l)).join('\n');
}

/** Every top-level function, by name, with its body. */
function functions(rules: string): Map<string, string> {
  return new Map([...rules.matchAll(/^    function (\w+)\([\s\S]*?\n    \}/gm)].map((m) => [m[1]!, m[0]]));
}

describe('the kid-doc rule', () => {
  it('has the same allow statements as be8b006', () => {
    expect(kidDocAllows(BASE)).toContain('giftReceiveOk(uid, kidId);');
    expect(kidDocAllows(NOW)).toBe(kidDocAllows(BASE));
  });

  it('leaves every function of be8b006 byte for byte', () => {
    const now = functions(NOW);
    const base = functions(BASE);
    expect(base.size).toBeGreaterThan(30);
    expect([...base].filter(([name, body]) => now.get(name) !== body).map(([name]) => name)).toEqual([]);
  });
});
