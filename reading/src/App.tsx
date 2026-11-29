import { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { dataMode, fetchPasscodeKind, fetchSigninMode, getFirebase, kidClaims, kidOpenedByPad, signInKid, signOutParent } from '@mq/firebase';
import { forgetTiles, readTiles, rememberTile, type PasscodeKind } from '@mq/data/deviceTiles';
import { applyPilotParam, signin2Active } from '@mq/data/signin2';
import type { VersionGuard } from '@mq/data/versionGate';
import { accessOnServer, readingIsOn } from './data/access';
import { readingGuard } from './data/guard';
import { getKidWallet, type KidWallet } from './data/kidDoc';
import { FirestoreReadingRepo, LocalReadingRepo, type ReadingRepo } from './data/readingRepo';
import { createPlay, type Play } from './session/play';
import { forgetTileKinds, rememberTileKind } from './data/tileKinds';
import { Locked } from './ui/Locked';
import { Reading } from './ui/Reading';
import { SignIn } from './ui/SignIn';
import { MQ_TEXT } from './ui/mqText';
import { Problem, Loading, UpdateNotice } from './ui/Notices';

type Reader = { name: 'rack'; wallet: KidWallet; kidId: string; repo: ReadingRepo; play: Play; stillOn: () => Promise<boolean> };
type Screen = { name: 'boot' } | { name: 'signin' } | { name: 'locked' } | Reader | { name: 'problem' };

/** The pad's sign-in in progress, kept until the kid doc gives its tile the hero and the pad kind. `remember` is false in school mode. */
let pending: { who: string; remember: Promise<boolean> } | null = null;

/** Local mode has no sign-in and no kid doc: this made-up player stands in, with the gems kept on this device. */
const LOCAL_KID = { id: 'local-kid', hero: 'knight', displayName: 'Pip' };
/** Local mode's off switch, for the browser tests. */
const localOn = () => localStorage.getItem(`reading:v1:${LOCAL_KID.id}:access`) !== 'off';

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'boot' });
  const [guard, setGuard] = useState<VersionGuard | null>(null);
  const [stale, setStale] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  // config/app.signin2, as the signinMode callable answers it. null = not asked yet, and no pad or tile shows until it is.
  const [signin2, setSignin2] = useState<boolean | null>(null);

  // Math Quest's read of the switch (src/App.tsx): once, when signed out, with 2.5 s before the legacy screen.
  const signedOut = screen.name === 'signin';
  useEffect(() => {
    if (!signedOut || signin2 !== null) return;
    let live = true;
    applyPilotParam(location.search);
    const give = (on: boolean) => {
      if (live) setSignin2(on);
    };
    void Promise.race([fetchSigninMode(), new Promise<never>((_, no) => setTimeout(() => no(new Error('slow')), 2500))]).then(
      (mode) => give(signin2Active(mode)),
      () => give(false),
    );
    return () => {
      live = false;
    };
  }, [signedOut, signin2]);

  useEffect(() => {
    if (dataMode !== 'firestore') {
      // The dev server only (npm run dev:reading and the browser tests). A built bundle in local mode shows the problem notice.
      if (import.meta.env.DEV) {
        const { id, hero, displayName } = LOCAL_KID;
        const repo = new LocalReadingRepo();
        if (!localOn()) setScreen({ name: 'locked' });
        else void createPlay(repo, id).then((play) => setScreen({ name: 'rack', wallet: { gems: repo.gems(id), hero, displayName, hasPicturePin: false }, kidId: id, repo, play, stillOn: async () => localOn() }));
      } else setScreen({ name: 'problem' });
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
        // A hero picture and what was typed, never a display name from the kid doc. deviceTiles drops text that is not
        // username-shaped. The pad kind is the kid doc's hasPicturePin, as Math Quest's faces take it.
        if (typed && (await typed.remember)) {
          const kind: PasscodeKind = wallet.hasPicturePin ? 'pictures' : 'digits';
          rememberTile({ username: typed.who, hero: wallet.hero, color: 'blue', kind });
          rememberTileKind(typed.who, kind);
        }
        if (mine !== turn) return;
        setGuard(readingGuard(db));
        if (!on) {
          setScreen({ name: 'locked' });
          return;
        }
        const { familyUid, kidId } = claims;
        const repo = new FirestoreReadingRepo(db, familyUid);
        const play = await createPlay(repo, kidId, { accessOn: () => accessOnServer(db, familyUid, kidId), onOff: () => {
          if (mine === turn) setScreen({ name: 'locked' });
        } });
        if (mine !== turn) return;
        setScreen({ name: 'rack', wallet, kidId, repo, play, stillOn: () => readingIsOn(db, familyUid, kidId) });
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

  // Back to the front, reading/access is read again (plan D3): off locks Reading and closes any open book. The server is
  // what stops the gems; this makes the screen agree sooner.
  const reader = screen.name === 'rack' ? screen : null;
  useEffect(() => {
    if (!reader) return;
    const onChange = () => {
      if (document.visibilityState !== 'visible') return reader.play.hidden();
      reader.play.shown();
      void reader.stillOn().then((on) => {
        if (!on) setScreen({ name: 'locked' });
      });
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, [reader]);

  if (stale) return <UpdateNotice />;
  if (screen.name === 'boot' || (screen.name === 'signin' && signin2 === null)) return <Loading />;
  if (screen.name === 'problem') return <Problem />;
  if (screen.name === 'locked') return <Locked />;
  if (screen.name === 'rack') return <Reading repo={screen.repo} play={screen.play} kidId={screen.kidId} wallet={screen.wallet} />;
  return (
    <SignIn
      signin2={signin2 === true}
      tiles={readTiles()}
      error={pinError}
      onClearError={() => setPinError(null)}
      kindOf={fetchPasscodeKind}
      onSubmit={(who, code) => {
        setPinError(null);
        // Legacy sends the typed first name as `name`, as Math Quest's Landing does. signin2 sends a username.
        const call = signin2 ? signInKid(who, code, 'username') : signInKid(who, code);
        // Set before the auth listener finishes its reads: it waits on `remember`.
        pending = { who, remember: call.then((r) => r.remember, () => false) };
        return call.then(
          () => true,
          (e: { message?: string; code?: string }) => {
            pending = null;
            // A grown-up forgot this device: no tile on it may stay.
            if (e.code === 'functions/failed-precondition') {
              forgetTiles();
              forgetTileKinds();
            }
            setPinError(e.message ?? (signin2 ? MQ_TEXT.usernameMismatch : MQ_TEXT.nameMismatch));
            return false;
          },
        );
      }}
    />
  );
}
