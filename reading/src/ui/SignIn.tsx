import { useState } from 'react';
import { Sprite } from '@mq/ui/sprites';
import { PicturePad } from '@mq/ui/early/PicturePad';
import type { DeviceTile } from '@mq/data/deviceTiles';
import { Max } from './Max';

// Sign-in: a hero tile this device remembers, or the typed username, then Math Quest's picture pad. The pad's pictures
// and their order come from the shared component, so the same 4 taps make the same PIN. No name shows before sign-in.

/** A username (3 to 20 letters, digits or _) or a name, as the server takes either. */
const TYPED_OK = /^[\p{L}\p{N}_' -]{2,40}$/u;

interface Props {
  tiles: readonly DeviceTile[];
  error: string | null;
  onClearError: () => void;
  /** Resolve to false when the pictures were refused, so the slots shake and clear. */
  onSubmit: (username: string, code: string) => Promise<boolean>;
}

export function SignIn({ tiles, error, onClearError, onSubmit }: Props) {
  const [username, setUsername] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const back = () => {
    onClearError();
    setUsername(null);
  };

  if (username !== null) {
    return (
      <main className="screen center" data-testid="signin-pad">
        <div className="panel pad-panel">
          <PicturePad onComplete={(code) => onSubmit(username, code)} onCancel={back} />
          {error ? <p className="error" role="alert">{error}</p> : null}
        </div>
      </main>
    );
  }
  const name = typed.trim().toLowerCase();
  return (
    <main className="screen center" data-testid="signin">
      <h1 className="logo">Reading Quest</h1>
      <Max className="max-signin" />
      {tiles.length > 0 ? (
        <div className="tile-row" role="group" aria-label="Players on this device">
          {tiles.map((t, i) => (
            <button key={t.username} type="button" className="panel tile" data-testid="tile" aria-label={`Player ${i + 1}, the ${t.hero}`} onClick={() => setUsername(t.username)}>
              <Sprite name={t.hero} size={88} />
            </button>
          ))}
        </div>
      ) : null}
      <form
        className="panel name-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (TYPED_OK.test(name)) setUsername(name);
        }}
      >
        <label htmlFor="username">Your username</label>
        <div className="name-row">
          <input id="username" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={40} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" />
          <button type="submit" className="button red" disabled={!TYPED_OK.test(name)}>
            Next
          </button>
        </div>
      </form>
      {error ? <p className="error" role="alert">{error}</p> : null}
    </main>
  );
}
