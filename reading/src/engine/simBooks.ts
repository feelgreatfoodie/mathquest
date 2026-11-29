import type { PausePage } from './pauses';

// STAND-INS: 17 words taken from the supplied sentences of books 1, 2 and 9, page by page, for the climb simulation. The
// real list of pausable words is set by Flynn's word-to-picture review in R1b-2; rerun the simulation on it then.
const book = (...pages: string[]): PausePage[] =>
  pages.map((words) => ({ tokens: words.split(' ').filter(Boolean).map((w) => ({ wordId: `w-${w}`, pausable: true })) }));

export const BOOKS: Record<string, PausePage[]> = {
  '01-rex-can-hop': book('', 'big', 'run', 'hop', 'sat log', 'nap'),
  '02-max-can-kick': book('pup', 'run', 'kick', 'kick kick', 'net', 'hug'),
  '09-hop-kip-hop': book('fox', 'hop box', 'red gem', 'bad bat', 'hop hop', 'ten gem'),
};
