import 'server-only'
import { createHmac } from 'node:crypto'
import { headers } from 'next/headers'
import { supabaseSecretKey } from '@/lib/supabase/env'

// The rate limiter stores a keyed hash of the client IP, never the IP itself.
// HMAC (not a plain hash) so the stored values can't be reversed by hashing
// every possible IPv4 address. Keyed with the Supabase secret key, which is
// already a server-only secret.
export async function clientRateKey(): Promise<string | null> {
  const h = await headers()
  // Vercel sets x-forwarded-for (client first); x-real-ip as a fallback.
  const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip')?.trim() || null
  if (!ip) return null
  return createHmac('sha256', supabaseSecretKey()).update(`rate:${ip}`).digest('hex')
}

// Per-email limiter key ("Lost your link?"): a keyed hash of the normalized
// address, so the rate-limit table never holds email addresses.
export function emailRateKey(email: string): string | null {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return null
  return createHmac('sha256', supabaseSecretKey()).update(`email:${normalized}`).digest('hex')
}
