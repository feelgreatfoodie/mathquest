import { doc, getDoc, getDocFromServer, type Firestore } from 'firebase/firestore';

/**
 * Reading's off switch: families/{uid}/kids/{kidId}/reading/access = { on, at }. Anything but `on: true`, a missing doc or
 * a read that fails is off.
 */
export async function readingIsOn(db: Firestore, familyUid: string, kidId: string): Promise<boolean> {
  const ref = doc(db, 'families', familyUid, 'kids', kidId, 'reading', 'access');
  try {
    const snap = await getDocFromServer(ref).catch(() => getDoc(ref));
    return snap.data()?.on === true;
  } catch {
    return false;
  }
}

/** The switch as the server has it now, with no cached copy (plan D3). Rejects when the server cannot be read. */
export async function accessOnServer(db: Firestore, familyUid: string, kidId: string): Promise<boolean> {
  const snap = await getDocFromServer(doc(db, 'families', familyUid, 'kids', kidId, 'reading', 'access'));
  return snap.data()?.on === true;
}
