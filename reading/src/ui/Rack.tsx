import { Sprite, UiIcon } from '@mq/ui/sprites';
import { unlockSpeech } from '@mq/ui/early/useSpeech';
import { BOOKS, type Book } from '../content/books';
import { say } from '../audio/narrator';
import { CoverArt } from './Cover';
import { GrownUpLock } from './GrownUpLock';
import { Max } from './Max';

const SLOTS = 10;
/** Books 1, 2 and 9 sit in their issue's slot. The others sleep until R1c. */
const slotOf = (b: Book) => Number(b.id.slice(0, 2)) - 1;

interface Props {
  hero: string;
  displayName: string;
  gems: number;
  waiting: number;
  reads: Record<string, number>;
  onBook: (book: Book) => void;
  onGrownUps: () => void;
}

/** The comic rack: 10 issues, the shared gem count (with any gems still waiting), and Max beside the kid's hero. */
export function Rack({ hero, displayName, gems, waiting, reads, onBook, onGrownUps }: Props) {
  return (
    <main className="screen rack" data-testid="rack">
      <header className="rack-head">
        <h1 className="logo">Reading Quest</h1>
        <button
          type="button"
          className="button round small"
          aria-label="Read the titles to me"
          onClick={() => {
            unlockSpeech();
            void say(BOOKS.flatMap((b) => b.title.split(' ')));
          }}
        >
          <UiIcon name="speaker" size={32} />
        </button>
        <div className="wallet">
          {waiting > 0 ? <span className="waiting" data-testid="waiting">+{waiting} waiting</span> : null}
          <div className="panel gems" data-testid="gems" aria-label={`${gems} gems`}>
            <UiIcon name="gem" size={34} />
            <span>{gems}</span>
          </div>
        </div>
      </header>
      <div className="rack-body">
        <aside className="panel team">
          <Max className="max-rack" />
          <div className="hero-panel" data-testid="hero" data-hero={hero}>
            <Sprite name={hero} size={96} />
          </div>
          <p className="team-name">Max + {displayName}</p>
        </aside>
        <ol className="slots" aria-label="Comic books">
          {Array.from({ length: SLOTS }, (_, i) => {
            const book = BOOKS.find((b) => slotOf(b) === i);
            const times = book ? (reads[book.id] ?? 0) : 0;
            return (
              <li key={i} className={`slot ${book ? 'has-book' : ''}`} data-testid="slot" {...(book ? {} : { 'aria-label': `Book ${i + 1}, asleep` })}>
                <span className="slot-num">#{i + 1}</span>
                {book ? (
                  <button
                    type="button"
                    className="book primary"
                    data-testid={`book-${book.id}`}
                    aria-label={book.title}
                    onClick={() => {
                      unlockSpeech();
                      onBook(book);
                    }}
                  >
                    <CoverArt book={book} />
                    {times ? <span className="saved" data-testid="saved">Saved! ×{times}</span> : null}
                  </button>
                ) : (
                  <span className="zzz">Zzz</span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
      <footer className="rack-foot">
        <GrownUpLock onOpen={onGrownUps} />
      </footer>
    </main>
  );
}
