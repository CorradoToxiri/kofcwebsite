import type { Coverage, ManageRegistration, ManageSpot, ManageView } from '@/lib/supabase/types'
import { compareSpots } from './spotOrder'
import { formatEventWhen, formatSpotWhen } from './format'

// Shared by the manage page and the volunteer/coordinator emails.

export type RegistrationWithSpot = { reg: ManageRegistration; spot: ManageSpot | null }

// This person's registrations, in spot display order.
export function orderedRegistrations(view: ManageView): RegistrationWithSpot[] {
  const byId = new Map(view.spots.map((s) => [s.id, s]))
  return view.registrations
    .map((reg) => ({ reg, spot: reg.spot_id ? byId.get(reg.spot_id) ?? null : null }))
    .sort((a, b) =>
      (a.spot && b.spot ? compareSpots(a.spot, b.spot) : 0)
      || new Date(a.reg.created_at).getTime() - new Date(b.reg.created_at).getTime())
}

type SpotLike = { name: string | null; starts_at: string | null; ends_at: string | null }

// Spot title: its name, else its time; whole-event sign-ups use the event title.
export function spotTitle(spot: SpotLike | null, eventTitle: string): string {
  if (!spot) return eventTitle
  return spot.name ?? formatSpotWhen(spot.starts_at, spot.ends_at) ?? eventTitle
}

// When: the spot's time if it has one, else the event's.
export function spotWhen(spot: SpotLike | null, event: { starts_at: string; ends_at: string | null }): string {
  return (spot && formatSpotWhen(spot.starts_at, spot.ends_at)) || formatEventWhen(event.starts_at, event.ends_at)
}

// "Room Setup (Fri, Jan 15 · 7:30 AM): now 3 of 5" / "Volunteers: now 12 signed up"
export function coverageLine(c: Coverage): string {
  const count = c.capacity == null ? `now ${c.filled} signed up` : `now ${c.filled} of ${c.capacity}`
  if (!c.spot_id) return `Volunteers: ${count}`
  const when = formatSpotWhen(c.starts_at, c.ends_at)
  const label = c.name ? (when ? `${c.name} (${when})` : c.name) : when ?? 'Spot'
  return `${label}: ${count}`
}

// Full spot info without the event's date: "Room Setup (Fri, Jan 15 · 7:30–9:00 AM)",
// "Fri, Jan 15 · 7:30 AM" for an unnamed spot; the event title when there's no spot.
export function spotLabel(spot: SpotLike | null, eventTitle: string): string {
  if (!spot) return eventTitle
  const when = formatSpotWhen(spot.starts_at, spot.ends_at)
  if (spot.name) return when ? `${spot.name} (${when})` : spot.name
  return when ?? eventTitle
}
