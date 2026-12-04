import type { Event } from '@/lib/supabase/types'

// Where an event's public "Sign Up" button goes (always opened in a new tab,
// spec §2 — the sign-up page has its own Close button):
//   external -> the external URL
//   internal -> the site's own sign-up page
//   none     -> no button
export function eventSignupLink(
  ev: Pick<Event, 'slug' | 'signup_mode' | 'signup_url'>
): { href: string } | null {
  if (ev.signup_mode === 'internal') return { href: `/volunteer/${ev.slug}` }
  if (ev.signup_mode === 'external' && ev.signup_url) return { href: ev.signup_url }
  return null
}
