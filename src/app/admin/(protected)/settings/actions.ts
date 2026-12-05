'use server'

import { randomUUID } from 'node:crypto'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { sendEmail } from '@/lib/email/send'
import { testEmail } from '@/lib/email/templates'

export type TestEmailResult = { ok: true; to: string; id: string } | { ok: false; error: string }

// "Send test email to me" — to the logged-in admin's own address. Server
// Actions are reachable by direct POST, so the admin check is repeated here.
export async function sendTestEmail(): Promise<TestEmailResult> {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: 'Please log in again.' }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, email, display_name')
    .eq('id', user.id)
    .single()
  if (profile?.role !== 'admin') return { ok: false, error: 'Only admins can send a test email.' }

  const to = profile.email || user.email
  if (!to) return { ok: false, error: 'Your admin account has no email address.' }

  const email = testEmail(profile.display_name?.trim() || to)
  const r = await sendEmail({ type: 'test', to, ...email, idempotencyKey: `test:${randomUUID()}` })
  return r.ok ? { ok: true, to, id: r.id } : r
}
