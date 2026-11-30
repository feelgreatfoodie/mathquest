import book01 from './books/01-rex-can-hop.json';
import book02 from './books/02-max-can-kick.json';
import book03 from './books/03-zip-the-bot.json';
import book04 from './books/04-the-big-red-bus.json';
import book05 from './books/05-pip-the-pawn.json';
import book06 from './books/06-ted-the-ghost.json';
import book07 from './books/07-the-big-jam.json';
import book08 from './books/08-up-the-hill.json';
import book09 from './books/09-hop-kip-hop.json';
import book10 from './books/10-is-tom-in-the-box.json';
import pictureList from './pictures.json';

// PDR 4.3.
export interface Token {
  text: string;
  wordId?: string;
  pausable?: boolean;
  distractors?: [string, string];
}
export interface Page {
  art: string;
  tokens: Token[];
}
export interface Book {
  id: string;
  title: string;
  stage: 0;
  cover: { art: string; villainLine: string };
  pages: Page[];
}
export type Picture = { kind: 'emoji'; value: string } | { kind: 'svg'; file: string };

export const BOOKS = [book01, book02, book03, book04, book05, book06, book07, book08, book09, book10] as unknown as Book[];
export const PICTURES = pictureList as unknown as Record<string, Picture>;

/** The word a token shows, without its marks. */
export const wordText = (t: Token): string => t.text.replace(/[^\p{L}{}]/gu, '');
/** The word a wordId stands for. */
export const idWord = (wordId: string): string => wordId.slice(2);
