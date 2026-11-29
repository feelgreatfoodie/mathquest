// Every ladder, pause, gem and session number of Reading Quest (PDR 4.5 to 4.8, plan D7). One file, so a change to a
// number is one line.

/** How long the narrator waits at each ladder step before saying the word, in ms. */
export const STEP_WAITS_MS = [0, 2000, 3000, 4000, 5000] as const;
export type LadderStep = 0 | 1 | 2 | 3 | 4;
export const TOP_STEP: LadderStep = 4;
/** After the narrator says the word, how long before it taps for the child. */
export const HELP_WAIT_MS = 8000;
/** Sessions with only first-try pauses at one step before a word moves up. */
export const CLEAN_SESSIONS_PER_STEP = 2;
/** The steps at which a right first tap after the narrator's line is as clean as a first try (ladder R4). */
export const HELPED_TAP_STEPS: readonly number[] = [1, 2, 3];
/** Different days with a first try at the top step before a word is learned. */
export const LEARNED_DAYS = 2;
export const FIRST_TRY_DAYS_KEPT = 5;

export const PAUSES_PER_BOOK = 5;
/** The first pauses of a session, which use the most stable words. */
export const WARM_UP_PAUSES = 2;
/** Until this many words are learned, a word paused before counts as known (plan D7). */
export const BOOTSTRAP_LEARNED = 4;
/** Never-paused words a book may introduce until then. */
export const NEW_WORDS_PER_BOOK = 1;
/** From then on, PDR 4.5's ratio: 4 learned pauses for each learning pause. */
export const LEARNED_PER_LEARNING = 4;
/**
 * The learning pauses a book gets even when it holds fewer than 4 learned words. This sets how fast new words are learned
 * once 4 are (climb.sim.test.ts pins the session counts).
 */
export const LEARNING_PAUSES_PER_BOOK = 1;

/** Gems for one pause, by outcome (PDR 4.7). */
export const TAP_GEMS = { firstTry: 2, afterTryAgain: 1, afterHelp: 1, noTap: 0 } as const;
export const CHEST_MIN = 3;
export const CHEST_MAX = 8;
/** The daily caps with no reading/settings doc. */
export const DEFAULT_CAPS = { fullRate: 60, halfRate: 100 } as const;
/** The most the rules let `readingGemsToday.earned` hold. */
export const EARNED_MAX = 1000;

export const RECENT_AWARD_IDS = 10;
export const PENDING_AWARDS_MAX = 100;
export const READ_BOOKS_MAX = 20;

export const SESSION_EVENTS_MAX = 200;
export const SESSION_BOOKS_MAX = 20;
export const SESSION_HIDDEN_MS = 30 * 60_000;
