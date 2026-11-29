import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fs = vi.hoisted(() => ({
  doc: vi.fn((_db: unknown, ...path: string[]) => path.join('/')),
  getDoc: vi.fn(),
  getDocFromServer: vi.fn(),
}));
vi.mock('firebase/firestore', () => fs);

import { getKidWallet } from './kidDoc';

const snap = (data: unknown) => ({ exists: () => data !== undefined, data: () => data });
const KID = { id: 'kid-kip', name: 'Kip', settings: { learner: 'reader' }, inventory: { items: ['w-bow'] }, game: { gems: 42, xp: 900, hero: 'dino' } };

beforeEach(() => {
  fs.getDoc.mockReset();
  fs.getDocFromServer.mockReset();
});

describe('getKidWallet', () => {
  it('reads the kid doc from the server and returns only gems, hero, displayName and hasPicturePin', async () => {
    fs.getDocFromServer.mockResolvedValue(snap(KID));
    expect(await getKidWallet({} as never, 'fam-1', 'kid-kip')).toEqual({ gems: 42, hero: 'dino', displayName: 'Kip', hasPicturePin: false });
    expect(fs.getDocFromServer).toHaveBeenCalledWith('families/fam-1/kids/kid-kip');
    expect(fs.getDoc).not.toHaveBeenCalled();
  });

  it('falls back to the cached copy when the server cannot be reached', async () => {
    fs.getDocFromServer.mockRejectedValue(new Error('offline'));
    fs.getDoc.mockResolvedValue(snap(KID));
    expect(await getKidWallet({} as never, 'fam-1', 'kid-kip')).toEqual({ gems: 42, hero: 'dino', displayName: 'Kip', hasPicturePin: false });
  });

  it('takes hasPicturePin from the doc, true only for true', async () => {
    fs.getDocFromServer.mockResolvedValue(snap({ ...KID, hasPicturePin: true }));
    expect((await getKidWallet({} as never, 'fam-1', 'kid-kip'))?.hasPicturePin).toBe(true);
  });

  it('is null for a missing doc', async () => {
    fs.getDocFromServer.mockResolvedValue(snap(undefined));
    expect(await getKidWallet({} as never, 'fam-1', 'kid-gone')).toBeNull();
  });

  it('reads 0 gems and the knight from a doc without them', async () => {
    fs.getDocFromServer.mockResolvedValue(snap({ name: 'Pip', game: { gems: 'lots' } }));
    expect(await getKidWallet({} as never, 'fam-1', 'kid-pip')).toEqual({ gems: 0, hero: 'knight', displayName: 'Pip', hasPicturePin: false });
  });

  it('imports firebase/firestore and nothing else', () => {
    const src = readFileSync(new URL('./kidDoc.ts', import.meta.url), 'utf8');
    expect([...src.matchAll(/\bfrom\s+'([^']+)'/g)].map((m) => m[1])).toEqual(['firebase/firestore']);
  });
});
