import type { Metadata, Viewport } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { person, siteUrl } from '@/lib/content';
import './globals.css';

const title = 'Andrew Song — Engineering Science & Interactive Technology';
const description =
  'Andrew Song is an Engineering Science student at the University of Toronto building across software, hardware and human health. Explore the projects, or play chess, piano and a working Rubik’s cube.';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title,
  description,
  authors: [{ name: person.name }],
  openGraph: { title, description, type: 'website', url: '/', siteName: person.name },
  twitter: { card: 'summary_large_image', title, description },
  icons: { icon: '/icon.svg' },
};

export const viewport: Viewport = {
  themeColor: '#0B0E15',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
};

const personLd = {
  '@context': 'https://schema.org',
  '@type': 'Person',
  name: person.name,
  affiliation: { '@type': 'CollegeOrUniversity', name: person.school },
  knowsAbout: ['Machine learning', 'Biomedical engineering', 'Robotics', 'Software development'],
  sameAs: [person.links.linkedin, person.links.github].filter(Boolean),
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(personLd).replace(/</g, '\\u003c') }} />
        {children}
      </body>
    </html>
  );
}
