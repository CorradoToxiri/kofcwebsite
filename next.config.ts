import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  allowedDevOrigins: ['10.0.0.52'],
  async headers() {
    return [
      {
        // Volunteer manage page: the manage token is in the URL (?t=…), so no
        // link on it may send a Referer, it must never be cached, and it stays
        // out of search engines.
        source: '/volunteer/manage',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'private, no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
      {
        // Public sign-up page opened with a manage token ("Sign up for another
        // spot" pre-fills the form from ?t=…): same protections.
        source: '/volunteer/:slug',
        has: [{ type: 'query', key: 't' }],
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'private, no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
    ]
  },
  images: {
    remotePatterns: [
      // Supabase Storage (all projects under supabase.co)
      new URL('https://*.supabase.co/storage/v1/object/public/**'),
      // uknight.org — officer headshots (Phase 1A interim source)
      new URL('https://uknight.org/**'),
    ],
  },
}

export default nextConfig
