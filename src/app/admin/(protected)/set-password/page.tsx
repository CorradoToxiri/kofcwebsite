import SetPasswordForm from './_components/SetPasswordForm'

export const metadata = { title: 'Set password' }

// Used both by the "Forgot password?" email link (via /auth/callback) and by the
// "Change password" link in the admin top bar. Access control is the same as any
// other admin page: proxy.ts plus the (protected) layout.
export default function SetPasswordPage() {
  return <SetPasswordForm />
}
