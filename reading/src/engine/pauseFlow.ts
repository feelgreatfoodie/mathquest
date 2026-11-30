import type { Outcome } from './cards';

// One pause. `ask`: the child may tap. `dim`: after a wrong tap, no tap counts. `again`: "Try again!". The voice never says
// the word before the right tap, and the pause waits with no time limit. A hint (the "?" button) makes the pause after help.

export interface PauseState {
  phase: 'ask' | 'dim' | 'again' | 'done';
  wrong: number;
  hints: number;
  /** A wrong tap before any hint. */
  unpromptedError: boolean;
  outcome?: Outcome;
}

export const startPause = (): PauseState => ({ phase: 'ask', wrong: 0, hints: 0, unpromptedError: false });

export function tap(s: PauseState, right: boolean): PauseState {
  if (s.phase === 'dim' || s.phase === 'done') return s;
  if (right) return { ...s, phase: 'done', outcome: s.hints ? 'afterHelp' : s.wrong ? 'afterTryAgain' : 'firstTry' };
  return { ...s, phase: 'dim', wrong: s.wrong + 1, unpromptedError: s.hints ? s.unpromptedError : true };
}

export const dimEnded = (s: PauseState): PauseState => (s.phase === 'dim' ? { ...s, phase: 'again' } : s);

/** No hint during the dim: "Try again!" at its end would cut it off. */
export const hint = (s: PauseState): PauseState => (s.phase === 'dim' || s.phase === 'done' ? s : { ...s, hints: s.hints + 1 });

/** A pause left open and opened again. After a wrong tap it asks to "Try again!", and what was counted still counts. */
export const reopened = (s: Pick<PauseState, 'wrong' | 'hints' | 'unpromptedError'>): PauseState => ({
  phase: s.wrong ? 'again' : 'ask',
  wrong: s.wrong,
  hints: s.hints,
  unpromptedError: s.unpromptedError,
});
