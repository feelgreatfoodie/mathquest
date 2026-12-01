import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { UiIcon } from '@mq/ui/sprites';
import { PICTURES, idWord, wordText, type Token } from '../content/books';
import { burst } from '../audio/bursts';
import { Wallet } from './Wallet';
import { loadSounds, segments, spell, type Sounds } from '../audio/letterSounds';
import { isMuted, say, stop } from '../audio/narrator';
import { DIM_MS, HINT_AFTER_MS } from '../engine/constants';
import type { PauseResult } from '../engine/ladder';
import { dimEnded, hint, startPause, tap, type PauseState } from '../engine/pauseFlow';

// The pause (PDR 4.6). No page art here: the art would show the answer. Never an X, red, a buzzer or a fail screen. The voice
// never says the word before the right tap: the child reads it, with letter sounds from the "?" button if wanted.

const AFTER_RIGHT_MS = 1200;
/** How long the flying gems wait for the pay. Past it (offline) they match what is waiting. */
const FLY_WAIT_MS = 900;
/** One flight: 0.9 s, and 0.15 s later for the second gem (styles.css). */
const FLY_MS = 1050;
const MAX_FLYING = 2;
let sounds: Promise<Sounds> | null = null;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function Picture({ wordId }: { wordId: string }) {
  const p = PICTURES[wordId];
  if (!p) return null;
  return p.kind === 'emoji' ? <span className="emoji" aria-hidden="true">{p.value}</span> : <img src={`/${p.file}`} alt="" />;
}

interface Props {
  before: string[];
  token: Token;
  /** The stored gem total, and the gems still waiting to be paid. */
  gems: number;
  waiting: number;
  /** The pause has its result: paid and written now, so the counter rises while it is on screen. Called once. Resolves when the pay has. */
  onAnswer: (result: PauseResult, promptToTapMs: number | null) => unknown;
  /** The pause is over. */
  onDone: () => void;
  /** A pause left open before, reopened. Read once, at the opening. */
  initial?: PauseState;
  /** The pause as it stands, so a leave can keep it. */
  onState?: (state: PauseState) => void;
}

