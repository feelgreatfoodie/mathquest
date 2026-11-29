import book01 from './books/01-rex-can-hop.json';
import book02 from './books/02-max-can-kick.json';
import book09 from './books/09-hop-kip-hop.json';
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

export const BOOKS = [book01, book02, book09] as unknown as Book[];
export const PICTURES = pictureList as unknown as Record<string, Picture>;

/** The word a token shows, without its marks. */
export const wordText = (t: Token): string => t.text.replace(/[^\p{L}{}]/gu, '');
/** The word a wordId stands for. */
export const idWord = (wordId: string): string => wordId.slice(2);
