import { setCoordinatorHidden, upcomingTickCount } from '../actions'

// Hide a coordinator (B9). When they're ticked on upcoming sign-ups, ask
// first — hiding unticks them there. Returns null when the admin cancels.
export async function hideCoordinatorWithConfirm(
  c: { id: string; full_name: string },
): Promise<{ ok: true; unticked: number } | { ok: false; error: string } | null> {
  const n = await upcomingTickCount(c.id)
  if (!n.ok) return n
  if (n.count > 0) {
    const ok = window.confirm(
      `${c.full_name} is ticked on ${n.count} upcoming sign-up${n.count === 1 ? '' : 's'} — hiding removes them from ${n.count === 1 ? 'it' : 'those'}.`,
    )
    if (!ok) return null
  }
  return setCoordinatorHidden(c.id, true)
}
