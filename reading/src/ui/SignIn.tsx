import { useState } from 'react';
import { Sprite } from '@mq/ui/sprites';
import { PinPad } from '@mq/ui/PinPad';
import { PicturePad } from '@mq/ui/early/PicturePad';
import type { DeviceTile, PasscodeKind } from '@mq/data/deviceTiles';
import { tileKind } from '../data/tileKinds';
import { Max } from './Max';
import { MQ_TEXT } from './mqText';

// Math Quest's kid sign-in rule in Reading's styling. config/app.signin2 off (legacy): a typed first name always gets the
// digit keypad, and only a remembered player known to have a picture PIN gets the picture pad. signin2 on: the server's
// passcodeKind picks the pad for a username. A digit pad never falls back to pictures. No name shows before sign-in.

const USERNAME_OK = /^[A-Za-z0-9_]{3,20}$/;

interface Props {
  signin2: boolean;
  tiles: readonly DeviceTile[];
  error: string | null;
  onClearError: () => void;
  /** signin2 only: which pad this username types on. Rejects when the server cannot be reached. */
  kindOf: (username: string) => Promise<PasscodeKind>;
  /** Resolve to false when the passcode was refused, so the slots shake and clear. */
  onSubmit: (who: string, code: string) => Promise<boolean>;
}

export function SignIn({ signin2, tiles, error, onClearError, kindOf, onSubmit }: Props) {
  const [pad, setPad] = useState<{ who: string; kind: PasscodeKind } | null>(null);
  const [typed, setTyped] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = (who: string, kind: PasscodeKind) => {
    onClearError();
    setNote(null);
    setPad({ who, kind });
  };
  const back = () => {
    onClearError();
    setPad(null);
  };
  /** A failed kind read keeps the screen as it was, with a plain line. */
  const ask = async (username: string) => {
    setBusy(true);
    setNote(null);
    try {
      open(username, await kindOf(username));
    } catch (e) {
      const code = (e as { code?: string }).code;
      setNote(code === 'functions/resource-exhausted' ? (e as Error).message : MQ_TEXT.unreachable);
    } finally {
      setBusy(false);
    }
  };

  if (pad) {
    return (
      <main className="screen center" data-testid="signin-pad" data-kind={pad.kind}>
        <div className="panel pad-panel">
          {pad.kind === 'pictures' ? (
            <>
              <PicturePad onComplete={(code) => onSubmit(pad.who, code)} onCancel={back} />
              {error ? <p className="error" role="alert">{error}</p> : null}
            </>
          ) : (
            <PinPad
              embedded
              title={signin2 ? MQ_TEXT.passcodeTitle : MQ_TEXT.whoTitle}
              subtitle={signin2 ? MQ_TEXT.typePasscode : MQ_TEXT.typePin}
              error={error}
              onCancel={back}
              onComplete={(pin) => onSubmit(pad.who, pin)}
            />
          )}
        </div>
      </main>
    );
  }
  const who = typed.trim();
  const ok = signin2 ? USERNAME_OK.test(who) : who !== '';
  return (
    <main className="screen center" data-testid="signin">
      <h1 className="logo">Reading Quest</h1>
      <Max className="max-signin" />
      {tiles.length > 0 ? (
        <div className="tile-row" role="group" aria-label="Players on this device">
          {tiles.map((t, i) => (
            <button
              key={t.username}
              type="button"
              className="panel tile"
              data-testid="tile"
              aria-label={`Player ${i + 1}, the ${t.hero}`}
              disabled={busy}
              onClick={() => (signin2 ? void ask(t.username) : open(t.username, tileKind(t.username)))}
            >
              <Sprite name={t.hero} size={88} />
            </button>
          ))}
        </div>
      ) : null}
      <form
        className="panel name-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ok || busy) return;
          if (signin2) void ask(who.toLowerCase());
          else open(who, 'digits');
        }}
      >
        <label htmlFor="who">{signin2 ? MQ_TEXT.yourUsername : MQ_TEXT.firstName}</label>
        <div className="name-row">
          <input
            id="who"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setNote(null);
            }}
            maxLength={20}
            autoComplete="off"
            autoCapitalize={signin2 ? 'none' : 'words'}
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
          />
          <button type="submit" className="button red" disabled={!ok || busy}>
            {busy ? MQ_TEXT.checking : 'Next'}
          </button>
        </div>
      </form>
      {note ?? error ? <p className="error" role="alert">{note ?? error}</p> : null}
    </main>
  );
}
