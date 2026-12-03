Result of Query 1

| column_name      | data_type                | is_nullable | column_default    |
| ---------------- | ------------------------ | ----------- | ----------------- |
| id               | uuid                     | NO          | gen_random_uuid() |
| slug             | text                     | NO          | null              |
| title            | text                     | NO          | null              |
| event_type       | text                     | NO          | null              |
| starts_at        | timestamp with time zone | NO          | null              |
| ends_at          | timestamp with time zone | YES         | null              |
| location_name    | text                     | YES         | null              |
| location_address | text                     | YES         | null              |
| location_map_url | text                     | YES         | null              |
| description      | text                     | YES         | null              |
| hero_image_url   | text                     | YES         | null              |
| signup_url       | text                     | YES         | null              |
| signup_deadline  | timestamp with time zone | YES         | null              |
| is_published     | boolean                  | NO          | true              |
| created_at       | timestamp with time zone | NO          | now()             |
| updated_at       | timestamp with time zone | NO          | now()             |

Result of query 2

| conname                 | pg_get_constraintdef                                                                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| events_event_type_check | CHECK ((event_type = ANY (ARRAY['council_meeting'::text, 'officers_meeting'::text, 'volunteer_activity'::text, 'social_event'::text, 'charity_event'::text, 'degree_ceremony'::text, 'other'::text]))) |
| events_pkey             | PRIMARY KEY (id)                                                                                                                                                                                       |
| events_slug_key         | UNIQUE (slug)                                                                                                                                                                                          |

Result of Query 3

| tgname                |
| --------------------- |
| trg_events_updated_at |

| policyname         | cmd    | qual                                  | with_check |
| ------------------ | ------ | ------------------------------------- | ---------- |
| events_admin_write | ALL    | is_admin()                            | is_admin() |
| events_public_read | SELECT | ((is_published = true) OR is_admin()) | null       |

| proname        |
| -------------- |
| is_admin       |
| set_updated_at |

