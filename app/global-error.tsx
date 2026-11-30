'use client';

import { Recover } from '@/components/interface/Recover';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: '#0B0E15' }}>
        <Recover error={error} reset={reset} />
      </body>
    </html>
  );
}
