// Spot display order — shared by the admin sign-up screen and (later) the
// public sign-up page:
//   1. dated spots first, by start date/time;
//   2. spots with the same start keep the admin's arrow order (sort_order);
//   3. undated spots last, in arrow order.

type Orderable = { starts_at: string | null; sort_order: number }

export function compareSpots(a: Orderable, b: Orderable): number {
  if (a.starts_at && b.starts_at) {
    const diff = new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime()
    if (diff !== 0) return diff
  } else if (a.starts_at) {
    return -1
  } else if (b.starts_at) {
    return 1
  }
  return a.sort_order - b.sort_order
}

// Returns a new array in display order (stable).
export function sortSpots<T extends Orderable>(spots: readonly T[]): T[] {
  return spots
    .map((s, i) => ({ s, i }))
    .sort((x, y) => compareSpots(x.s, y.s) || x.i - y.i)
    .map(({ s }) => s)
}
