import 'server-only'
import { createHmac } from 'node:crypto'
import { headers } from 'next/headers'

// The rate limiter stores a keyed hash of the client IP, never the IP itself.
// HMAC (not a plain hash) so the stored values can't be reversed by hashing
// every possible IPv4 address. Keyed with the service-role key, which is
// already a server-only secret.
export async function clientRateKey(): Promise<string | null> {
  const h = await headers()
  // Vercel sets x-forwarded-for (client first); x-real-ip as a fallback.
  const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip')?.trim() || null
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!ip || !secret) return null
  return createHmac('sha256', secret).update(`rate:${ip}`).digest('hex')
}

// Per-email limiter key ("Lost your link?"): a keyed hash of the normalized
// address, so the rate-limit table never holds email addresses.
export function emailRateKey(email: string): string | null {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY
  const normalized = email.trim().toLowerCase()
  if (!secret || !normalized) return null
  return createHmac('sha256', secret).update(`email:${normalized}`).digest('hex')
}
