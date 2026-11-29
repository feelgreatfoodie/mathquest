import { useEffect } from 'react';
import type { Book } from '../content/books';
import { say, stop } from '../audio/narrator';
import { Art } from './Art';

/** The issue's cover art with its title, as on the rack and the cover screen. */
export function CoverArt({ book }: { book: Book }) {
  return (
    <span className="cover-art">
      <span className="cover-title">{book.title}</span>
      <Art file={book.cover.art} />
    </span>
  );
}

export function Cover({ book, onRead, onRack }: { book: Book; onRead: () => void; onRack: () => void }) {
  useEffect(() => {
    void say(book.cover.villainLine.split(' '));
    return stop;
  }, [book]);
  return (
    <main className="screen cover" data-testid="cover">
      <div className="panel big-cover">
        <CoverArt book={book} />
      </div>
      <p className="panel villain">{book.cover.villainLine}</p>
      <div className="row">
        <button type="button" className="button" onClick={onRack}>
          Rack
        </button>
        <button type="button" className="button red primary" onClick={onRead}>
          Read!
        </button>
      </div>
    </main>
  );
}
