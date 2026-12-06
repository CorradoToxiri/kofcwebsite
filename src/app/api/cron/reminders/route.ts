import { createHash, timingSafeEqual } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { runAutoReminders } from '@/lib/email/autoReminders'
import { addDays, isValidYmd, zonedDate } from '@/lib/utils/dates'

// Daily automatic reminders (spec §7, 042), called by Vercel Cron
// (vercel.json, 12:30 UTC). Vercel sends `Authorization: Bearer $CRON_SECRET`
// when the CRON_SECRET env var is set; anything else gets 401, and without
// CRON_SECRET (or with one under 32 characters) nothing runs (fail closed).
//
// Testing (secret still required):
//   ?date=YYYY-MM-DD  treat that day as "tomorrow"
//   ?dryRun=1         report what would be sent; send and write nothing

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// Sends go one at a time (two in parallel); ~50 of them must not time out.
export const maxDuration = 300

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 32) return false
  const got = request.headers.get('authorization') ?? ''
  // Compare digests so the comparison is constant-time whatever the length.
  const a = createHash('sha256').update(got).digest()
  const b = createHash('sha256').update(`Bearer ${secret}`).digest()
  return timingSafeEqual(a, b)
}

const noStore = { 'Cache-Control': 'no-store' }

export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    if ((process.env.CRON_SECRET ?? '').length < 32) {
      console.error('CRON_SECRET is missing or shorter than 32 characters: automatic reminders are off.')
    }
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: noStore })
  }

  const params = request.nextUrl.searchParams
  const date = params.get('date')
  if (date !== null && !isValidYmd(date)) {
    return NextResponse.json({ error: 'date must be YYYY-MM-DD' }, { status: 400, headers: noStore })
  }
  const tomorrow = date ?? addDays(zonedDate(new Date()), 1)
  const dryRun = params.get('dryRun') === '1'

  try {
    const summary = await runAutoReminders({ tomorrow, dryRun })
    console.log(`automatic reminders ${JSON.stringify(summary)}`)
    return NextResponse.json(summary, { headers: noStore })
  } catch (e) {
    console.error('automatic reminders failed', e)
    return NextResponse.json({ error: 'Run failed' }, { status: 500, headers: noStore })
  }
}
