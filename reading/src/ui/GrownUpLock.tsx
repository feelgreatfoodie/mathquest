import { useEffect, useRef, useState } from 'react';
import { UiIcon } from '@mq/ui/sprites';

export const HOLD_MS = 2000;

/** The grown-up corner: a 2 second hold opens the grown-up page. A tap or a short press does nothing. */
export function GrownUpLock({ onOpen }: { onOpen: () => void }) {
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
      onOpen();
    }, HOLD_MS);
  };
  useEffect(() => stop, []);

  return (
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
  );
}
