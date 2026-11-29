/** The small screens: loading, a failure, and the update gate. Each reload asks for the PIN again. */
export function Loading() {
  return (
    <main className="screen center">
      <p className="panel">Loading…</p>
    </main>
  );
}

function Reload({ title, label, testId }: { title: string; label: string; testId: string }) {
  const reload = () => {
    const sw = 'serviceWorker' in navigator ? navigator.serviceWorker.getRegistration().then((r) => r?.update()) : Promise.resolve();
    void sw.catch(() => undefined).then(() => location.reload());
  };
  return (
    <main className="screen center" data-testid={testId}>
      <h1 className="panel">{title}</h1>
      <button type="button" className="button red" onClick={reload}>
        {label}
      </button>
    </main>
  );
}

export const Problem = () => <Reload testId="problem" title="Reading Quest could not start." label="Try again" />;

export const UpdateNotice = () => <Reload testId="update" title="A new version is ready." label="Update" />;
