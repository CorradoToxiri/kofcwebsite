// Cache-busting for admin-uploaded images (officer and charity photos).
//
// Uploads overwrite files by name in Supabase Storage, and optimized images
// are cached for 31 days (next.config.ts minimumCacheTTL), so the stored URL
// carries a version: ".../Head_JohnSmith.jpg?v=1733400000000". A new upload
// (or picking a file that changed in storage) gives a new URL, so Vercel's
// image optimizer, Supabase's CDN and browsers all fetch the new picture.
export function withImageVersion(url: string, version: number | string): string {
  const u = new URL(url)
  u.searchParams.set('v', String(version))
  return u.toString()
}
