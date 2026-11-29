import { useCallback, useEffect, useState } from 'react';
import { setVoicePolicy } from '@mq/ui/early/useSpeech';
import { UiIcon } from '@mq/ui/sprites';
import { wordText, type Book as BookData } from '../content/books';
import { setBurstsMuted } from '../audio/bursts';
import { setMuted, stop } from '../audio/narrator';
import type { ReadingRepo } from '../data/readingRepo';
import type { Pause } from '../engine/pauses';
import type { Play } from '../session/play';
import { Book } from './Book';
import { Cover } from './Cover';
import { End } from './End';
import { GrownUps } from './GrownUps';
import { Rack } from './Rack';

type View =
  | { name: 'rack' }
  | { name: 'cover'; book: BookData }
  | { name: 'book'; book: BookData; plan: Pause[]; key: number }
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
    setVoicePolicy({ muted: next, locked: false });
    if (next) stop();
  };

  const start = (book: BookData) => {
    setEarned(0);
    setView({ name: 'book', book, plan: play.plan(book), key: Date.now() });
  };

  const finish = async (book: BookData, plan: Pause[]) => {
    const words = plan.map((p) => wordText(book.pages[p.page]!.tokens[p.token]!).toLowerCase());
    setView({ name: 'end', book, words, gems: 0 });
    const chest = await paidBy(play.finish(book.id));
    setView((v) => (v.name === 'end' ? { ...v, gems: chest } : v));
  };

  return (
    <>
      <button type="button" className="mute" aria-pressed={muted} aria-label={muted ? 'Sound off. Turn sound on' : 'Sound on. Turn sound off'} onClick={toggleMute}>
        <UiIcon name="speaker" size={26} />
        {muted ? <span aria-hidden="true">off</span> : null}
      </button>
      {view.name === 'rack' ? (
        <Rack {...wallet} gems={gems} waiting={waiting} reads={reads} onBook={(book) => setView({ name: 'cover', book })} onGrownUps={() => setGrown(true)} />
      ) : view.name === 'cover' ? (
        <Cover book={view.book} onRead={() => start(view.book)} onRack={() => setView({ name: 'rack' })} />
      ) : view.name === 'book' ? (
        <Book
          key={view.key}
          book={view.book}
          plan={view.plan}
          hero={wallet.displayName}
          stepOf={play.stepOf}
          onPause={(wordId, result, ms) => void paidBy(play.pause(view.book.id, wordId, result, ms)).then((n) => setEarned((e) => e + n))}
          onFinish={() => void finish(view.book, view.plan)}
        />
      ) : (
        <End gems={view.gems + earned} words={view.words} hero={wallet.hero} onAgain={() => start(view.book)} onRack={() => setView({ name: 'rack' })} />
      )}
      {grown ? <GrownUps repo={repo} kidId={kidId} onClose={() => setGrown(false)} /> : null}
    </>
  );
}
