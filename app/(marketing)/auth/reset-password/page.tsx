import { redirect } from "next/navigation"

export default function ResetPasswordPage() {
  // FirebaseUI owns password recovery and reset actions.
  redirect("/auth/login")
}
