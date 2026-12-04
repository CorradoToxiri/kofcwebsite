'use client'

// Close the sign-up tab. Browsers only let a page close a tab the site opened
// itself (the calendar's "Sign up" button); when it refuses — e.g. the page
// came from a text message, or the tab has navigated — go to the calendar.
export default function CloseButton() {
  function close() {
    window.close()
    window.setTimeout(() => {
      if (!window.closed) window.location.assign('/calendar')
    }, 300)
  }

  return (
    <button type="button" className="vlay-close" onClick={close}>
      <span aria-hidden="true">✕</span> Close
    </button>
  )
}
