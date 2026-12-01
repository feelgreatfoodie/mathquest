/** {HERO} in a book becomes the player's name, in the text on screen and in speech. */
export const withHero = (text: string, name: string): string => text.replaceAll('{HERO}', name.trim() || 'Our hero');
