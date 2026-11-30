// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HoldButton } from './HoldButton';

// A short touch says how to use the button. Reading turns the sentence off, so it cannot cut off its narrator.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const spoken: string[] = [];
let cancels = 0;

beforeEach(() => {
  vi.useFakeTimers();
  spoken.length = 0;
  cancels = 0;
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  vi.stubGlobal('speechSynthesis', { speak: (u: { text: string }) => spoken.push(u.text), cancel: () => cancels++, getVoices: () => [] });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function shortTouch(props: Record<string, unknown>) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const held = vi.fn();
  await act(async () => root.render(createElement(HoldButton, { onHold: held, children: 'x', ...props })));
  const button = host.querySelector('button')!;
  for (const type of ['pointerdown', 'pointerup']) await act(async () => void button.dispatchEvent(new MouseEvent(type, { bubbles: true })));
  const label = host.querySelector('.hold-hint')?.getAttribute('aria-label');
  await act(async () => root.unmount());
  host.remove();
  return { label, held: held.mock.calls.length };
}

it('says the house sentence and labels the bubble "Hold to go home" by default, as Math Quest has it', async () => {
  expect(await shortTouch({})).toEqual({ label: 'Hold to go home', held: 0 });
  // The silent unlock, then the sentence.
  expect(spoken).toEqual([' ', 'Hold the house to go home.']);
});

it('with speech null makes no speech call at all, and takes its own bubble label', async () => {
  expect(await shortTouch({ speech: null, hintLabel: 'Hold to go to the rack' })).toEqual({ label: 'Hold to go to the rack', held: 0 });
  expect([spoken, cancels]).toEqual([[], 0]);
});
