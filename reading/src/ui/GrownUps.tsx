import { useEffect, useState } from 'react';
import type { ReadingRepo } from '../data/readingRepo';
import { VOICE_KEY, say, voices } from '../audio/narrator';
import type { Caps } from '../engine/gems';
import { report } from '../session/report';

type Loaded = ReturnType<typeof report> & Caps;

/** The grown-up page (plan D11). It reads with the kid's own token and writes nothing: the switch and caps are in Math Quest. */
export function GrownUps({ repo, kidId, onClose }: { repo: ReadingRepo; kidId: string; onClose: () => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [list, setList] = useState(voices);
  const [voice, setVoice] = useState(() => localStorage.getItem(VOICE_KEY) ?? '');
  useEffect(() => {
    let live = true;
    Promise.all([repo.loadSessions(kidId), repo.loadState(kidId), repo.loadSettings(kidId)]).then(
      ([sessions, state, caps]) => live && setData({ ...report(sessions, state.reads, Date.now()), ...caps }),
      () => live && setFailed(true),
    );
    const synth = window.speechSynthesis;
    const update = () => setList(voices());
    synth?.addEventListener?.('voiceschanged', update);
    return () => {
      live = false;
      synth?.removeEventListener?.('voiceschanged', update);
    };
  }, [repo, kidId]);
  const pct = (n: number | null) => (n === null ? 'None yet' : `${n}%`);
  return (
    <div className="veil">
      <div className="panel grown" role="dialog" aria-modal="true" aria-labelledby="grown-title" data-testid="grownups-panel">
        <h2 id="grown-title">Grown-ups</h2>
        {failed ? <p>Could not load the numbers.</p> : null}
        {data ? (
          <dl>
            <dt>Books read</dt>
            <dd>{data.books} (+{data.rereads} rereads)</dd>
            <dt>Right on the first try</dt>
            <dd>{pct(data.firstTryShare)}</dd>
            <dt>Brave starts (tapped within 4 s, no help)</dt>
            <dd>{pct(data.braveShare)}</dd>
            <dt>First-try words today</dt>
            <dd>{data.todaysWords.join(', ') || 'None yet'}</dd>
            <dt>Daily gem limits</dt>
            <dd data-testid="caps">Full to {data.fullRate}, half to {data.halfRate}. Change them in Math Quest, Grown-ups.</dd>
          </dl>
        ) : null}
        <label>
          Voice
          <select
            value={voice}
            onChange={(e) => {
              setVoice(e.target.value);
              localStorage.setItem(VOICE_KEY, e.target.value);
              void say(['Rex', 'can', 'hop.']);
            }}
          >
            <option value="">Best voice on this device</option>
            {list.filter((v) => v.lang.startsWith('en')).map((v) => (
              <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>
            ))}
          </select>
        </label>
        <button type="button" className="button red primary" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
