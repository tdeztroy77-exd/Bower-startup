import { redirect } from "next/navigation"

export default function PublicTemplatesRedirect() {
  redirect("/dashboard/templates")
}
