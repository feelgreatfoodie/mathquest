import { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { dataMode, getFirebase, kidClaims, kidOpenedByPad, signInKid, signOutParent } from '@mq/firebase';
import { forgetTiles, readTiles, rememberTile } from '@mq/data/deviceTiles';
import type { VersionGuard } from '@mq/data/versionGate';
import { readingIsOn } from './data/access';
import { readingGuard } from './data/guard';
import { getKidWallet, type KidWallet } from './data/kidDoc';
import { Locked } from './ui/Locked';
import { Rack } from './ui/Rack';
import { SignIn } from './ui/SignIn';
import { Problem, Loading, UpdateNotice } from './ui/Notices';

type Screen = { name: 'boot' } | { name: 'signin' } | { name: 'locked' } | { name: 'rack'; wallet: KidWallet } | { name: 'problem' };

/** The pad's sign-in in progress, kept until the wallet gives the hero for its tile. `remember` is false in school mode. */
let pending: { username: string; remember: Promise<boolean> } | null = null;

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'boot' });
  const [guard, setGuard] = useState<VersionGuard | null>(null);
  const [stale, setStale] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  useEffect(() => {
    if (dataMode !== 'firestore') {
      setScreen({ name: 'problem' });
      return;
    }
    const { auth, db } = getFirebase();
    let turn = 0;
    return onAuthStateChanged(auth, (user) => {
      const mine = ++turn;
      if (!user) {
        setGuard(null);
        setScreen({ name: 'signin' });
        return;
      }
      void (async () => {
        const claims = await kidClaims();
        // Math Quest's rule: the PIN is required on every app open. A session restored from storage never opened this page's
        // pad, and Reading has no grown-up sign-in, so both are signed out.
        if (!claims || !kidOpenedByPad()) {
          await signOutParent();
          return;
        }
        setScreen({ name: 'boot' });
        const [on, wallet] = await Promise.all([readingIsOn(db, claims.familyUid, claims.kidId), getKidWallet(db, claims.familyUid, claims.kidId)]);
        if (mine !== turn) return;
        if (!wallet) {
          await signOutParent();
          return;
        }
        const typed = pending;
        pending = null;
        // A hero picture and the username, never a display name. deviceTiles drops a typed name that is not username-shaped.
        if (typed && (await typed.remember)) rememberTile({ username: typed.username, hero: wallet.hero, color: 'blue', kind: 'pictures' });
        if (mine !== turn) return;
        setGuard(readingGuard(db));
        setScreen(on ? { name: 'rack', wallet } : { name: 'locked' });
      })().catch(() => {
        if (mine === turn) setScreen({ name: 'problem' });
      });
    });
  }, []);

  // Behind config/reading.minVersion: the update notice replaces the app. Checked after sign-in and on every return to front.
  useEffect(() => {
    if (!guard) return;
    const sync = () => setStale(guard.stale);
    const off = guard.subscribe(sync);
    const check = () => {
      if (document.visibilityState === 'visible') void guard.refresh().then(sync);
    };
    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      off();
      document.removeEventListener('visibilitychange', check);
    };
  }, [guard]);

  if (stale) return <UpdateNotice />;
  if (screen.name === 'boot') return <Loading />;
  if (screen.name === 'problem') return <Problem />;
  if (screen.name === 'locked') return <Locked />;
  if (screen.name === 'rack') return <Rack wallet={screen.wallet} />;
  return (
    <SignIn
      tiles={readTiles()}
      error={pinError}
      onClearError={() => setPinError(null)}
      onSubmit={(username, code) => {
        setPinError(null);
        const call = signInKid(username, code, 'username');
        // Set before the auth listener finishes its reads: it waits on `remember`.
        pending = { username, remember: call.then((r) => r.remember, () => false) };
        return call.then(
          () => true,
          (e: { message?: string; code?: string }) => {
            pending = null;
            // A grown-up forgot this device: no tile on it may stay.
            if (e.code === 'functions/failed-precondition') forgetTiles();
            setPinError(e.message ?? "That username and passcode didn't match.");
            return false;
          },
        );
      }}
    />
  );
}
