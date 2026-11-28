import { UiIcon } from '@mq/ui/sprites';
import { speak, unlockSpeech } from '@mq/ui/early/useSpeech';
import { Max } from './Max';

const LINE = 'Ask a grown-up to turn on Reading';

/** Reading is off for this kid (no reading/access doc, or on is not true). It writes nothing and shows no rack. */
export function Locked() {
  return (
    <main className="screen center" data-testid="locked">
      <div className="zzz-big" aria-hidden="true">Zzz</div>
      <Max asleep className="max-locked" />
      <h1 className="panel locked-line">{LINE}</h1>
      <button
        type="button"
        className="button round"
        aria-label="Read this to me"
        onClick={() => {
          unlockSpeech();
          void speak(LINE, { hear: true });
        }}
      >
        <UiIcon name="speaker" size={48} />
      </button>
    </main>
  );
}
