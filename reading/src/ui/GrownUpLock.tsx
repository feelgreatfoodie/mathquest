import { useEffect, useRef, useState } from 'react';
import { UiIcon } from '@mq/ui/sprites';

export const HOLD_MS = 2000;

/** The grown-up corner: a 2 second hold opens a panel. A tap or a short press does nothing. */
export function GrownUpLock() {
  const [open, setOpen] = useState(false);
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  const start = () => {
    stop();
    setHolding(true);
    timer.current = setTimeout(() => {
      setHolding(false);
      setOpen(true);
    }, HOLD_MS);
  };
  useEffect(() => stop, []);

  return (
    <>
      <button
        type="button"
        className={`grownups ${holding ? 'is-holding' : ''}`}
        aria-label="Grown-ups: hold for 2 seconds"
        onPointerDown={start}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) start();
        }}
        onKeyUp={stop}
        onContextMenu={(e) => e.preventDefault()}
      >
        <UiIcon name="lock" size={20} />
        Grown-ups (hold)
      </button>
      {open ? (
        <div className="veil">
          <div className="panel soon" role="dialog" aria-modal="true" aria-labelledby="soon-title" data-testid="grownups-panel">
            <h2 id="soon-title">Grown-ups</h2>
            <p>Coming soon.</p>
            <button type="button" className="button red" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
