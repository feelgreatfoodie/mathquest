import { Sprite, UiIcon } from '@mq/ui/sprites';
import type { KidWallet } from '../data/kidDoc';
import { GrownUpLock } from './GrownUpLock';
import { Max } from './Max';

const SLOTS = 10;

/** The comic rack: 10 sleeping cover slots (books arrive in R1b), the shared gem count, and Max beside the kid's hero. */
export function Rack({ wallet }: { wallet: KidWallet }) {
  return (
    <main className="screen rack" data-testid="rack">
      <header className="rack-head">
        <h1 className="logo">Reading Quest</h1>
        <div className="panel gems" data-testid="gems" aria-label={`${wallet.gems} gems`}>
          <UiIcon name="gem" size={34} />
          <span>{wallet.gems}</span>
        </div>
      </header>
      <div className="rack-body">
        <aside className="panel team">
          <Max className="max-rack" />
          <div className="hero-panel" data-testid="hero" data-hero={wallet.hero}>
            <Sprite name={wallet.hero} size={96} />
          </div>
          <p className="team-name">Max + {wallet.displayName}</p>
        </aside>
        <ol className="slots" aria-label="Comic books">
          {Array.from({ length: SLOTS }, (_, i) => (
            <li key={i} className="slot" data-testid="slot" aria-label={`Book ${i + 1}, asleep`}>
              <span className="slot-num">#{i + 1}</span>
              <span className="zzz">Zzz</span>
            </li>
          ))}
        </ol>
      </div>
      <footer className="rack-foot">
        <GrownUpLock />
      </footer>
    </main>
  );
}
