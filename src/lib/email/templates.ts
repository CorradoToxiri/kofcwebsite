import 'server-only'
import type { Coverage, ManageView } from '@/lib/supabase/types'
import { formatEventWhen } from '@/lib/signups/format'
import { coverageLine, orderedRegistrations, spotTitle, spotWhen } from '@/lib/signups/manage'
import { peopleLabel } from '@/lib/signups/counts'

// Email templates (spec §7). Every email goes through layout() and the
// component helpers below, so each one gets the same client fixes:
//
// - Table layout with padding on <td> and bgcolor attributes: desktop Outlook
//   (Word rendering engine) ignores padding/background on <div>, display:block
//   on inline elements, and border-radius.
// - [if mso] conditional comments: a fixed 600px wrapper, Arial instead of the
//   Times fallback, and a VML button. Other clients never see them, so the
//   look in Gmail and on iPhone stays as designed.
// - Apple Mail: format-detection meta + x-apple-data-detectors reset, so dates
//   and addresses aren't turned into blue links.
// - Images: the logo is a PNG at the production URL (never localhost, data:
//   URIs or SVG), with explicit size and alt text.
//
// Plain-text versions alongside. Times are America/New_York (format.ts).

export type RenderedEmail = { subject: string; html: string; text: string }

const NAVY = '#003087'
const GOLD = '#F2A900'
const INK = '#1A1A1A'
const MUTED = '#5A6478'
const BORDER = '#D9DEE5'
const WARM = '#F6EFDC'
const CARD = '#F5F7FA'
const PAGE_BG = '#F3F4F6'
const LABEL_GOLD = '#8A6200'
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
const SERIF = "Georgia, 'Times New Roman', serif"
const COUNCIL = 'Knights of Columbus · Council 6033'
const DEFAULT_FOOTER = 'Questions? Just reply to this email.'

// Images in emails are always loaded from the live site: a localhost or
// preview URL only works on the machine (or session) that sent the email.
const EMAIL_ASSET_BASE = 'https://www.kofc6033.org'
// 120×120 (3× its 40px display size, sharp on phones), optimized for email.
export const LOGO_URL = `${EMAIL_ASSET_BASE}/kofc-email-emblem.png`

export function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// Escaped, with line breaks kept.
function escLines(s: string): string {
  return esc(s).replace(/\r?\n/g, '<br>')
}

// ── Building blocks ──────────────────────────────────────────────────────────

const TABLE = 'role="presentation" cellpadding="0" cellspacing="0" border="0"'

// Fixed pixel line-heights (mso-line-height-rule) so Outlook matches.
function text(size: number, extra = ''): string {
  return `font-family:${FONT};font-size:${size}px;line-height:${Math.round(size * 1.5)}px;mso-line-height-rule:exactly;color:${INK};${extra}`
}

function p(html: string, style = ''): string {
  return `<p style="margin:0 0 14px;${text(16)}${style}">${html}</p>`
}

function link(label: string, url: string, style = ''): string {
  return `<a href="${esc(url)}" style="color:${NAVY};font-weight:600;${style}">${esc(label)}</a>`
}

function spacer(h: number): string {
  return `<tr><td height="${h}" style="height:${h}px;line-height:${h}px;font-size:0;mso-line-height-rule:exactly;">&nbsp;</td></tr>`
}

// Style of a small uppercase label, e.g. "YOUR SIGN-UP".
function label(color = MUTED): string {
  return `font-family:${FONT};font-size:13px;line-height:18px;mso-line-height-rule:exactly;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:${color};`
}

function sectionTitle(s: string): string {
  return `<table ${TABLE} width="100%"><tr><td style="${label()}padding:0 0 8px;">${esc(s)}</td></tr></table>`
}

// Shaded card (event details).
function card(html: string, margin = '0 0 18px'): string {
  return `<table ${TABLE} width="100%" style="margin:${margin};">
<tr><td bgcolor="${CARD}" style="background-color:${CARD};padding:14px 16px;border-radius:8px;${text(16)}">${html}</td></tr></table>`
}

