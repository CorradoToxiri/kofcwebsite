// Phone helpers shared by the public site and the volunteer sign-up form.

// Digits only; a leading US country code "1" on an 11-digit number is dropped.
// Mirrors the database's phone_digits() so the form and server agree.
export function phoneDigits(v: string): string {
  const d = v.replace(/\D/g, '')
  return /^1\d{10}$/.test(d) ? d.slice(1) : d
}

// A phone number needs at least 10 digits (area code + number).
export function isFullPhone(v: string): boolean {
  return phoneDigits(v).length >= 10
}

// "(201) 327-1313" -> "tel:+12013271313" (US numbers; anything else keeps its digits).
export function telHref(display: string): string {
  const d = phoneDigits(display)
  return d.length === 10 ? `tel:+1${d}` : `tel:${display.replace(/[^\d+]/g, '')}`
}
