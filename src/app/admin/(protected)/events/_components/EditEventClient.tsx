'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Event } from '@/lib/supabase/types'
import type { SignupSummary } from '@/lib/signups/summary'
import EventForm from './EventForm'
import DeleteEventDialog from './DeleteEventDialog'

export default function EditEventClient({
  event,
  signupSummary,
}: {
  event: Event
  signupSummary: SignupSummary | null
}) {
  const router = useRouter()
  const [deleting, setDeleting] = useState(false)

  return (
    <div>
      <EventForm mode="edit" event={event} signupSummary={signupSummary} />

      <div className="evf-danger">
        <button type="button" className="evf-danger-btn" onClick={() => setDeleting(true)}>
          Delete this event
        </button>
      </div>

      {deleting && (
        <DeleteEventDialog
          event={event}
          onClose={() => setDeleting(false)}
          onDeleted={() => router.push('/admin/events?success=deleted')}
        />
      )}

      <style>{`
        .evf-danger { max-width: 720px; margin-top: 20px; padding-top: 20px; border-top: 1px dashed var(--color-border-strong); }
        .evf-danger-btn {
          background: none; border: 1px solid var(--color-kofc-red); color: var(--color-kofc-red);
          padding: 9px 16px; border-radius: 6px; font-size: 14px; font-weight: 600; cursor: pointer;
        }
        .evf-danger-btn:hover:not(:disabled) { background: #FDECEC; }
      `}</style>
    </div>
  )
}
