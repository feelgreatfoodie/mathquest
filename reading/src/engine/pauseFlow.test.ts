import { describe, expect, it } from 'vitest';
import { gaveUp, startPause, stepEnded, tap } from './pauseFlow';

describe('the pause (PDR 4.6)', () => {
  it('a right tap with nothing before it is a first try', () => {
    expect(tap(startPause(1), true)).toMatchObject({ phase: 'done', outcome: 'firstTry', unpromptedError: false });
  });
  it('one wrong tap gives "Try again", then a right tap counts as after "Try again"', () => {
    const s = tap(startPause(2), false);
    expect(s.phase).toBe('again');
    expect(tap(s, true)).toMatchObject({ outcome: 'afterTryAgain', unpromptedError: true });
  });
  it('a second wrong tap or the end of the step brings help, and a tap then is after help', () => {
    const twice = tap(tap(startPause(2), false), false);
    expect(twice.phase).toBe('help');
    expect(tap(twice, true)).toMatchObject({ outcome: 'afterHelp', unpromptedError: true });
    expect(tap(stepEnded(startPause(2)), true)).toMatchObject({ outcome: 'afterHelp', unpromptedError: false });
  });
  it('knows a right first tap after the narrator’s line from one that followed a miss (R4)', () => {
    expect(tap(stepEnded(startPause(1)), true).helpedFirstTap).toBe(true);
    expect(tap(tap(stepEnded(startPause(1)), false), true).helpedFirstTap).toBeFalsy();
    expect(tap(tap(tap(startPause(1), false), false), true).helpedFirstTap).toBeFalsy();
    expect(tap(startPause(1), true).helpedFirstTap).toBeFalsy();
  });

  it('a wrong tap after help is not an unprompted error and changes nothing', () => {
    const s = stepEnded(startPause(1));
    expect(tap(s, false)).toMatchObject({ phase: 'help', wrong: 0, unpromptedError: false });
  });
  it('at step 0 the narrator speaks first, so the step ending is no help', () => {
    const s = startPause(0);
    expect(stepEnded(s)).toBe(s);
    expect(tap(s, true).outcome).toBe('firstTry');
  });
  it('no tap is noTap, and a finished pause takes no more taps', () => {
    const s = gaveUp(stepEnded(startPause(1)));
    expect(s).toMatchObject({ phase: 'done', outcome: 'noTap' });
    expect(tap(s, true)).toBe(s);
  });
});
