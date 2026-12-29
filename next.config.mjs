/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  env: {
    NEXT_PUBLIC_APP_BUILD_ID:
      process.env.GIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA || Date.now().toString(),
  },
  output: process.env.NEXT_EXPORT === 'true' ? 'export' : undefined,
  images: {
    formats: ['image/avif', 'image/webp'],
    unoptimized: process.env.NEXT_EXPORT === 'true',
  },
  async rewrites() {
    return [
      { source: '/favicon.ico', destination: '/api/media/favicon.ico' },
      { source: '/site.xml', destination: '/sitemap.xml' },
    ];
  },
  async headers() {
    const securityHeaders = [
      {
        key: 'Strict-Transport-Security',
        value: 'max-age=31536000; includeSubDomains',
      },
      {
        key: 'X-Content-Type-Options',
        value: 'nosniff',
      },
      {
        key: 'Referrer-Policy',
        value: 'strict-origin-when-cross-origin',
      },
      {
        key: 'X-Frame-Options',
        value: 'SAMEORIGIN',
      },
      {
        key: 'Permissions-Policy',
        value: 'camera=(self), microphone=(), geolocation=(self)',
      },
    ];

    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      {
        // Default for all HTML and page routes: revalidate so CDN never caches stale Next.js chunk hashes
        source: '/((?!_next/static|_next/image|favicon.ico|images).*)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=0, must-revalidate',
          },
        ],
      },
      {
        // Content-hashed static JS & CSS chunks: safe to cache permanently in production only
        source: '/_next/static/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value:
              process.env.NODE_ENV === 'production'
                ? 'public, max-age=31536000, immutable'
                : 'no-store, must-revalidate',
          },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-cache, no-store, must-revalidate',
          },
        ],
      },
      {
        source: '/images/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=86400, stale-while-revalidate=604800',
          },
        ],
      },
    ];
  },
  turbopack: {},
};

export default nextConfig;
