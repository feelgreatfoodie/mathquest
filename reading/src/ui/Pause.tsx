import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { UiIcon } from '@mq/ui/sprites';
import { PICTURES, idWord, wordText, type Token } from '../content/books';
import { burst } from '../audio/bursts';
import { Wallet } from './Wallet';
import { loadSounds, segments, spell, type Sounds } from '../audio/letterSounds';
import { say } from '../audio/narrator';
import { HELP_WAIT_MS, STEP_WAITS_MS, type LadderStep } from '../engine/constants';
import type { PauseResult } from '../engine/ladder';
import { gaveUp, startPause, stepEnded, tap, type PauseState } from '../engine/pauseFlow';

// The pause (PDR 4.6). No page art here: the art would show the answer. Never an X, red, a buzzer or a fail screen.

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
  step: LadderStep;
  /** The stored gem total, and the gems still waiting to be paid. */
  gems: number;
  waiting: number;
  /** The pause has its result: paid and written now, so the counter rises while it is on screen. Called once. Resolves when the pay has. */
  onAnswer: (result: PauseResult, promptToTapMs: number | null) => unknown;
  /** The pause is over. */
  onDone: () => void;
}

export function Pause({ before, token, step, gems, waiting: queued, onAnswer, onDone }: Props) {
  const word = wordText(token).toLowerCase();
  const wordId = token.wordId!;
  const choices = useMemo(() => shuffled([wordId, ...token.distractors!]), [wordId, token]);
  const [state, setState] = useState<PauseState>(() => startPause(step));
  const [lit, setLit] = useState(-1);
  const [wiggle, setWiggle] = useState<string | null>(null);
  const opened = useRef(Date.now());
  const tapped = useRef<number | null>(null);
  const [paid, setPaid] = useState(false);
  // The total and the waiting gems before the answer, and when it came.
  const atAnswer = useRef({ owed: 0, at: 0 });
  const done = useRef(onDone);
  done.current = onDone;
  const answer = useRef(onAnswer);
  answer.current = onAnswer;

  // The help that is running, as the function that stops it: the child's answer and the closing of the pause call it, so the
  // narrator never talks over "You read ...!" or the next sentence.
  const stopHelp = useRef<() => void>(() => undefined);
  const model = () => {
    stopHelp.current();
    let cancelled = false;
    let clip: HTMLAudioElement | null = null;
    stopHelp.current = () => {
      cancelled = true;
      clip?.pause();
      setLit(-1);
    };
    const play = (file: string) => {
      clip = new Audio(`/sounds/${file}`);
      return clip.play();
    };
    sounds ??= loadSounds();
    void sounds.then((s) => spell(word, s, { light: setLit, play, say: (w) => say(['This', 'says', `${w}.`]), wait }, () => cancelled));
  };

  useEffect(() => {
    performance.mark('reading:pause-open');
    opened.current = Date.now();
    // Step 0: the narrator says the word at once.
    if (step === 0) model();
    return () => stopHelp.current();
  }, []);

  // The waits: the ladder step's, then the help wait. A wrong tap starts neither again.
  const waiting = state.phase === 'ask' || state.phase === 'again';
  useEffect(() => {
    if (!waiting) return;
    if (step === 0) {
      const t = setTimeout(() => setState((s) => ({ ...s, phase: s.phase === 'done' ? 'done' : 'help' })), HELP_WAIT_MS);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setState(stepEnded), STEP_WAITS_MS[step] - (Date.now() - opened.current));
    return () => clearTimeout(t);
  }, [waiting, step]);

  useEffect(() => {
    if (state.phase === 'again') {
      // At step 0 the help is running: it stops, and one sentence carries both, so neither cuts the other off.
      if (step === 0) stopHelp.current();
      void say(step === 0 ? ['Try', 'again!', 'This', 'says', `${word}.`] : ['Try', 'again!']);
    }
    if (state.phase === 'help') {
      model();
      const t = setTimeout(() => setState(gaveUp), HELP_WAIT_MS);
      return () => clearTimeout(t);
    }
    if (state.phase !== 'done') return;
    stopHelp.current();
    const right = state.outcome !== 'noTap';
    if (right) {
      burst('pow');
      burst('bark');
    }
    void say(right ? ['You', 'read', `${word}!`] : [word]);
    atAnswer.current = { owed: gems + queued, at: Date.now() };
    const paying = answer.current({ outcome: state.outcome!, unpromptedError: state.unpromptedError, helpedFirstTap: state.helpedFirstTap }, right ? tapped.current : null);
    void Promise.race([Promise.resolve(paying).catch(() => undefined), wait(FLY_WAIT_MS)]).then(() => setPaid(true));
  }, [state.phase]);

  // As many gems fly as this answer added to the total and the waiting count: none when the day's cap paid nothing.
  const flying = paid && state.outcome !== 'noTap' ? Math.min(MAX_FLYING, Math.max(0, gems + queued - atAnswer.current.owed)) : 0;
  useEffect(() => {
    if (!paid) return;
    const left = AFTER_RIGHT_MS - (Date.now() - atAnswer.current.at);
    const t = setTimeout(() => done.current(), Math.max(left, flying ? FLY_MS : 0));
    return () => clearTimeout(t);
  }, [paid]);

  const pick = (choice: string) => {
    if (state.phase === 'done') return;
    const right = choice === wordId;
    if (right) tapped.current = Date.now() - opened.current;
    else {
      setWiggle(null);
      requestAnimationFrame(() => setWiggle(choice));
    }
    setState((s) => tap(s, right));
  };

  const parts = segments(word);
  const finished = state.phase === 'done' && state.outcome !== 'noTap';
  return (
    <main className="screen pause" data-testid="pause" data-phase={state.phase}>
      <Wallet gems={gems} waiting={queued} />
      <p className="story so-far">
        {before.join(' ')} <span className="word-slot" data-testid="word-slot">{parts.map((p, i) => <span key={i} className={i === lit ? 'lit' : ''}>{p}</span>)}</span>
      </p>
      <div className="said">
        <p className="panel line" role="status">
          {finished ? `You read ${word}!` : state.phase === 'help' ? `This says ${word}.` : state.phase === 'again' ? 'Try again!' : 'Tap the picture.'}
        </p>
        {finished ? <div className="pow" aria-hidden="true">POW!</div> : null}
      </div>
      <div className="tiles">
        {choices.map((c) => (
          <button
            key={c}
            type="button"
            className={`panel choice primary ${wiggle === c ? 'wiggle' : ''} ${(state.phase === 'help' || state.phase === 'done') && c === wordId ? 'glow' : ''}`}
            data-testid="choice"
            data-word={idWord(c)}
            aria-label={`Picture ${choices.indexOf(c) + 1}`}
            onClick={() => pick(c)}
          >
            <Picture wordId={c} />
          </button>
        ))}
      </div>
      {Array.from({ length: flying }, (_, i) => (
        <span key={i} className="fly" aria-hidden="true" style={{ '--i': i } as CSSProperties}>
          <UiIcon name="gem" size={48} />
        </span>
      ))}
    </main>
  );
}
