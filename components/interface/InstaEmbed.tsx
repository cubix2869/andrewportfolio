'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * An Instagram post shown with Instagram's own embed, plus a plain link under it.
 * The embed needs ~326px to lay out, so it renders at that size and is scaled to fit.
 */
export default function InstaEmbed({ url, title, stats }: { url: string; title: string; stats?: { views: string; likes: string } }) {
  const base = url.replace(/\/?$/, '/');
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / 326));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <figure className="ig-embed">
      <div className="ig-frame" ref={box}>
        <iframe src={`${base}embed`} title={title} loading="lazy" allowFullScreen scrolling="no" style={{ transform: `scale(${scale})` }} />
        {stats && (
          <p className="ig-stats">
            <span>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
              </svg>
              {stats.views}
              <span className="sr-only"> views</span>
            </span>
            <span>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" fill="currentColor" />
              </svg>
              {stats.likes}
              <span className="sr-only"> likes</span>
            </span>
          </p>
        )}
      </div>
      <a className="text-link note" href={base} target="_blank" rel="noopener noreferrer">
        View on Instagram
      </a>
    </figure>
  );
}
