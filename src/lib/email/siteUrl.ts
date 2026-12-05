import 'server-only'

// Base URL for links in emails. Deliberately NOT taken from the request's Host
// header: anyone can trigger a "Lost your link?" email to any address, so a
// forged Host would otherwise put a valid manage token on someone else's domain.
//
//   SITE_URL (optional override)   -> as given
//   Vercel production              -> https://<production domain>
//   Vercel preview                 -> https://<deployment URL>
//   local (`next dev` / `next start`) -> http://localhost:<PORT or 3000>
export function siteUrl(): string {
  const explicit = process.env.SITE_URL?.trim()
  if (explicit) return explicit.replace(/\/+$/, '')
  if (process.env.VERCEL_ENV === 'production' && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`
  return `http://localhost:${process.env.PORT || 3000}`
}

export function manageUrl(token: string): string {
  return `${siteUrl()}/volunteer/manage?t=${encodeURIComponent(token)}`
}

export function publicSignupUrl(slug: string): string {
  return `${siteUrl()}/volunteer/${encodeURIComponent(slug)}`
}
