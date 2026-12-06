export type Officer = {
  id: string
  full_name: string
  title: string
  sort_order: number
  category: 'officer' | 'trustee' | 'director'
  is_featured: boolean
  photo_url: string | null
  email: string | null
  phone: string | null
  bio: string | null
  is_published: boolean
  created_at: string
  updated_at: string
}

export type EventType =
  | 'council_meeting'
  | 'officers_meeting'
  | 'volunteer_activity'
  | 'social_event'
  | 'charity_event'
  | 'degree_ceremony'
  | 'other'

export type Event = {
  id: string
  slug: string
  title: string
  event_type: EventType
  starts_at: string
  ends_at: string | null
  location_name: string | null
  location_address: string | null
  location_map_url: string | null
  description: string | null
  hero_image_url: string | null
  signup_url: string | null
  signup_deadline: string | null
  signup_mode: SignupMode
  is_published: boolean
  created_at: string
  updated_at: string
}

// ── Volunteer sign-up (docs/SPEC-volunteer-signup.md, migration 031) ───────

export type SignupMode = 'none' | 'external' | 'internal'

export type Signup = {
  id: string
  event_id: string
  instructions: string | null      // volunteer instructions (not the event description)
  capacity: number | null          // overall limit when there are no spots; null = no limit
  email_required: boolean          // public form: email required (false = optional; default true for new sign-ups)
  phone_required: boolean          // public form: mobile phone required (false = optional; default true for new sign-ups)
  auto_reminder: boolean           // daily cron sends reminders + report the morning before a spot (042; default true)
  reminder_sent_at: string | null  // last MANUAL reminder (the automatic run never writes it)
  report_sent_at: string | null    // last report, manual or automatic
  created_at: string
  updated_at: string
}

// One row per sign-up per day the automatic-reminder job handled it (042).
export type SignupAutoRun = {
  signup_id: string
  run_date: string                 // "YYYY-MM-DD": the Eastern day whose spots were covered
  reminders_sent: number
  reminders_failed: number
  reminders_skipped_manual: boolean
  report_sent: boolean
  created_at: string
}

export type SignupSpot = {
  id: string
  signup_id: string
  name: string | null
  starts_at: string | null
  ends_at: string | null
  capacity: number | null          // null = no limit
  sort_order: number
  created_at: string
  updated_at: string
}

export type Volunteer = {
  id: string
  full_name: string
  email: string | null
  phone: string | null
  hidden: boolean                  // greyed in the directory, left out of the add-volunteer search (034)
  created_at: string
  updated_at: string
}

export type SignupRegistration = {
  id: string
  signup_id: string
  spot_id: string | null
  volunteer_id: string
  full_name: string                // name as typed at sign-up (shown publicly; the volunteer record may be newer)
  places: number                   // 1–4
  other_names: string | null
  note: string | null              // private note/question for organizers; never public
  source: 'public' | 'admin'
  created_at: string
  updated_at: string
}

export type Coordinator = {
  id: string
  full_name: string
  email: string
  hidden: boolean                  // out of all lists, no alerts/reports, not copied (034)
  created_at: string
}

export type SignupCoordinator = {
  signup_id: string
  coordinator_id: string
}

export type NewsPost = {
  id: string
  slug: string
  title: string
  summary: string | null
  body: string | null
  hero_image_url: string | null
  published_at: string | null
  is_published: boolean
  created_at: string
  updated_at: string
}

export type Activity = {
  id: string
  slug: string
  title: string
  short_description: string | null
  body: string | null
  hero_image_url: string | null
  sort_order: number
  is_published: boolean
  created_at: string
  updated_at: string
}

export type Charity = {
  id: string
  slug: string
  name: string
  short_description: string | null
  body: string | null
  logo_url: string | null
  photo_url: string | null
  external_url: string | null
  category: 'parish_major' | 'parish_minor' | 'external'
  sort_order: number
  is_published: boolean
  created_at: string
  updated_at: string
}

