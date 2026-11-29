// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { READING_DEFAULT_CAPS, type Repo } from '../data/repo';
import { DEFAULT_CAPS } from '../../reading/src/engine/constants';
import { DEFAULT_GAME, DEFAULT_SETTINGS, type Kid } from '../engine/models';
import { ReadingPanel } from './ReadingPanel';

// The Reading switch and daily caps in a player's Grown-ups tab (plan D11). Made-up fixtures.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KID: Kid = { id: 'kid-kip', name: 'Kip', createdAt: 1, settings: { ...DEFAULT_SETTINGS }, game: { ...DEFAULT_GAME } };
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

async function mount(over: Partial<Repo> = {}) {
  const repo = {
    mode: 'firestore',
    getReading: vi.fn(async () => ({ on: false, fullRate: 60, halfRate: 100 })),
    setReadingAccess: vi.fn(async () => undefined),
    setReadingCaps: vi.fn(async () => undefined),
    ...over,
  } as unknown as Repo;
  const host = document.createElement('div');
  document.body.appendChild(host);
  await act(async () => createRoot(host).render(createElement(ReadingPanel, { repo, kid: KID })));
  await flush();
  const box = () => host.querySelector<HTMLInputElement>('[data-testid="reading-on"]')!;
  const field = (id: string) => host.querySelector<HTMLInputElement>(`[data-testid="${id}"]`)!;
  const type = (id: string, value: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(id), value);
      field(id).dispatchEvent(new Event('input', { bubbles: true }));
    });
  const save = () => host.querySelector<HTMLButtonElement>('[data-testid="reading-save-caps"]')!;
  return { repo, host, box, field, type, save };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('ReadingPanel', () => {
  it('shows the stored switch and caps, off by default, and writes nothing on open', async () => {
    const m = await mount();
    expect(m.box().checked).toBe(false);
    expect([m.field('reading-full').value, m.field('reading-half').value]).toEqual(['60', '100']);
    expect(m.repo.setReadingAccess).not.toHaveBeenCalled();
    expect(m.repo.setReadingCaps).not.toHaveBeenCalled();
  });

  it('writes the switch when it is flipped', async () => {
    const m = await mount();
    await act(async () => m.box().click());
    await flush();
    expect(m.repo.setReadingAccess).toHaveBeenCalledWith('kid-kip', true);
    expect(m.box().checked).toBe(true);
  });

  it('keeps the switch as stored when the write fails', async () => {
    const m = await mount({ setReadingAccess: vi.fn(async () => Promise.reject(new Error('refused'))) });
    await act(async () => m.box().click());
    await flush();
    expect(m.box().checked).toBe(false);
  });

  it('saves the two caps, and only whole numbers with 1 <= full <= half <= 300', async () => {
    const m = await mount();
    for (const [full, half] of [['0', '20'], ['30', '20'], ['10', '301'], ['1.5', '20'], ['', '20']]) {
      m.type('reading-full', full!);
      m.type('reading-half', half!);
      expect(m.save().disabled, `${full} ${half}`).toBe(true);
    }
    m.type('reading-full', '10');
    m.type('reading-half', '20');
    await act(async () => m.save().click());
    expect(m.repo.setReadingCaps).toHaveBeenCalledWith('kid-kip', { fullRate: 10, halfRate: 20 });
  });

  it('offers no switch when the stored one cannot be read', async () => {
    const m = await mount({ getReading: vi.fn(async () => Promise.reject(new Error('offline'))) });
    expect(m.box()).toBeNull();
    expect(m.host.textContent).toContain('Could not load');
  });

  it('is not shown in offline mode, which has no switch', async () => {
    const m = await mount({ mode: 'local' } as Partial<Repo>);
    expect(m.host.textContent).toBe('');
  });

  it('shows the caps Reading uses with no settings doc', () => {
    expect(READING_DEFAULT_CAPS).toEqual(DEFAULT_CAPS);
    expect(READING_DEFAULT_CAPS).toEqual({ fullRate: 15, halfRate: 30 });
  });
});
