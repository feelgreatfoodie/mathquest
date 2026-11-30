// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Art } from './Art';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The sentence is the page's text: a screen reader hears it alone, with nothing from the drawing.
it('hides the drawing from a screen reader', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => root.render(createElement(Art, { file: 'any.svg' })));
  expect(host.querySelector('.art')!.getAttribute('aria-hidden')).toBe('true');
  await act(async () => root.unmount());
  host.remove();
});
