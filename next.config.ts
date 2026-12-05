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
  // Image optimization (Vercel Hobby: 5,000 transformations / month). Every
  // source image × width × format × quality is one transformation, so:
  images: {
    // Few widths: what the layouts actually need, up to 1920 for full-width
    // banners. Was 15 widths (Next defaults).
    deviceSizes: [640, 828, 1080, 1280, 1920],
    imageSizes: [384],
    // One format and one quality -> one variant per width.
    formats: ['image/webp'],
    qualities: [75],
    // Keep optimized images for 31 days. Admin uploads overwrite files by
    // name, so their stored URLs carry a ?v= version (lib/utils/imageVersion).
    minimumCacheTTL: 2678400,
    remotePatterns: [
      // Our own Supabase project's public photos only (was any *.supabase.co
      // project, plus uknight.org, which no image uses any more). No `search`
      // restriction: admin-uploaded photo URLs end in ?v=<version>.
      {
        protocol: 'https',
        hostname: 'vsmwjkqqoqatkoalslci.supabase.co',
        pathname: '/storage/v1/object/public/public-photos/**',
      },
    ],
  },
}

export default nextConfig
