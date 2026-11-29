import { reviewFsrs, type Outcome, type ReadingCard } from './cards';
import { CLEAN_SESSIONS_PER_STEP, FIRST_TRY_DAYS_KEPT, HELPED_TAP_STEPS, LEARNED_DAYS, TOP_STEP, type LadderStep } from './constants';
import { dayKey } from './dayKey';

// The ladder (PDR 4.6). A clean session for a word: it was paused at least once and each of its pauses ended firstTry (or,
// at steps 1 to 3, with a right first tap after the narrator's line) at one unchanged step. The count and the move up are written with the first such pause, so an app that is closed mid-book keeps
// them; a later pause of that session that is not firstTry takes them back.

export interface PauseResult {
  outcome: Outcome;
  /** A distractor tap before any help. */
  unpromptedError: boolean;
  /** The first tap came after the narrator's line and was on the target. */
  helpedFirstTap?: boolean;
}

/** What this session has done to a word: added 1 to its count, moved it up a step, or lost the chance to do either. */
export type SessionMark = 'counted' | 'moved' | 'spoiled';

export interface Climbed {
  card: ReadingCard;
  mark: SessionMark | undefined;
}

/** One pause applied to a card: counters, FSRS, then the ladder. `mark` is this word's mark from earlier in the session. */
export function applyPause(card: ReadingCard, result: PauseResult, mark: SessionMark | undefined, now: number): Climbed {
  const stats = { ...card.stats, pauses: card.stats.pauses + 1, [result.outcome]: card.stats[result.outcome] + 1 };
  const next: ReadingCard = { ...card, stats, fsrs: reviewFsrs(card.fsrs, result.outcome, now) };

  // Ladder R4: at steps 1 to 3 a right first tap after the narrator's line counts as clean too. The card's counters and its
  // FSRS rating still read it as after help, and step 4 (learned) takes a first try only.
  const helped = result.outcome === 'afterHelp' && result.helpedFirstTap === true && HELPED_TAP_STEPS.includes(card.ladderStep);
  if ((result.outcome === 'firstTry' || helped) && !result.unpromptedError) {
    if (card.ladderStep === TOP_STEP) {
      const day = dayKey(now);
      const days = card.firstTryDays.includes(day) ? card.firstTryDays : [...card.firstTryDays, day].slice(-FIRST_TRY_DAYS_KEPT);
      return { card: { ...next, firstTryDays: days, learned: card.learned || days.length >= LEARNED_DAYS }, mark };
    }
    if (mark) return { card: next, mark };
    const clean = card.cleanSessionsAtStep + 1;
    if (clean < CLEAN_SESSIONS_PER_STEP) return { card: { ...next, cleanSessionsAtStep: clean }, mark: 'counted' };
    // The next clean session counted is at the new step.
    return { card: { ...next, ladderStep: (card.ladderStep + 1) as LadderStep, cleanSessionsAtStep: 0 }, mark: 'moved' };
  }

  // A learned word stays at the top step.
  if (card.learned) return { card: next, mark: 'spoiled' };
  if (result.unpromptedError) {
    return { card: { ...next, ladderStep: Math.max(0, card.ladderStep - 1) as LadderStep, cleanSessionsAtStep: 0 }, mark: 'spoiled' };
  }
  if (mark === 'moved') {
    return { card: { ...next, ladderStep: (card.ladderStep - 1) as LadderStep, cleanSessionsAtStep: CLEAN_SESSIONS_PER_STEP - 1 }, mark: 'spoiled' };
  }
  const undo = mark === 'counted' ? 1 : 0;
  return { card: { ...next, cleanSessionsAtStep: Math.max(0, card.cleanSessionsAtStep - undo) }, mark: 'spoiled' };
}
