import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type Grade } from 'ts-fsrs';
import type { LadderStep } from './constants';

// Reading's word cards (PDR 4.4). The FSRS parameters and the stored shape are copied from src/engine/scheduler.ts and
// src/engine/models.ts, which Reading cannot import (scheduler.ts reaches src/game/). cards.test.ts holds them equal.

export const FSRS_PARAMS = { request_retention: 0.9, maximum_interval: 120, enable_fuzz: true, enable_short_term: false } as const;
const scheduler = fsrs(generatorParameters(FSRS_PARAMS));

/** ts-fsrs Card, flattened to JSON-safe numbers (epoch ms). */
export interface StoredFsrs {
  due: number;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review: number | null;
}

export type Outcome = 'firstTry' | 'afterTryAgain' | 'afterHelp' | 'noTap';

export interface CardStats {
  pauses: number;
  firstTry: number;
  afterTryAgain: number;
  afterHelp: number;
  noTap: number;
}

/** families/{uid}/kids/{kidId}/readingCards/{wordId}, without `updatedAt`, which the data layer stamps. */
export interface ReadingCard {
  wordId: string;
  fsrs: StoredFsrs;
  ladderStep: LadderStep;
  cleanSessionsAtStep: number;
  learned: boolean;
  firstTryDays: string[];
  stats: CardStats;
}

export function toStored(c: Card): StoredFsrs {
  return {
    due: c.due.getTime(),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsed_days: c.elapsed_days,
    scheduled_days: c.scheduled_days,
    learning_steps: c.learning_steps,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state,
    last_review: c.last_review ? c.last_review.getTime() : null,
  };
}

function fromStored(s: StoredFsrs): Card {
  return {
    ...s,
    due: new Date(s.due),
    state: s.state as State,
    last_review: s.last_review == null ? undefined : new Date(s.last_review),
  };
}

export function newCard(wordId: string, now: number): ReadingCard {
  return {
    wordId,
    fsrs: toStored(createEmptyCard(new Date(now))),
    ladderStep: 0,
    cleanSessionsAtStep: 0,
    learned: false,
    firstTryDays: [],
    stats: { pauses: 0, firstTry: 0, afterTryAgain: 0, afterHelp: 0, noTap: 0 },
  };
}

/** The FSRS rating of an outcome. No tap gives no rating. */
export const RATING: Record<Outcome, Grade | null> = { firstTry: Rating.Good, afterTryAgain: Rating.Hard, afterHelp: Rating.Again, noTap: null };

export function reviewFsrs(stored: StoredFsrs, outcome: Outcome, now: number): StoredFsrs {
  const grade = RATING[outcome];
  return grade === null ? stored : toStored(scheduler.next(fromStored(stored), new Date(now), grade).card);
}
