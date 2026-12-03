// Counting rule (spec §1): every number of volunteers shown counts PLACES
// (a registration covers 1–4), never registrations.

export function countPlaces(registrations: readonly { places: number }[] | null | undefined): number {
  return (registrations ?? []).reduce((sum, r) => sum + (r.places ?? 0), 0)
}

// "1 person" / "2 people"
export function peopleLabel(n: number): string {
  return `${n} ${n === 1 ? 'person' : 'people'}`
}

// "1 volunteer" / "2 volunteers"
export function volunteersLabel(n: number): string {
  return `${n} volunteer${n === 1 ? '' : 's'}`
}

// Spot counter: "2 of 4 filled", or "2 signed up" when there's no limit.
export function filledLabel(places: number, capacity: number | null): string {
  return capacity == null ? `${places} signed up` : `${places} of ${capacity} filled`
}
