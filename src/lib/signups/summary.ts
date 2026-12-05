import type { SupabaseClient } from '@supabase/supabase-js'
import { countPlaces } from './counts'
import { sortSpots } from './spotOrder'

export type SummarySpot = { id: string; name: string | null; starts_at: string | null; sort_order: number }

export type SignupSummary = {
  signupId: string
  spots: SummarySpot[]       // in display order
  spotCount: number
  coordinatorCount: number
  placesCount: number        // people signed up (places, not registrations)
  capacity: number | null
}

// Summary of an event's built-in sign-up (whether active or dormant), or null
// if the event has never had one.
export async function getSignupSummary(
  supabase: SupabaseClient,
  eventId: string
): Promise<SignupSummary | null> {
  const { data } = await supabase
    .from('signups')
    .select('id, capacity, signup_spots(id, name, starts_at, sort_order), signup_coordinators(coordinators(hidden)), signup_registrations(places)')
    .eq('event_id', eventId)
    .maybeSingle()
  if (!data) return null
  const spots = sortSpots((data.signup_spots ?? []) as SummarySpot[])
  return {
    signupId: data.id,
    capacity: data.capacity,
    spots,
    spotCount: spots.length,
    // Hidden coordinators don't count (034): they get no alerts or reports.
    coordinatorCount: ((data.signup_coordinators ?? []) as unknown as { coordinators: { hidden: boolean } | null }[])
      .filter((t) => t.coordinators && !t.coordinators.hidden).length,
    placesCount: countPlaces(data.signup_registrations as { places: number }[]),
  }
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

// "3 spots · 2 coordinators · 2 signed up" or "No spots · limit 40 · 1 coordinator"
export function formatSignupSummary(s: SignupSummary): string {
  const parts: string[] = []
  if (s.spotCount > 0) {
    parts.push(plural(s.spotCount, 'spot'))
  } else {
    parts.push('No spots')
    parts.push(s.capacity ? `limit ${s.capacity}` : 'no limit')
  }
  parts.push(plural(s.coordinatorCount, 'coordinator'))
  if (s.placesCount > 0) parts.push(`${s.placesCount} signed up`)
  return parts.join(' · ')
}
