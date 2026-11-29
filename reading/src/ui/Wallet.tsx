import { UiIcon } from '@mq/ui/sprites';

/** The shared gem count: the stored total only, with a "+n waiting" badge for gems not yet paid. */
export function Wallet({ gems, waiting }: { gems: number; waiting: number }) {
  return (
    <div className="wallet">
      {waiting > 0 ? <span className="waiting" data-testid="waiting">+{waiting} waiting</span> : null}
      <div className="panel gems" data-testid="gems" aria-label={`${gems} gems`}>
        <UiIcon name="gem" size={34} />
        <span>{gems}</span>
      </div>
    </div>
  );
}
