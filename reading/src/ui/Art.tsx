import { useEffect, useState } from 'react';

// The page art, inlined so its lettering uses the page's own font (an <img> SVG cannot). Our own files from public/art.
const loaded = new Map<string, string>();

export function Art({ file, className, testId }: { file: string; className?: string; testId?: string }) {
  const [svg, setSvg] = useState(() => loaded.get(file) ?? '');
  useEffect(() => {
    let live = true;
    setSvg(loaded.get(file) ?? '');
    if (!loaded.has(file)) {
      void fetch(`/art/${file}`)
        .then((r) => (r.ok ? r.text() : ''))
        .then((text) => {
          if (!text.startsWith('<svg')) return;
          loaded.set(file, text);
          if (live) setSvg(text);
        })
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [file]);
  return <div className={`art ${className ?? ''}`} data-testid={testId} dangerouslySetInnerHTML={{ __html: svg }} />;
}