export type SiteSetting = {
  key: string
  value: string
  label: string
  section: 'annual_figures' | 'national_stats' | 'grand_knight'
  sort_order: number
  updated_at: string
}

export type Photo = {
  id: string
  storage_path: string
  caption: string | null
  alt_text: string | null
  taken_at: string | null
  activity_id: string | null
  charity_id: string | null
  event_id: string | null
  sort_order: number
  is_published: boolean
  created_at: string
}

// ── Public sign-up (migration 032) — returned by service_role-only functions ──

export type PublicRateLimit = {
  id: number
  key_hash: string
  action: string
  created_at: string
}

export type SignupState = 'open' | 'deadline' | 'started'

export type PublicSignupSpot = {
  id: string
  name: string | null
  starts_at: string | null
  ends_at: string | null
  capacity: number | null
  sort_order: number
  filled: number            // places, not registrations
  names: string[]           // "Joe Smith", "Mark Rossi +1"
}

// get_public_signup(slug). Contains no emails, phones, notes or other names.
export type PublicSignup = {
  event: {
    slug: string
    title: string
    starts_at: string
    ends_at: string | null
    location_name: string | null
    location_address: string | null
    location_map_url: string | null
    description: string | null
    signup_deadline: string | null
  }
  signup: {
    instructions: string | null
    capacity: number | null
    state: SignupState
    email_required: boolean
    phone_required: boolean
  }
  spots: PublicSignupSpot[]
  // Only when the sign-up has no spots: the whole event as one group.
  whole_event: { capacity: number | null; filled: number; names: string[] } | null
}

// register_for_signup(...)
export type RegisterResult =
  | {
      status: 'ok'
      registration_id: string
      places: number
      spot: { name: string | null; starts_at: string | null; ends_at: string | null } | null
    }
  | { status: 'rate_limited' | 'not_found' | 'spot_required' | 'already_registered' | 'full' }
  | { status: 'closed'; reason: 'deadline' | 'started' }
  | { status: 'invalid'; field: string; message: string }
  | { status: 'invalid_email' | 'email_required'; field: 'email' }
  | { status: 'invalid_phone' | 'phone_required'; field: 'phone' }
  | { status: 'not_enough_places'; places_left: number }
  // Someone with the same name is already on this spot; resend with
  // p_confirm_duplicate_name = true ("Sign up anyway") to go ahead.
  | { status: 'possible_duplicate_name'; name: string }

// ── Email + volunteer self-service (migration 033) ──

// Only the hash is stored; the raw token exists only in emails.
export type SignupManageToken = {
  id: string
  signup_id: string
  volunteer_id: string
  token_hash: string
  created_at: string
  last_used_at: string | null
}

export type EmailType =
  | 'confirmation' | 'updated' | 'manage_link' | 'coordinator_alert' | 'test'
  | 'event_cancelled' | 'event_rescheduled' | 'reminder' | 'report'

export type EmailLog = {
  id: string
  type: EmailType
  recipient: string | null
  subject: string | null
  signup_id: string | null
  registration_id: string | null
  event_title: string | null
  resend_id: string | null
  status: 'sent' | 'failed' | 'skipped'
  error: string | null
  idempotency_key: string | null
  attempt: number
  created_at: string
}

export type ManageSpot = {
  id: string
  name: string | null
  starts_at: string | null
  ends_at: string | null
  capacity: number | null
  sort_order: number
  filled: number
}

export type ManageRegistration = {
  id: string
  spot_id: string | null
  full_name: string
  places: number
  other_names: string | null
  note: string | null
  created_at: string
}

