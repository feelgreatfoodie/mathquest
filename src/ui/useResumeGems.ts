import { useEffect, useRef, type MutableRefObject } from 'react';
import type { Repo } from '../data/repo';
import type { KidGame } from '../engine/models';

/** A run saves through a transaction that reads the server value, and its result goes on screen: nothing to refresh there. */
const busy = (screen: string) => screen === 'run' || screen === 'summary';

/**
 * Gems can be added from outside this tab (Reading Quest, another device). On return to front the kid on screen is read from
 * the server and its stored game shown. A failed read changes nothing: the cached copy is never used, because it can be one
 * write behind. `shows` counts every game put on screen, so a read older than one of those is dropped.
 */
export function useResumeGems(
  repo: Repo | null,
  kidId: string | null,
  screen: string,
  showGame: (kidId: string, game: KidGame) => void,
  shows: MutableRefObject<number>,
): void {
  const screenRef = useRef(screen);
  screenRef.current = screen;
  useEffect(() => {
    if (!repo || !kidId) return;
    let live = true;
    const onShow = () => {
      if (document.visibilityState !== 'visible' || busy(screenRef.current)) return;
      const at = shows.current;
      repo.getKidFromServer(kidId).then(
        (kid) => {
          if (live && kid && shows.current === at && !busy(screenRef.current)) showGame(kidId, kid.game);
        },
        () => undefined, // offline or refused: the screen keeps what it has
      );
    };
    document.addEventListener('visibilitychange', onShow);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [repo, kidId, showGame, shows]);
}
