import { useCallback, useEffect, useRef, useState } from 'react';
import { wordText, type Book as BookData } from '../content/books';
import { withHero } from '../content/hero';
import { say, stop } from '../audio/narrator';
import type { PauseResult } from '../engine/ladder';
import type { Pause as Planned } from '../engine/pauses';
import { Art, preloadArt } from './Art';
import { ArtCover } from './ArtCover';
import { Pause } from './Pause';

const AUTO_NEXT_MS = 4500;

interface Props {
  book: BookData;
  plan: Planned[];
  hero: string;
  gems: number;
  waiting: number;
  onPause: (wordId: string, result: PauseResult, promptToTapMs: number | null) => unknown;
  onFinish: () => void;
}

/** One reading of a book: a page at a time, the narrator stopping at each planned word. */
export function Book({ book, plan, hero, gems, waiting, onPause, onFinish }: Props) {
  const [index, setIndex] = useState(0);
  const [lit, setLit] = useState(-1);
  const [paused, setPaused] = useState<number | null>(null);
  const [read, setRead] = useState(false);
  const answered = useRef(new Set<number>());
  const turn = useRef(0);
  const page = book.pages[index]!;
  const words = page.tokens.map((t) => withHero(t.text, hero));
  // The drawing would show the answer, so a page with a stop still open is covered. Worked out in render, so no frame holds the
  // drawing first. `answered` is a ref: it is added to before setPaused, whose render reads it.
  const hasStop = plan.some((p) => p.page === index);
  const covered = hasStop && !answered.current.has(index);

  // Fetched while covered, so the reveal's first frame has it.
  useEffect(() => {
    if (covered) void preloadArt(page.art);
  }, [covered, page.art]);

  /** Reads from word `from`. Stops before the page's planned word until it has been answered. */
  const narrate = useCallback(
    async (from: number) => {
      const mine = ++turn.current;
      const stopAt = plan.find((p) => p.page === index && !answered.current.has(index))?.token;
      const end = stopAt !== undefined && stopAt >= from ? stopAt : words.length;
      setRead(false);
      if (end > from) await say(words.slice(from, end), (i) => mine === turn.current && setLit(from + i), { max: book.id.includes('max') });
      if (mine !== turn.current) return;
      if (end < words.length) {
        performance.mark('reading:word-reached');
        setLit(end);
        setPaused(end);
        return;
      }
      setLit(-1);
      setRead(true);
    },
    [index],
  );

  useEffect(() => {
    void narrate(0);
    return () => {
      turn.current++;
      stop();
    };
  }, [narrate]);

  const next = useCallback(() => {
    if (index + 1 === book.pages.length) return onFinish();
    turn.current++;
    setLit(-1);
    setRead(false);
    setIndex(index + 1);
  }, [index, book, onFinish]);

  useEffect(() => {
    if (!read || paused !== null) return;
    const t = setTimeout(next, AUTO_NEXT_MS);
    return () => clearTimeout(t);
  }, [read, paused, next]);

  if (paused !== null) {
    const token = page.tokens[paused]!;
    return (
      <Pause
        key={`${index}-${paused}`}
        before={words.slice(0, paused)}
        token={token}
        gems={gems}
        waiting={waiting}
        onAnswer={(result, ms) => onPause(token.wordId!, result, ms)}
        onDone={() => {
          answered.current.add(index);
          setPaused(null);
          // The child's word is read: the narrator finishes the sentence.
          void narrate(paused + 1);
        }}
      />
    );
  }
  return (
    <main className="screen page" data-testid="page" data-page={index + 1}>
      <div className="panel page-art">
        {covered ? <ArtCover /> : <Art file={page.art} testId="page-art" className={hasStop ? 'reveal' : undefined} />}
      </div>
      <p className="story panel">
        {words.map((w, i) => (
          <span key={i} className={i === lit ? 'lit' : ''}>
            {w}{' '}
          </span>
        ))}
      </p>
      <div className="row">
        <button type="button" className="button" aria-label={`Read the page again: ${page.tokens.map(wordText).length} words`} onClick={() => void narrate(0)}>
          Again
        </button>
        <button type="button" className="button red primary" aria-label="Next page" disabled={!read} onClick={next}>
          Next ▶
        </button>
      </div>
    </main>
  );
}