// manage_view(signup_id, volunteer_id) / resolve_manage_token(token).
// Only this volunteer's own details; spots carry counts, never names.
export type ManageView = {
  signup_id: string
  volunteer_id: string
  event: {
    slug: string
    title: string
    starts_at: string
    ends_at: string | null
    location_name: string | null
    location_address: string | null
    location_map_url: string | null
    is_published: boolean
  }
  signup: {
    instructions: string | null
    capacity: number | null
    filled: number
    email_required: boolean
    phone_required: boolean
    editable: boolean            // until the event starts
  }
  spots: ManageSpot[]
  volunteer: { full_name: string; email: string | null; phone: string | null }
  registrations: ManageRegistration[]
}

// signup_coverage(): one spot, or the whole event (spot_id null).
export type Coverage = {
  spot_id: string | null
  name: string | null
  starts_at: string | null
  ends_at: string | null
  capacity: number | null
  filled: number
}

export type RegistrationSnapshot = {
  spot_id: string | null
  full_name: string
  places: number
  other_names: string | null
  note: string | null
}

// create_manage_token(signup_id, volunteer_id)
export type CreateTokenResult =
  | { status: 'ok'; token: string }
  | { status: 'not_found' | 'no_email' }

type TokenCommon = { status: 'invalid_token' | 'not_found' | 'closed' }

// update_registration_via_token(...)
export type UpdateRegistrationResult =
  | {
      status: 'ok'
      signup_id: string
      volunteer_id: string
      registration_id: string
      before: RegistrationSnapshot
      after: RegistrationSnapshot
      coverage: { before: Coverage; after?: Coverage }
    }
  | TokenCommon
  | { status: 'spot_required' | 'already_registered' | 'full' }
  | { status: 'invalid'; field: string; message: string }
  | { status: 'not_enough_places'; places_left: number }

// cancel_registration_via_token(...)
export type CancelRegistrationResult =
  | {
      status: 'ok'
      signup_id: string
      volunteer_id: string
      registration_id: string
      before: RegistrationSnapshot
      coverage: { before: Coverage }
    }
  | TokenCommon

// update_phone_via_token(...)
export type UpdatePhoneResult =
  | { status: 'ok'; phone: string | null }
  | { status: 'invalid_token' | 'closed' }
  | { status: 'invalid_phone' | 'phone_required'; field: 'phone' }

// request_manage_link(...). The page shows the same answer for every status.
export type RequestManageLinkResult =
  | { status: 'ok'; token: string; signup_id: string; volunteer_id: string }
  | { status: 'rate_limited' | 'invalid_email' | 'none' | 'no_email' | 'not_found' }

// ── Admin volunteer tools (034) ──────────────────────────────────────────────

export type AdminInputProblem =
  | { status: 'invalid'; field: 'name' | 'places' | 'other_names' | 'note'; message: string }
  | { status: 'invalid_email'; field: 'email' }
  | { status: 'invalid_phone'; field: 'phone' }

export type OverCapacity = { status: 'over_capacity'; capacity: number; filled: number; after: number; spot_id: string | null }

export type AdminAddResult =
  | { status: 'ok'; registration_id: string; volunteer_id: string; matched: 'email' | 'phone' | 'new' }
  | { status: 'forbidden' | 'not_found' | 'spot_required' | 'already_registered' }
  | { status: 'possible_duplicate_name'; name: string }
  | OverCapacity
  | AdminInputProblem

export type AdminUpdateResult =
  | { status: 'ok'; registration_id: string; volunteer_id: string }
  | { status: 'forbidden' | 'not_found' | 'spot_required' | 'already_registered' | 'email_taken' }
  | { status: 'possible_duplicate_name'; name: string }
  | OverCapacity
  | AdminInputProblem

export type AdminRemoveResult = { status: 'ok' | 'forbidden' | 'not_found' }

export type AdminVolunteerUpdateResult =
  | { status: 'ok' | 'forbidden' | 'not_found' | 'email_taken' }
  | AdminInputProblem

export type VolunteerSearchHit = { id: string; full_name: string; email: string | null; phone: string | null }

export type CoordinatorHiddenResult = { status: 'ok'; unticked: number } | { status: 'forbidden' | 'not_found' }
