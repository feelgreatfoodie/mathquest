import type { PasscodeKind } from '@mq/data/deviceTiles';

// Which pad a remembered player on this device opens, taken from the kid doc's hasPicturePin after a sign-in. The first
// Reading build wrote every tile with kind 'pictures', so a tile's own `kind` is not trusted: no entry here means digits.

const KEY = 'reading:v1:tileKinds';

function read(): Record<string, unknown> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export const tileKind = (username: string): PasscodeKind => (read()[username.trim().toLowerCase()] === 'pictures' ? 'pictures' : 'digits');

export function rememberTileKind(username: string, kind: PasscodeKind): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [username.trim().toLowerCase()]: kind }));
  } catch {
    // A full or blocked store only means the tile opens the keypad.
  }
}

export function forgetTileKinds(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to do
  }
}
