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
  /** The pause has its result: paid and written now, so the counter rises while it is on screen. Called once. */
  onAnswer: (result: PauseResult, promptToTapMs: number | null) => void;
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
    if (state.phase === 'again') void say(['Try', 'again!']);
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
    answer.current({ outcome: state.outcome!, unpromptedError: state.unpromptedError, helpedFirstTap: state.helpedFirstTap }, right ? tapped.current : null);
    const t = setTimeout(() => done.current(), AFTER_RIGHT_MS);
    return () => clearTimeout(t);
  }, [state.phase]);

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
      {finished
        ? [0, 1].map((i) => (
            <span key={i} className="fly" aria-hidden="true" style={{ '--i': i } as CSSProperties}>
              <UiIcon name="gem" size={48} />
            </span>
          ))
        : null}
    </main>
  );
}
