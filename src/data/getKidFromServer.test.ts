import { beforeEach, describe, expect, it, vi } from 'vitest';

// The resume refresh reads the server or nothing (plan D1). The SDK is mocked; made-up ids.
const fs = vi.hoisted(() => ({ getDoc: vi.fn(), getDocFromServer: vi.fn(), doc: vi.fn((..._a: unknown[]) => 'ref'), collection: vi.fn(() => 'col') }));
vi.mock('firebase/firestore', async (original) => ({ ...(await original<object>()), ...fs }));

import { FirestoreRepo } from './firestoreRepo';

beforeEach(() => {
  fs.getDoc.mockReset();
  fs.getDocFromServer.mockReset();
});

describe('getKidFromServer', () => {
  it('returns the server’s copy', async () => {
    fs.getDocFromServer.mockResolvedValue({ exists: () => true, data: () => ({ id: 'kid-kip', name: 'Kip', settings: {}, game: { gems: 44 } }) });
    expect((await new FirestoreRepo({} as never, 'fam-1').getKidFromServer('kid-kip'))?.game.gems).toBe(44);
    expect(fs.getDoc).not.toHaveBeenCalled();
  });

  it('fails when the server read fails, and never reads the cache', async () => {
    fs.getDocFromServer.mockRejectedValue(new Error('offline'));
    await expect(new FirestoreRepo({} as never, 'fam-1').getKidFromServer('kid-kip')).rejects.toThrow('offline');
    expect(fs.getDoc).not.toHaveBeenCalled();
  });
});
