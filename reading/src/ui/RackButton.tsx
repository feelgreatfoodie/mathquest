import { HoldButton } from '@mq/ui/early/HoldButton';

const LABEL = 'Hold to go to the rack';

/** Leaves the book, after a hold. It says nothing on a short touch: a sentence would cut off the narrator. */
export function RackButton({ onHold }: { onHold: () => void }) {
  return (
    <div className="rack-btn">
      <HoldButton onHold={onHold} label={LABEL} hintLabel={LABEL} speech={null}>
        {/* A rack: three comic spines on a shelf. */}
        <svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
          <path d="M3 5h4v14H3zM9.5 8h4v11h-4zM15.5 6.5l3.8-1 3 13-3.9.9M2 22h20" />
        </svg>
      </HoldButton>
    </div>
  );
}