export function Pause({ before, token, gems, waiting: queued, onAnswer, onDone, initial, onState }: Props) {
  const word = wordText(token).toLowerCase();
  const wordId = token.wordId!;
  const choices = useMemo(() => shuffled([wordId, ...token.distractors!]), [wordId, token]);
  const [state, setState] = useState<PauseState>(() => initial ?? startPause());
  // The same state, moved in the tap itself: a leave in the same tick, before the next render, sees the tap.
  const current = useRef(state);
  const report = useRef(onState);
  report.current = onState;
  const move = (change: (s: PauseState) => PauseState) => {
    current.current = change(current.current);
    setState(current.current);
    report.current?.(current.current);
    return current.current;
  };
  useLayoutEffect(() => {
    report.current?.(current.current);
  }, []);
  /** The result's pay, started in the right tap. */
  const paying = useRef<unknown>(undefined);
  const [lit, setLit] = useState(-1);
  const [wiggle, setWiggle] = useState<string | null>(null);
  const [hintShown, setHintShown] = useState(false);
  const opened = useRef(Date.now());
  const tapped = useRef<number | null>(null);
  const [paid, setPaid] = useState(false);
  // The total and the waiting gems before the answer, and when it came.
  const atAnswer = useRef({ owed: 0, at: 0 });
  const done = useRef(onDone);
  done.current = onDone;
  const answer = useRef(onAnswer);
  answer.current = onAnswer;

  // The hint that is running, as the function that stops it. A new hint, "Try again!", "You read ...!" and the closing of the
  // pause each call it, so two sounds never overlap.
  const stopHint = useRef<() => void>(() => undefined);
  const presses = useRef(0);
  const press = () => {
    if (state.phase === 'done' || state.phase === 'dim') return;
    // The first press sounds the first letter, each later one the whole word letter by letter.
    const count = presses.current++ ? Infinity : 1;
    move(hint);
    stopHint.current();
    stop();
    let cancelled = false;
    let clip: HTMLAudioElement | null = null;
    stopHint.current = () => {
      cancelled = true;
      clip?.pause();
      setLit(-1);
    };
    const play = async (file: string) => {
      if (isMuted()) return;
      clip = new Audio(`/sounds/${file}`);
      await clip.play();
    };
    sounds ??= loadSounds();
    void sounds.then((s) => spell(word, s, { light: setLit, play, wait }, count, () => cancelled));
  };

  useEffect(() => {
    performance.mark('reading:pause-open');
    opened.current = Date.now();
    // Counted from the opening alone: no tap and no trip to the background starts it again.
    const t = setTimeout(() => setHintShown(true), HINT_AFTER_MS);
    return () => {
      clearTimeout(t);
      stopHint.current();
    };
  }, []);

  useEffect(() => {
    if (state.phase === 'dim') {
      const t = setTimeout(() => move(dimEnded), DIM_MS);
      return () => clearTimeout(t);
    }
    if (state.phase === 'again') {
      stopHint.current();
      void say(['Try', 'again!']);
    }
    if (state.phase !== 'done') return;
    stopHint.current();
    burst('pow');
    burst('bark');
    void say(['You', 'read', `${word}!`]);
    void Promise.race([Promise.resolve(paying.current).catch(() => undefined), wait(FLY_WAIT_MS)]).then(() => setPaid(true));
  }, [state.phase]);

  // As many gems fly as this answer added to the total and the waiting count: none when the day's cap paid nothing.
  const flying = paid ? Math.min(MAX_FLYING, Math.max(0, gems + queued - atAnswer.current.owed)) : 0;
  useEffect(() => {
    if (!paid) return;
    const left = AFTER_RIGHT_MS - (Date.now() - atAnswer.current.at);
    const t = setTimeout(() => done.current(), Math.max(left, flying ? FLY_MS : 0));
    return () => clearTimeout(t);
  }, [paid]);

  const pick = (choice: string) => {
    if (current.current.phase === 'done' || current.current.phase === 'dim') return;
    const right = choice === wordId;
    if (right) tapped.current = Date.now() - opened.current;
    else {
      setWiggle(null);
      requestAnimationFrame(() => setWiggle(choice));
    }
    const { phase, outcome, unpromptedError } = move((s) => tap(s, right));
    if (phase !== 'done') return;
    // Paid here and not in an effect, which a leave in the same tick would skip.
    atAnswer.current = { owed: gems + queued, at: Date.now() };
    paying.current = answer.current({ outcome: outcome!, unpromptedError }, tapped.current);
  };

  const parts = segments(word);
  const finished = state.phase === 'done';
  const dimmed = state.phase === 'dim';
  return (
    <main className="screen pause" data-testid="pause" data-phase={state.phase}>
      <Wallet gems={gems} waiting={queued} />
      <p className="story so-far">
        {before.join(' ')} <span className="word-slot" data-testid="word-slot">{parts.map((p, i) => <span key={i} className={i === lit ? 'lit' : ''}>{p}</span>)}</span>
      </p>
      <div className="said">
        <p className="panel line" role="status">
          {finished ? `You read ${word}!` : state.phase === 'again' ? 'Try again!' : 'Tap the picture.'}
        </p>
        {finished ? <div className="pow" aria-hidden="true">POW!</div> : null}
      </div>
      <div className="tiles">
        {choices.map((c) => (
          <button
            key={c}
            type="button"
            className={`panel choice primary ${wiggle === c ? 'wiggle' : ''} ${dimmed ? 'dim' : ''} ${finished && c === wordId ? 'glow' : ''}`}
            data-testid="choice"
            data-word={idWord(c)}
            aria-label={`Picture ${choices.indexOf(c) + 1}`}
            aria-disabled={dimmed || undefined}
            onClick={() => pick(c)}
          >
            <Picture wordId={c} />
          </button>
        ))}
      </div>
      {/* The room is held from the start, so nothing moves when the button shows. */}
      <div className="hint-slot">
        {hintShown && !finished ? (
          <button type="button" className={`hint ${dimmed ? 'dim' : ''}`} aria-label="Hint" aria-disabled={dimmed || undefined} onClick={press}>
            ?
          </button>
        ) : null}
      </div>
      {Array.from({ length: flying }, (_, i) => (
        <span key={i} className="fly" aria-hidden="true" style={{ '--i': i } as CSSProperties}>
          <UiIcon name="gem" size={48} />
        </span>
      ))}
    </main>
  );
}
