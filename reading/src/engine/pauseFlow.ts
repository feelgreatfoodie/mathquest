import type { Outcome } from './cards';
import type { LadderStep } from './constants';

// One pause (PDR 4.6). `ask`: the child may tap. `again`: one wrong tap, "Try again!". `help`: the narrator has said the word
// and the right picture glows.

export interface PauseState {
  step: LadderStep;
  phase: 'ask' | 'again' | 'help' | 'done';
  wrong: number;
  /** A wrong tap before any help. */
  unpromptedError: boolean;
  /** A wrong tap while the picture glowed. */
  missedInHelp?: boolean;
  /** The first tap came after the narrator's line and was right (ladder R4). */
  helpedFirstTap?: boolean;
  outcome?: Outcome;
}

export const startPause = (step: LadderStep): PauseState => ({ step, phase: 'ask', wrong: 0, unpromptedError: false });

export function tap(s: PauseState, right: boolean): PauseState {
  if (s.phase === 'done') return s;
  if (right) {
    return {
      ...s,
      phase: 'done',
      outcome: s.phase === 'help' ? 'afterHelp' : s.wrong ? 'afterTryAgain' : 'firstTry',
      helpedFirstTap: s.phase === 'help' && !s.wrong && !s.missedInHelp,
    };
  }
  if (s.phase === 'help') return { ...s, missedInHelp: true };
  return { ...s, wrong: s.wrong + 1, unpromptedError: true, phase: s.wrong ? 'help' : 'again' };
}

/** The ladder step's wait ran out. At step 0 the narrator spoke at once, so there is nothing to add. */
export const stepEnded = (s: PauseState): PauseState => (s.step === 0 || s.phase === 'done' || s.phase === 'help' ? s : { ...s, phase: 'help' });

/** The help wait ran out: the narrator taps it. */
export const gaveUp = (s: PauseState): PauseState => (s.phase === 'done' ? s : { ...s, phase: 'done', outcome: 'noTap' });
