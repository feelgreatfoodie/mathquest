// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { App } from './App';

// Local mode (npm run dev:reading, CI): no Firebase, a made-up player and the gems kept on this device (plan D8).
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Reading in local mode', () => {
  it('opens the rack for the fixture player with the local gem count', async () => {
    localStorage.setItem('reading:v1:local-kid:gems', '7');
    const host = document.createElement('div');
    document.body.appendChild(host);
    await act(async () => createRoot(host).render(createElement(App)));
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    expect(host.querySelector('[data-testid="rack"]'), host.textContent ?? '').not.toBeNull();
    expect(host.querySelector('[data-testid="gems"]')!.textContent).toBe('7');
    expect(host.textContent).toContain('Max + Pip');
  });
});
