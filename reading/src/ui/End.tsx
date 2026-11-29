import { useEffect, useState } from 'react';
import { Sprite, UiIcon } from '@mq/ui/sprites';
import { burst } from '../audio/bursts';
import { say, stop } from '../audio/narrator';
import { Max } from './Max';

/** "Issue saved!": the chest, the gems this reading added, and the words the child read. */
export function End({ gems, words, hero, onAgain, onRack }: { gems: number; words: string[]; hero: string; onAgain: () => void; onRack: () => void }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    burst('chest');
    void say(['Issue', 'saved!']);
    return stop;
  }, []);
  useEffect(() => {
    if (shown >= gems) return;
    const t = setTimeout(() => setShown((n) => n + 1), 120);
    return () => clearTimeout(t);
  }, [shown, gems]);
  return (
    <main className="screen end center" data-testid="end">
      <h1 className="logo">Issue saved!</h1>
      <div className="panel chest">
        <UiIcon name="chest" size={96} />
        <span className="chest-gems" data-testid="end-gems">
          +{shown} <UiIcon name="gem" size={34} />
        </span>
      </div>
      <div className="cheer">
        <Max className="max-end" />
        <Sprite name={hero} size={96} />
      </div>
      {words.length ? (
        <div className="panel strip" data-testid="word-strip">
          <strong>I read it!</strong>
          {words.map((w, i) => (
            <span key={i} className="chip">{w}</span>
          ))}
        </div>
      ) : null}
      <div className="row">
        <button type="button" className="button" onClick={onAgain}>
          Read again
        </button>
        <button type="button" className="button red primary" onClick={onRack}>
          Rack
        </button>
      </div>
    </main>
  );
}
