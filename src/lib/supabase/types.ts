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
  reminder_sent_at: string | null
  report_sent_at: string | null
  created_at: string
  updated_at: string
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
  created_at: string
  updated_at: string
}

export type SignupRegistration = {
  id: string
  signup_id: string
  spot_id: string | null
  volunteer_id: string
  places: number                   // 1–4
  other_names: string | null
  note: string | null              // private note/question for organizers; never public
  edit_token_hash: string | null
  source: 'public' | 'admin'
  created_at: string
  updated_at: string
}

export type Coordinator = {
  id: string
  full_name: string
  email: string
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
