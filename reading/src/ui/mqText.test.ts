import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MQ_TEXT } from './mqText';

const src = (path: string) => readFileSync(new URL(`../../../src/${path}`, import.meta.url), 'utf8');
const landing = src('ui/screens/KidScreens.tsx');
const first = src('ui/screens/FirstScreen.tsx');
const app = src('App.tsx');

const FROM: Record<keyof typeof MQ_TEXT, string> = {
  whoTitle: landing,
  firstName: landing,
  nameThenPin: landing,
  typePin: landing,
  yourUsername: first,
  usernameRule: first,
  checking: first,
  unreachable: first,
  passcodeTitle: first,
  typePasscode: first,
  nameMismatch: app,
  usernameMismatch: app,
};

describe('copied Math Quest text', () => {
  it.each(Object.entries(MQ_TEXT))('%s equals the Math Quest source', (key, text) => {
    // Quoted in a string, or the whole text of an element: a shortened or reworded copy matches neither.
    const forms = [`'${text}'`, `"${text}"`, `>${text}<`];
    expect(forms.some((f) => FROM[key as keyof typeof MQ_TEXT].includes(f))).toBe(true);
  });
});
