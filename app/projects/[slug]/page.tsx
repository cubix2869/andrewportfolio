import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { projects, person } from '@/lib/content';
import ProjectBody from '@/components/interface/ProjectBody';

export const dynamicParams = false;

export function generateStaticParams() {
  return projects.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const p = projects.find((x) => x.slug === slug);
  if (!p) return {};
  return { title: `${p.name} — ${person.name}`, description: p.summary };
}

const NAV = [
  ['about', 'About'],
  ['work', 'Work'],
  ['playground', 'Playground'],
  ['awards', 'Awards'],
  ['experience', 'Experience'],
  ['contact', 'Contact'],
] as const;

/** Plain, fast project page: a direct link for recruiters. */
export default async function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = projects.find((x) => x.slug === slug);
  if (!p) notFound();
  return (
    <>
      <nav className="nav" aria-label="Main">
        <Link className="mark" href="/">
          <span>{person.name}</span>
        </Link>
        <ul className="nav-links">
          {NAV.map(([id, label]) => (
            <li key={id} className={id === 'experience' ? 'wide' : undefined}>
              <Link href={`/#${id}`}>{label}</Link>
            </li>
          ))}
        </ul>
      </nav>
      <main className="project-page" style={{ pointerEvents: 'auto', padding: 'calc(var(--nav-h) + 40px) var(--gutter) 80px', maxWidth: 760 }}>
        <ProjectBody p={p} base="/" />
      </main>
    </>
  );
}
