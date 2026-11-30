/** @type {import('next').NextConfig} */
const isExport = process.env.STATIC_EXPORT === '1';

// Content Security Policy: only this site's own files, plus the few outside things the page
// really uses (Instagram post embeds, Spotify preview audio and album art).
const csp = [
  "default-src 'self'",
  // Next.js inlines small bootstrap scripts, so inline scripts stay allowed; no eval
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://i.scdn.co",
  "media-src 'self' blob: https://p.scdn.co",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  'frame-src https://www.instagram.com',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');

// the chess engine is a plain asm.js worker that compiles itself, so it needs eval, but it never
// loads, frames or connects to anything else
const engineCsp = "default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'self'";

const security = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  async headers() {
    if (isExport) return [];
    return [
      { source: '/:path*', headers: security },
      // the chess engine runs in its own worker and is left out of the page policy
      // (its asm.js build compiles itself at load time)
      ...(process.env.NODE_ENV === 'production'
        ? [
            { source: '/((?!engine/).*)', headers: [{ key: 'Content-Security-Policy', value: csp }] },
            // the engine worker gets its own tight policy: it may evaluate its own code, nothing else
            { source: '/engine/:path*', headers: [{ key: 'Content-Security-Policy', value: engineCsp }] },
          ]
        : []),
    ];
  },
  // `STATIC_EXPORT=1 npm run build` produces a fully static site in /out
  // (used for previews and static hosts). A normal build targets Vercel.
  ...(isExport
    ? { output: 'export', trailingSlash: true, images: { unoptimized: true }, assetPrefix: process.env.ASSET_PREFIX || undefined }
    : {}),
};

export default nextConfig;