// Outlined cards, one per item, 8px apart.
function outlinedCards(items: string[], margin = '0 0 10px'): string {
  const rows = items.map(
    (html, i) => `${i > 0 ? spacer(8) : ''}<tr><td style="padding:12px 14px;border:1px solid ${BORDER};border-radius:8px;${text(16)}">${html}</td></tr>`,
  )
  return `<table ${TABLE} width="100%" style="margin:${margin};">${rows.join('\n')}</table>`
}

// Warm box with a gold left accent and a label on its own row ("For
// volunteers", a coordinator's message, the admin's note). The accent is its
// own narrow cell so Outlook draws it.
function accentBox(heading: string, html: string, margin = '8px 0 14px'): string {
  return `<table ${TABLE} width="100%" style="margin:${margin};">
<tr>
<td width="4" rowspan="2" bgcolor="${GOLD}" style="width:4px;background-color:${GOLD};border-radius:6px 0 0 6px;font-size:0;line-height:0;">&nbsp;</td>
<td bgcolor="${WARM}" style="background-color:${WARM};padding:12px 14px 2px;border-radius:0 6px 0 0;${label(LABEL_GOLD)}">${esc(heading)}</td>
</tr>
<tr><td bgcolor="${WARM}" style="background-color:${WARM};padding:2px 14px 12px;border-radius:0 0 6px 0;${text(16)}">${html}</td></tr>
</table>`
}

// Bulletproof button: VML roundrect for desktop Outlook, the normal styled
// link everywhere else.
function button(labelText: string, url: string): string {
  const width = Math.min(540, Math.max(220, Math.round(labelText.length * 9.6 + 60)))
  const href = esc(url)
  return `<!--[if mso]>
<table ${TABLE}><tr><td style="padding:22px 0 8px;">
<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${href}" style="height:50px;v-text-anchor:middle;width:${width}px;" arcsize="16%" stroke="f" fillcolor="${NAVY}">
<w:anchorlock/>
<center style="color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:17px;font-weight:bold;">${esc(labelText)}</center>
</v:roundrect>
</td></tr></table>
<![endif]-->
<!--[if !mso]><!-->
<table ${TABLE} style="margin:22px 0 8px;">
<tr><td bgcolor="${NAVY}" style="border-radius:8px;background:${NAVY};">
<a href="${href}" style="display:inline-block;padding:14px 26px;font-family:${FONT};font-size:17px;line-height:22px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px;">${esc(labelText)}</a>
</td></tr></table>
<!--<![endif]-->`
}

// Thin rule with a small heading under it ("Volunteer contact info").
function separatorHeading(heading: string): string {
  return `<table ${TABLE} width="100%" style="margin:10px 0 10px;">
<tr><td style="border-top:1px solid ${BORDER};font-size:0;line-height:0;height:1px;">&nbsp;</td></tr>
<tr><td style="padding:14px 0 0;${label()}">${esc(heading)}</td></tr>
</table>`
}

// Bulleted list as a table (Outlook mangles <ul> indentation).
function bullets(items: string[]): string {
  const rows = items.map(
    (s) => `<tr><td width="18" valign="top" style="width:18px;${text(16)}">&bull;</td><td valign="top" style="${text(16)}padding:0 0 4px;">${esc(s)}</td></tr>`,
  )
  return `<table ${TABLE} width="100%" style="margin:0 0 14px;">${rows.join('')}</table>`
}

function layout(opts: { preheader: string; heading: string; body: string; footer?: string }): string {
  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(opts.heading)}</title>
<!--[if mso]>
<noscript><xml><o:OfficeDocumentSettings><o:AllowPNG/><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript>
<style>
table, td, p, a, span, li { font-family: Arial, Helvetica, sans-serif !important; }
h1, .serif { font-family: Georgia, 'Times New Roman', serif !important; }
table { border-collapse: collapse; mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
</style>
<![endif]-->
<style>
a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; font-size: inherit !important;
  font-family: inherit !important; font-weight: inherit !important; line-height: inherit !important; }
