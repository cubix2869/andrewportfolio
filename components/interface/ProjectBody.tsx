'use client';

import dynamic from 'next/dynamic';
import type { Project } from '@/lib/content';

const LabModel = dynamic(() => import('./LabModel'), { ssr: false, loading: () => <div className="lab-model" /> });

/** The readable write-up of one project, shared by the in-world detail view and the plain /projects page. */
/** `base` prefixes local files: './' inside the world (served from any sub-path), '/' on the plain page. */
export default function ProjectBody({ p, headingId, base = './' }: { p: Project; headingId?: string; base?: string }) {
  return (
    <>
      <h1 id={headingId} className="project-title">
        {p.name}
      </h1>
      <p className="lede project-lede">{p.summary}</p>
      {p.slug === 'glucose-monitoring' && <LabModel />}
      {p.image && (
        <figure className="project-shot">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={base + p.image.src} alt={p.image.alt} width={p.image.width} height={p.image.height} loading="lazy" />
        </figure>
      )}
      <h2 className="project-h">The problem</h2>
      <p className="project-p">{p.problem}</p>
      <h2 className="project-h">What it does</h2>
      <ul className="project-list">
        {p.details.map((d) => (
          <li key={d}>{d}</li>
        ))}
      </ul>
      {p.contribution && (
        <>
          <h2 className="project-h">My part</h2>
          <p className="project-p">{p.contribution}</p>
        </>
      )}
      <h2 className="project-h">Built with</h2>
      <p className="muted project-p">{p.tech.join(', ')}</p>
      {p.links.length > 0 && (
        <p className="project-links">
          {p.links.map((l) => (
            <a key={l.href} className="text-link" href={l.href} target="_blank" rel="noopener noreferrer">
              {l.label}
            </a>
          ))}
        </p>
      )}
    </>
  );
}
