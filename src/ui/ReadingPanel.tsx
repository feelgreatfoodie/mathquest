import { useEffect, useState } from 'react';
import type { ReadingSetup, Repo } from '../data/repo';
import type { Kid } from '../engine/models';
import { reportFailure } from './failures';

const whole = (s: string) => (/^\d+$/.test(s) ? Number(s) : NaN);

/**
 * Reading Quest for one player, in Grown-ups: its off switch (reading/access) and the two daily gem caps (reading/settings).
 * Only a signed-in grown-up can write them. Offline mode has neither.
 */
export function ReadingPanel({ repo, kid }: { repo: Repo; kid: Kid }) {
  const [stored, setStored] = useState<ReadingSetup | null>(null);
  const [failed, setFailed] = useState(false);
  const [full, setFull] = useState('');
  const [half, setHalf] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const shown = repo.mode === 'firestore';

  useEffect(() => {
    if (!shown) return;
    let live = true;
    repo.getReading(kid.id).then(
      (s) => {
        if (!live) return;
        setStored(s);
        setFull(String(s.fullRate));
        setHalf(String(s.halfRate));
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [repo, kid.id, shown]);

  if (!shown) return null;

  const write = async (what: string, run: () => Promise<void>) => {
    setBusy(true);
    setSaved(false);
    try {
      await run();
    } catch (e) {
      reportFailure(what, e);
    }
    setBusy(false);
  };
  const fullRate = whole(full);
  const halfRate = whole(half);
  const valid = fullRate >= 1 && fullRate <= halfRate && halfRate <= 300;

  return (
    <section className="panel settings" data-testid="reading-panel">
      <h2>Reading Quest for {kid.name}</h2>
      {failed ? <p className="muted">Could not load the Reading settings. Open this tab again to retry.</p> : null}
      {!stored && !failed ? <p className="muted">Loading…</p> : null}
      {stored ? (
        <>
          <label className="check">
            <input
              type="checkbox"
              data-testid="reading-on"
              checked={stored.on}
              disabled={busy}
              onChange={(e) => {
                const on = e.target.checked;
                void write('The Reading switch was not saved.', async () => {
                  await repo.setReadingAccess(kid.id, on);
                  setStored((s) => (s ? { ...s, on } : s));
                });
              }}
            />
            Reading is on
            <span className="hint">Off by default. Turned off, Reading Quest stays locked and adds no gems.</span>
          </label>
          <label>
            Full gems up to (a day)
            <input type="number" inputMode="numeric" min={1} max={300} data-testid="reading-full" value={full} onChange={(e) => setFull(e.target.value)} />
          </label>
          <label>
            Half gems up to (a day)
            <input type="number" inputMode="numeric" min={1} max={300} data-testid="reading-half" value={half} onChange={(e) => setHalf(e.target.value)} />
          </label>
          <p className="muted">
            Reading gems are paid in full up to the first number a day, then half up to the second, then 1 for each book finished.
            {valid ? '' : ' Use whole numbers from 1 to 300, the first no larger than the second.'}
          </p>
          <button
            type="button"
            className="btn btn-small"
            data-testid="reading-save-caps"
            disabled={busy || !valid}
            onClick={() =>
              void write('The Reading gem limits were not saved.', async () => {
                await repo.setReadingCaps(kid.id, { fullRate, halfRate });
                setSaved(true);
              })
            }
          >
            Save gem limits
          </button>
          {saved ? <span className="muted" role="status"> Saved.</span> : null}
        </>
      ) : null}
    </section>
  );
}
