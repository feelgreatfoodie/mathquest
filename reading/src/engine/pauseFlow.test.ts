import { describe, expect, it } from 'vitest';
import { dimEnded, hint, reopened, startPause, tap } from './pauseFlow';

const wrong = () => tap(startPause(), false);

describe('the pause', () => {
  it('a right tap with nothing before it is a first try', () => {
    expect(tap(startPause(), true)).toMatchObject({ phase: 'done', outcome: 'firstTry', unpromptedError: false });
  });

  it('a wrong tap dims, and a dimmed pause takes no tap', () => {
    const s = wrong();
    expect(s).toMatchObject({ phase: 'dim', wrong: 1, unpromptedError: true });
    expect(tap(s, true)).toBe(s);
    expect(tap(s, false)).toBe(s);
  });

  it('after the dim it is "Try again", and a right tap then counts as after "Try again"', () => {
    const s = dimEnded(wrong());
    expect(s.phase).toBe('again');
    expect(tap(s, true)).toMatchObject({ phase: 'done', outcome: 'afterTryAgain', unpromptedError: true });
  });

  it('a second wrong tap dims again, with no help', () => {
    const s = tap(dimEnded(wrong()), false);
    expect(s).toMatchObject({ phase: 'dim', wrong: 2 });
    expect(tap(dimEnded(s), true).outcome).toBe('afterTryAgain');
  });

  it('ends the dim only from the dim', () => {
    for (const s of [startPause(), dimEnded(wrong()), tap(startPause(), true)]) expect(dimEnded(s)).toBe(s);
  });

  it('a hint makes the pause after help, in ask and again', () => {
    for (const s of [startPause(), dimEnded(wrong())]) expect(hint(s)).toMatchObject({ phase: s.phase, hints: 1 });
    expect(tap(hint(startPause()), true)).toMatchObject({ outcome: 'afterHelp', unpromptedError: false });
    expect(tap(hint(hint(startPause())), true).outcome).toBe('afterHelp');
  });

  it('a wrong tap after a hint is no unprompted error, and one before a hint stays one', () => {
    expect(tap(hint(startPause()), false)).toMatchObject({ phase: 'dim', wrong: 1, unpromptedError: false });
    expect(tap(hint(dimEnded(wrong())), true)).toMatchObject({ outcome: 'afterHelp', unpromptedError: true });
    expect(tap(hint(dimEnded(wrong())), false).unpromptedError).toBe(true);
  });

  it('takes no hint during the dim', () => {
    const s = wrong();
    expect(hint(s)).toBe(s);
  });

  it('a finished pause takes no tap and no hint', () => {
    const s = tap(startPause(), true);
    expect(tap(s, true)).toBe(s);
    expect(hint(s)).toBe(s);
  });
});

// A pause left open and opened again. A wrong tap or a hint before the leave still counts, so the word is never a first try.
describe('a reopened pause', () => {
  const pairs = [0, 1, 2].flatMap((wrongs) => [0, 1, 2].map((hints) => [wrongs, hints] as const));
  it.each(pairs)('with %i wrong and %i hints', (wrongs, hints) => {
    const saved = { wrong: wrongs, hints, unpromptedError: wrongs > 0 };
    const s = reopened(saved);
    expect(s).toEqual({ phase: wrongs ? 'again' : 'ask', ...saved });
    expect(tap(s, true).outcome).toBe(hints ? 'afterHelp' : wrongs ? 'afterTryAgain' : 'firstTry');
  });
});