</style>
</head>
<body style="margin:0;padding:0;background:${PAGE_BG};word-spacing:normal;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${esc(opts.preheader)}</div>
<table ${TABLE} width="100%" bgcolor="${PAGE_BG}" style="background:${PAGE_BG};">
<tr><td align="center" style="padding:20px 10px;">
<!--[if mso]><table ${TABLE} width="600" align="center"><tr><td width="600"><![endif]-->
<table ${TABLE} width="100%" bgcolor="#ffffff" style="max-width:600px;background:#ffffff;border-radius:10px;overflow:hidden;font-family:${FONT};">
<tr><td bgcolor="${NAVY}" style="background:${NAVY};border-bottom:3px solid ${GOLD};padding:14px 20px;">
<table ${TABLE} bgcolor="${NAVY}" style="background:${NAVY};"><tr>
<td width="40" bgcolor="${NAVY}" style="width:40px;background:${NAVY};"><img src="${LOGO_URL}" width="40" height="40" alt="Knights of Columbus" border="0" style="display:block;border:0;outline:none;text-decoration:none;width:40px;height:40px;color:#ffffff;font-size:11px;"></td>
<td class="serif" bgcolor="${NAVY}" style="padding-left:12px;background:${NAVY};font-family:${SERIF};font-size:17px;line-height:22px;mso-line-height-rule:exactly;font-weight:600;color:#ffffff;">${esc(COUNCIL)}</td>
</tr></table></td></tr>
<tr><td style="padding:24px 22px 8px;">
<h1 style="margin:0 0 16px;font-family:${SERIF};font-size:24px;line-height:30px;mso-line-height-rule:exactly;font-weight:bold;color:${NAVY};">${esc(opts.heading)}</h1>
${opts.body}
</td></tr>
<tr><td style="padding:16px 22px 22px;border-top:1px solid ${BORDER};font-family:${FONT};font-size:13px;line-height:20px;mso-line-height-rule:exactly;color:${MUTED};">
${esc(COUNCIL)}<br>${esc(opts.footer ?? DEFAULT_FOOTER)}
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`
}

function textFooter(footer = DEFAULT_FOOTER): string[] {
  return ['', '--', COUNCIL, footer]
}

// ── Event block ──────────────────────────────────────────────────────────────

type EventInfo = ManageView['event']

function eventHtml(e: EventInfo): string {
  const where = [e.location_name, e.location_address].filter(Boolean) as string[]
  return card(
    `<strong style="font-size:17px;color:${NAVY};">${esc(e.title)}</strong><br>
