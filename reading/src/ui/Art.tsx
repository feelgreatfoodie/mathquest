import { useEffect, useState } from 'react';

// The page art, inlined so its lettering uses the page's own font (an <img> SVG cannot). Our own files from public/art.
const loaded = new Map<string, string>();

/** Fetches a drawing into the map, with no DOM. Resolves with the SVG, or '' when it could not be had. */
export async function preloadArt(file: string): Promise<string> {
  const had = loaded.get(file);
  if (had) return had;
  try {
    const r = await fetch(`/art/${file}`);
    const text = r.ok ? await r.text() : '';
    if (!text.startsWith('<svg')) return '';
    loaded.set(file, text);
    return text;
  } catch {
    return '';
  }
}

export function Art({ file, className, testId }: { file: string; className?: string; testId?: string }) {
  const [svg, setSvg] = useState(() => loaded.get(file) ?? '');
  useEffect(() => {
    let live = true;
    setSvg(loaded.get(file) ?? '');
    if (!loaded.has(file)) void preloadArt(file).then((text) => live && text && setSvg(text));
    return () => {
      live = false;
    };
  }, [file]);
  return <div className={`art ${className ?? ''}`} aria-hidden="true" data-testid={testId} dangerouslySetInnerHTML={{ __html: svg }} />;
}
