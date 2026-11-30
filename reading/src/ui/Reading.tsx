import { useCallback, useEffect, useRef, useState } from 'react';
import { setMuted as setTonesMuted } from '@mq/ui/early/sounds';
import { setVoicePolicy } from '@mq/ui/early/useSpeech';
import { wordText, type Book as BookData } from '../content/books';
import { setBurstsMuted } from '../audio/bursts';
import { setMuted, stop } from '../audio/narrator';
import type { ReadingRepo } from '../data/readingRepo';
import type { Pause } from '../engine/pauses';
import { COUNT_MAX, GEMS_MAX, addGems, drop, put, take, type Place } from '../session/places';
import type { Play } from '../session/play';
import { Book, type Here } from './Book';
import { Cover } from './Cover';
import { End } from './End';
import { GrownUps } from './GrownUps';
import { Rack } from './Rack';
import { RackButton } from './RackButton';

type View =
  | { name: 'rack' }
  | { name: 'cover'; book: BookData }
  | { name: 'book'; book: BookData; plan: Pause[]; key: number; start?: Place }
  | { name: 'end'; book: BookData; words: string[]; gems: number };

interface Props {
  repo: ReadingRepo;
  play: Play;
  kidId: string;
  wallet: { gems: number; hero: string; displayName: string };
}

/** The app once the kid is in and Reading is on: rack, cover, pages and the end. */
export function Reading({ repo, play, kidId, wallet }: Props) {
  const [view, setView] = useState<View>({ name: 'rack' });
  // The stored total only: it rises by what the server (or the local store) says it added.
  const [gems, setGems] = useState(wallet.gems);
  const [waiting, setWaiting] = useState(() => play.waiting());
  const [reads, setReads] = useState<Record<string, number>>({});
  const [grown, setGrown] = useState(false);
  const [muted, setMute] = useState(false);
  const [earned, setEarned] = useState(0);
  // The words the child tapped in this reading: the end strip lists these, never one the narrator tapped.
  const tapped = useRef<string[]>([]);
  // `leave` runs from a hold timer set in an older render, so all it reads is in refs.
  const inBook = useRef<{ book: BookData; plan: Pause[] } | null>(null);
  const here = useRef<Here | null>(null);
  const added = useRef(0);
  /** The reading whose pays count here: 0 once its book has been left. */
  const readingKey = useRef(0);
  const readings = useRef(0);

  const paidBy = useCallback(
    async (paying: Promise<number>) => {
      setWaiting(play.waiting());
      const added = await paying;
      setGems((g) => g + added);
      setWaiting(play.waiting());
      return added;
    },
    [play],
  );

  // Gems that waited are paid when the connection returns.
  useEffect(() => {
    const retry = () => void paidBy(play.flush());
    retry();
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [play, paidBy]);

  useEffect(() => {
    if (view.name === 'rack') void repo.loadState(kidId).then((s) => setReads(s.reads), () => undefined);
  }, [view.name, repo, kidId]);

  const toggleMute = () => {
    const next = !muted;
    setMute(next);
    setMuted(next);
    setBurstsMuted(next);
    setTonesMuted(next);
    setVoicePolicy({ muted: next, locked: false });
    if (next) stop();
  };

  /** Reads a book from page 1 with a new plan, or from `place` with its own. */
  const start = (book: BookData, place?: Place | null) => {
    const plan = place?.plan ?? play.plan(book);
    const key = ++readings.current;
    readingKey.current = key;
    inBook.current = { book, plan };
    here.current = null;
    added.current = place?.gems ?? 0;
    setEarned(added.current);
    tapped.current = [...(place?.words ?? [])];
    setView({ name: 'book', book, plan, key, start: place ?? undefined });
  };

  /** The Rack button: the place is kept and the book closes. No chest, no read count, no outcome. */
  const leave = () => {
    const open = inBook.current;
    const at = here.current;
    if (!open || !at) return;
    const { pause } = at;
    const done = pause?.phase === 'done';
    const touched = pause && !done && (pause.wrong > 0 || pause.hints > 0);
    put(kidId, open.book.id, {
      page: at.page,
      plan: open.plan,
      answered: done ? [...new Set([...at.answered, at.page])] : at.answered,
      words: [...tapped.current],
      gems: Math.min(GEMS_MAX, added.current),
      pause: touched ? { wrong: Math.min(COUNT_MAX, pause.wrong), hints: Math.min(COUNT_MAX, pause.hints), unpromptedError: pause.unpromptedError } : null,
    });
    inBook.current = null;
    readingKey.current = 0;
    stop();
    setView({ name: 'rack' });
  };

  const finish = async (book: BookData) => {
    inBook.current = null;
    // Before the chest is paid: a finished book has no place.
    drop(kidId, book.id);
    const words = [...tapped.current];
    setView({ name: 'end', book, words, gems: 0 });
    const chest = await paidBy(play.finish(book.id));
    setView((v) => (v.name === 'end' ? { ...v, gems: chest } : v));
  };

  return (
    <>
      <button type="button" className="mute" aria-pressed={muted} aria-label={muted ? 'Sound off. Turn sound on' : 'Sound on. Turn sound off'} onClick={toggleMute}>
        {/* A music note: the speaker is the title reader's. */}
        <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M9 17V5l10-2v12" fill="none" />
          <circle cx="6.5" cy="17.5" r="2.5" />
          <circle cx="16.5" cy="15.5" r="2.5" />
          {muted ? <path d="M3 3l18 18" strokeWidth="3" /> : null}
        </svg>
      </button>
      {view.name === 'rack' ? (
        <Rack {...wallet} gems={gems} waiting={waiting} reads={reads} onBook={(book) => setView({ name: 'cover', book })} onGrownUps={() => setGrown(true)} />
      ) : view.name === 'cover' ? (
        <Cover book={view.book} onRead={() => start(view.book, take(kidId, view.book.id))} onRack={() => setView({ name: 'rack' })} />
      ) : view.name === 'book' ? (
        <Book
          key={view.key}
          book={view.book}
          plan={view.plan}
          hero={wallet.displayName}
          gems={gems}
          waiting={waiting}
          start={view.start}
          onHere={(at) => (here.current = at)}
          onPause={(wordId, result, ms) => {
            if (result.outcome !== 'noTap') {
              const token = view.book.pages.flatMap((p) => p.tokens).find((t) => t.wordId === wordId)!;
              tapped.current.push(wordText(token).toLowerCase());
            }
            return paidBy(play.pause(view.book.id, wordId, result, ms)).then((n) => {
              if (readingKey.current !== view.key) return addGems(kidId, view.book.id, n);
              added.current += n;
              setEarned(added.current);
            });
          }}
          onFinish={() => void finish(view.book)}
        />
      ) : (
        <End gems={view.gems + earned} words={view.words} hero={wallet.hero} onAgain={() => start(view.book)} onRack={() => setView({ name: 'rack' })} />
      )}
      {/* Outside Book, with no key: a page turn or a pause never remounts it, so a hold goes on through both. */}
      {view.name === 'book' ? <RackButton onHold={leave} /> : null}
      {grown ? <GrownUps repo={repo} kidId={kidId} onClose={() => setGrown(false)} /> : null}
    </>
  );
}