${esc(formatEventWhen(e.starts_at, e.ends_at))}
${where.length ? `<br><span style="color:${MUTED};">${where.map(esc).join('<br>')}</span>` : ''}`,
  )
}

function eventText(e: EventInfo): string {
  return [e.title, formatEventWhen(e.starts_at, e.ends_at), e.location_name, e.location_address]
    .filter(Boolean)
    .join('\n')
}

// ── This person's sign-ups ───────────────────────────────────────────────────

function summaryParts(view: ManageView) {
  const multi = view.spots.length > 0
  return orderedRegistrations(view).map(({ reg, spot }) => ({
    title: multi ? spotTitle(spot, view.event.title) : null,
    when: spotWhen(spot, view.event),
    people: peopleLabel(reg.places),
    otherNames: reg.other_names,
    name: reg.full_name,
    note: reg.note,
  }))
}

function summaryHtml(view: ManageView, heading = 'Your sign-up'): string {
  const items = summaryParts(view).map((r) =>
    [
      r.title ? `<strong style="color:${NAVY};">${esc(r.title)}</strong>` : '',
      esc(r.when),
      `Name: ${esc(r.name)}`,
      `People: ${esc(r.people)}${r.otherNames ? ` (with ${esc(r.otherNames)})` : ''}`,
      r.note ? `Your note: ${escLines(r.note)}` : '',
    ]
      .filter(Boolean)
      .join('<br>'),
  )
  return sectionTitle(heading) + outlinedCards(items)
}

function summaryText(view: ManageView): string {
  return summaryParts(view)
    .map((r) =>
      [
        r.title ? `- ${r.title}` : null,
        `${r.title ? '  ' : '- '}${r.when}`,
        `  Name: ${r.name}`,
        `  People: ${r.people}${r.otherNames ? ` (with ${r.otherNames})` : ''}`,
        r.note ? `  Your note: ${r.note.replace(/\r?\n/g, ' ')}` : null,
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n\n')
}

function instructionsHtml(view: ManageView): string {
  if (!view.signup.instructions) return ''
  return accentBox('For volunteers', escLines(view.signup.instructions), '8px 0 6px')
}

const PUBLIC_PAGE_LABEL = "View the sign-up page — see who's signed up or join another spot"

function publicPageHtml(view: ManageView, url: string): string {
  return view.event.is_published ? p(link(PUBLIC_PAGE_LABEL, url), 'margin-top:14px;') : ''
}

function publicPageText(view: ManageView, url: string): string[] {
  return view.event.is_published ? ['', `${PUBLIC_PAGE_LABEL}:`, url] : []
}

// ── Volunteer emails ─────────────────────────────────────────────────────────

export type VolunteerEmailKind = 'confirmation' | 'updated' | 'manage_link'

export function volunteerEmail(
  kind: VolunteerEmailKind,
  view: ManageView,
  links: { manage: string; publicPage: string },
): RenderedEmail {
  const title = view.event.title
  const none = view.registrations.length === 0

  let subject: string
  let heading: string
  let intro: string
  switch (kind) {
    case 'confirmation':
      subject = `You're signed up: ${title}`
      heading = "You're signed up!"
      intro = `You — or someone on your behalf — signed up for ${title}. Here are the details.`
      break
    case 'updated':
      if (none) {
        subject = `You're no longer signed up: ${title}`
        heading = "You're no longer signed up"
        intro = `You're no longer signed up for ${title}. If that's a mistake, you can sign up again on the sign-up page.`
      } else {
        subject = `Your sign-up was updated: ${title}`
        heading = 'Your sign-up was updated'
        intro = `Your sign-up for ${title} was changed. Here's how it stands now.`
      }
      break
    case 'manage_link':
      subject = `Your link to change or cancel: ${title}`
      heading = 'Your sign-up link'
      intro = none
        ? `You're not signed up for any spots for ${title} right now.`
        : `Here's your link to change or cancel your sign-up for ${title}.`
      break
  }

  const changeLabel = 'Change or cancel my sign-up'
  const showChange = !none && view.signup.editable
  const notYou =
    kind === 'confirmation' ? "If you didn't expect this, you can cancel with the button above." : ''

  const html = layout({
    preheader: intro,
    heading,
    body: [
      p(esc(intro)),
      eventHtml(view.event),
      none ? '' : summaryHtml(view),
      none ? '' : instructionsHtml(view),
      showChange ? button(changeLabel, links.manage) : '',
      notYou ? p(esc(notYou), `font-size:14px;line-height:21px;color:${MUTED};`) : '',
      publicPageHtml(view, links.publicPage),
    ].join('\n'),
  })

  const plain = [
    heading,
    '',
    intro,
    '',
    eventText(view.event),
    ...(none ? [] : ['', 'YOUR SIGN-UP', summaryText(view)]),
    ...(!none && view.signup.instructions ? ['', 'FOR VOLUNTEERS', view.signup.instructions] : []),
    ...(showChange ? ['', `${changeLabel}:`, links.manage] : []),
    ...(notYou ? ['', notYou] : []),
    ...publicPageText(view, links.publicPage),
    ...textFooter(),
  ].join('\n')

  return { subject, html, text: plain }
}

// ── Event notices from the admin (spec §7) ───────────────────────────────────

function adminMessageHtml(message: string | null): string {
  return message ? accentBox('Message from the organizers', escLines(message), '4px 0 16px') : ''
}

function adminMessageText(message: string | null): string[] {
  return message ? ['', 'MESSAGE FROM THE ORGANIZERS', message] : []
}

// Sent BEFORE the event is deleted, so `view` still shows the person's spots
// as they were. No manage link: it stops working once the event is gone.
export function eventCancelledEmail(view: ManageView, message: string | null): RenderedEmail {
  const title = view.event.title
  const subject = `${title} has been cancelled`
  const intro = `We're sorry — ${title} has been cancelled. You were signed up to help; there's nothing you need to do.`
  const html = layout({
    preheader: intro,
    heading: subject,
    body: [
      p(esc(intro)),
      adminMessageHtml(message),
      eventHtml(view.event),
      summaryHtml(view, 'You were signed up for'),
      p('Thank you for volunteering.', 'margin-top:10px;'),
    ].join('\n'),
  })
  const plain = [
    subject,
    '',
    intro,
    ...adminMessageText(message),
    '',
    eventText(view.event),
    '',
    'YOU WERE SIGNED UP FOR',
    summaryText(view),
    '',
    'Thank you for volunteering.',
    ...textFooter(),
  ].join('\n')
  return { subject, html, text: plain }
}

