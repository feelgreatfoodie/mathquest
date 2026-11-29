import { doc, getDocFromServer, type Firestore } from 'firebase/firestore';
import { VersionGuard } from '@mq/data/versionGate';

/** Reading's version gate reads config/reading, so a Math Quest release never gates Reading. No doc means no gate. */
export function readingGuard(db: Firestore): VersionGuard {
  return new VersionGuard(db, {
    read: async () => {
      const snap = await getDocFromServer(doc(db, 'config', 'reading'));
      return snap.data()?.minVersion;
    },
  });
}
