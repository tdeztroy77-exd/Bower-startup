import { redirect } from "next/navigation"

export default function ForgotPasswordPage() {
  // Password recovery is provided by the FirebaseUI sign-in flow.
  redirect("/auth/login")
}