// Sent AFTER the event is saved and its spots moved, so `view` has the final
// date/time and spot times.
export function eventRescheduledEmail(
  view: ManageView,
  links: { manage: string; publicPage: string },
  message: string | null,
): RenderedEmail {
  const title = view.event.title
  const subject = `${title} has a new date/time`
  const intro = `${title} has a new date/time. Here are the updated details and your sign-up.`
  const changeLabel = "Can't make it anymore? Change or cancel"
  const showChange = view.registrations.length > 0 && view.signup.editable
  const html = layout({
    preheader: `New date/time: ${formatEventWhen(view.event.starts_at, view.event.ends_at)}`,
    heading: subject,
    body: [
      p(esc(intro)),
      adminMessageHtml(message),
      eventHtml(view.event),
      summaryHtml(view),
      instructionsHtml(view),
      showChange ? button(changeLabel, links.manage) : '',
      publicPageHtml(view, links.publicPage),
    ].join('\n'),
  })
  const plain = [
    subject,
    '',
    intro,
    ...adminMessageText(message),
    '',
    eventText(view.event),
    '',
    'YOUR SIGN-UP',
    summaryText(view),
    ...(view.signup.instructions ? ['', 'FOR VOLUNTEERS', view.signup.instructions] : []),
    ...(showChange ? ['', `${changeLabel}:`, links.manage] : []),
    ...publicPageText(view, links.publicPage),
    ...textFooter(),
  ].join('\n')
  return { subject, html, text: plain }
}

const ALERT_FOOTER = 'You get this because you coordinate this sign-up.'

// ── Reminder (spec §9) ───────────────────────────────────────────────────────

// One per person: event details, all their spots, instructions, the admin's
// message, the manage link and the sign-up page link.
export function reminderEmail(
  view: ManageView,
  links: { manage: string; publicPage: string },
  message: string | null,
): RenderedEmail {
  const title = view.event.title
  const when = formatEventWhen(view.event.starts_at, view.event.ends_at)
  const subject = `Reminder: ${title} — ${when.split(' · ')[0]}`
  const intro = `This is a reminder that you're signed up to help with ${title}. Thank you!`
  const changeLabel = "Can't make it anymore? Change or cancel"
  const showChange = view.registrations.length > 0 && view.signup.editable
  const html = layout({
    preheader: `${title}: ${when}`,
    heading: 'See you soon!',
    body: [
      p(esc(intro)),
      adminMessageHtml(message),
      eventHtml(view.event),
      summaryHtml(view),
      instructionsHtml(view),
      showChange ? button(changeLabel, links.manage) : '',
      publicPageHtml(view, links.publicPage),
    ].join('\n'),
  })
  const plain = [
    'See you soon!',
    '',
    intro,
    ...adminMessageText(message),
    '',
    eventText(view.event),
    '',
    'YOUR SIGN-UP',
    summaryText(view),
    ...(view.signup.instructions ? ['', 'FOR VOLUNTEERS', view.signup.instructions] : []),
    ...(showChange ? ['', `${changeLabel}:`, links.manage] : []),
    ...publicPageText(view, links.publicPage),
    ...textFooter(),
  ].join('\n')
  return { subject, html, text: plain }
}

// ── Report to coordinators (spec §9) ─────────────────────────────────────────

export type ReportRow = {
  name: string
  places: number
  otherNames: string | null
  email: string | null
  phone: string | null
  note: string | null
}

export type ReportGroup = {
  title: string | null       // spot name; null for a sign-up without spots
  when: string | null        // spot date/time
  count: string              // "3 of 5 filled" / "4 signed up"
  rows: ReportRow[]
}

export type ReportInput = {
  event: { title: string; starts_at: string; ends_at: string | null; location_name: string | null; location_address: string | null }
  groups: ReportGroup[]
  total: string              // "12 of 15 places filled" / "12 people signed up"
}

const DASH = '—'

