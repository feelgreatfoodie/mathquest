import { describe, expect, it } from 'vitest';
import { withHero } from './hero';

describe('{HERO}', () => {
  it('becomes the player’s name in text and speech, or Our hero with no name', () => {
    expect(withHero('{HERO} can hop, {HERO}!', 'Pip')).toBe('Pip can hop, Pip!');
    expect(withHero('Go, {HERO}.', '  ')).toBe('Go, Our hero.');
    expect(withHero('Rex can hop.', 'Pip')).toBe('Rex can hop.');
  });
});
