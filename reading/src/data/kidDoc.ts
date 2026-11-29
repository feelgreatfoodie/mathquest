import { doc, getDoc, getDocFromServer, type Firestore } from 'firebase/firestore';

// The one thing Reading reads from the kid doc: the shared wallet. It never writes it. Math Quest's firestoreRepo is not
// imported here, because it pulls the shop, gifting, vault and map code and every write that goes with them.

export interface KidWallet {
  gems: number;
  hero: string;
  displayName: string;
  /** A grown-up set a picture PIN for this kid, so a remembered tile opens the picture pad. */
  hasPicturePin: boolean;
}

/** The server first, the cached copy when offline (as Math Quest's getKid does). Null when the kid doc is gone. */
export async function getKidWallet(db: Firestore, familyUid: string, kidId: string): Promise<KidWallet | null> {
  const ref = doc(db, 'families', familyUid, 'kids', kidId);
  const snap = await getDocFromServer(ref).catch(() => getDoc(ref));
  if (!snap.exists()) return null;
  const data = snap.data() as { name?: unknown; hasPicturePin?: unknown; game?: { gems?: unknown; hero?: unknown } };
  const gems = data.game?.gems;
  const hero = data.game?.hero;
  return {
    gems: typeof gems === 'number' && Number.isFinite(gems) ? gems : 0,
    hero: typeof hero === 'string' && hero ? hero : 'knight',
    displayName: typeof data.name === 'string' ? data.name : '',
    hasPicturePin: data.hasPicturePin === true,
  };
}