function reportTable(rows: ReportRow[]): string {
  if (rows.length === 0) return p('No one signed up yet.', `color:${MUTED};`)
  const th = (t: string) => `<th align="left" bgcolor="${CARD}" style="background-color:${CARD};padding:7px 8px;border:1px solid ${BORDER};font-family:${FONT};font-size:13px;line-height:18px;color:${MUTED};font-weight:700;">${t}</th>`
  const td = (t: string) => `<td valign="top" style="padding:7px 8px;border:1px solid ${BORDER};font-family:${FONT};font-size:14px;line-height:20px;color:${INK};">${t}</td>`
  const v = (x: string | null | undefined) => (x && x.trim() ? escLines(x) : `<span style="color:${MUTED};">${DASH}</span>`)
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;margin:0 0 18px;">
<tr>${['Name', 'People', 'Other names', 'Email', 'Phone', 'Note'].map(th).join('')}</tr>
${rows.map((r) => `<tr>${[v(r.name), String(r.places), v(r.otherNames), v(r.email), v(r.phone), v(r.note)].map(td).join('')}</tr>`).join('\n')}
</table>`
}

// intro: an optional first line, e.g. the automatic run's "Sent
// automatically — spots coming up tomorrow, Saturday, February 28." (042)
export function reportEmail(r: ReportInput, intro?: string | null): RenderedEmail {
  const when = formatEventWhen(r.event.starts_at, r.event.ends_at)
  const where = [r.event.location_name, r.event.location_address].filter(Boolean) as string[]
  const subject = `Volunteer report: ${r.event.title} — ${when.split(' · ')[0]}`
  const html = layout({
    preheader: `${r.total}. The full list is attached as a spreadsheet (CSV).`,
    heading: 'Volunteer report',
    footer: ALERT_FOOTER,
    body: [
      intro ? p(esc(intro)) : '',
      card(`<strong style="font-size:17px;color:${NAVY};">${esc(r.event.title)}</strong><br>${esc(when)}${where.length ? `<br><span style="color:${MUTED};">${where.map(esc).join('<br>')}</span>` : ''}`),
      p(`<strong>${esc(r.total)}</strong>`),
      ...r.groups.map((g) =>
        (g.title || g.when
          ? `<table ${TABLE} width="100%"><tr><td style="${text(16)}padding:6px 0 6px;"><strong style="color:${NAVY};">${esc(g.title ?? g.when ?? '')}</strong>${g.title && g.when ? ` <span style="color:${MUTED};">· ${esc(g.when)}</span>` : ''} <span style="color:${MUTED};">· ${esc(g.count)}</span></td></tr></table>`
          : '') + reportTable(g.rows),
      ),
      p('The same list is attached as a spreadsheet (CSV) that opens in Excel.', `font-size:14px;line-height:21px;color:${MUTED};`),
    ].join('\n'),
  })
  const plain = [
    'Volunteer report',
    '',
    ...(intro ? [intro, ''] : []),
    r.event.title,
    when,
    ...where,
    '',
    r.total,
    ...r.groups.flatMap((g) => [
      '',
      [g.title ?? g.when, g.title && g.when ? g.when : null, g.count].filter(Boolean).join(' · ').toUpperCase(),
      ...(g.rows.length === 0
        ? ['  No one signed up yet.']
        : g.rows.map((x) =>
            `- ${x.name} (${x.places})${x.otherNames ? ` with ${x.otherNames}` : ''} · ${x.email ?? DASH} · ${x.phone ?? DASH}${x.note ? ` · Note: ${x.note.replace(/\r?\n/g, ' ')}` : ''}`)),
    ]),
    '',
    'The same list is attached as a spreadsheet (CSV).',
    ...textFooter(ALERT_FOOTER),
  ].join('\n')
  return { subject, html, text: plain }
}

// ── Coordinator alerts (spec §10) ────────────────────────────────────────────

export type AlertInput = {
  eventTitle: string
  who: string                          // registration name
  volunteer: { email: string | null; phone: string | null }
  changes: string[]                    // "Cancelled: Room Setup (Sat, Jan 16 · 7:30 AM) — 2 people."
  coverage: Coverage | null            // the spot that lost coverage
  note: { text: string; spot: string } | null
  cancelMessage?: string | null        // typed in the cancel confirmation (never stored)
  earlierNote?: string | null          // the cancelled registration's note, for context
}

export function coordinatorAlert(a: AlertInput): RenderedEmail {
  const drop = a.changes.length > 0
  const message = a.note ?? (a.cancelMessage ? { text: a.cancelMessage } : null)
  const subject = drop
    ? message
      ? `Coverage change + message from ${a.who} — ${a.eventTitle}`
      : `Coverage change — ${a.eventTitle}`
    : `Message from ${a.who} — ${a.eventTitle}`
  const heading = drop ? `${a.who} changed their sign-up` : `You have a message from ${a.who}`

  const telHref = a.volunteer.phone ? `tel:${a.volunteer.phone.replace(/[^\d+]/g, '')}` : ''
  const contactHtml = [
    `<strong>${esc(a.who)}</strong>`,
    a.volunteer.email ? `Email: ${link(a.volunteer.email, `mailto:${a.volunteer.email}`, 'font-weight:400;')}` : '',
    a.volunteer.phone ? `Phone: ${link(a.volunteer.phone, telHref, 'font-weight:400;')}` : '',
    !a.volunteer.email && !a.volunteer.phone ? 'No contact details on file.' : '',
  ].filter(Boolean)
  const contactText = [
    a.who,
    a.volunteer.email ? `Email: ${a.volunteer.email}` : null,
    a.volunteer.phone ? `Phone: ${a.volunteer.phone}` : null,
    !a.volunteer.email && !a.volunteer.phone ? 'No contact details on file.' : null,
  ].filter(Boolean) as string[]

  const html = layout({
    preheader: drop ? a.changes.join(' ') : `${a.who}: ${a.note?.text ?? ''}`,
    heading,
    footer: ALERT_FOOTER,
    body: [
      // Event title only: the spot lines below carry the dates and times.
      card(`<strong style="font-size:17px;color:${NAVY};">${esc(a.eventTitle)}</strong>`),
      drop ? bullets(a.changes) : '',
      a.coverage ? p(`<strong>${esc(coverageLine(a.coverage))}</strong>`) : '',
      a.note
        ? accentBox('Message', `<span style="color:${MUTED};">${esc(a.note.spot)}</span><br>${escLines(a.note.text)}`, '4px 0 14px')
        : '',
      a.cancelMessage ? accentBox(`Message from ${a.who}`, escLines(a.cancelMessage), '4px 0 14px') : '',
      a.earlierNote ? accentBox('Earlier note', escLines(a.earlierNote), '4px 0 14px') : '',
      separatorHeading('Volunteer contact info'),
      p(contactHtml.join('<br>')),
      a.volunteer.email ? p('Reply to this email to answer them directly.', `font-size:14px;line-height:21px;color:${MUTED};`) : '',
    ].join('\n'),
  })

  const plain = [
    heading,
    '',
    a.eventTitle,
    ...(drop ? ['', ...a.changes.map((c) => `- ${c}`)] : []),
    ...(a.coverage ? ['', coverageLine(a.coverage)] : []),
    ...(a.note ? ['', `MESSAGE (${a.note.spot}):`, a.note.text] : []),
    ...(a.cancelMessage ? ['', `MESSAGE FROM ${a.who.toUpperCase()}:`, a.cancelMessage] : []),
    ...(a.earlierNote ? ['', 'EARLIER NOTE:', a.earlierNote] : []),
    '',
    '----',
    'VOLUNTEER CONTACT INFO',
    ...contactText,
    ...(a.volunteer.email ? ['', 'Reply to this email to answer them directly.'] : []),
    ...textFooter(ALERT_FOOTER),
  ].join('\n')

  return { subject, html, text: plain }
}

// ── Admin test email ─────────────────────────────────────────────────────────

export function testEmail(sentBy: string): RenderedEmail {
  const when = new Date().toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' })
  const intro = `This is a test email from the council website, sent from the admin portal by ${sentBy} on ${when}.`
  const reply = 'If you can read this, email sending works. Replies to this email go to the council inbox.'
  return {
    subject: 'Test email from the council website',
    html: layout({ preheader: intro, heading: 'Test email', body: p(esc(intro)) + p(esc(reply)) }),
    text: ['Test email', '', intro, '', reply, ...textFooter()].join('\n'),
  }
}
