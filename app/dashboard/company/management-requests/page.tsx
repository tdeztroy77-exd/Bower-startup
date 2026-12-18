import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { CompanyAuthError, requireCompanyMember } from "@/lib/company/auth"
import { CompanyNav } from "@/components/company/company-nav"
import { CompanyManagementRequests } from "@/components/company/management-requests"
import { Panel } from "@/components/dashboard/panel"

export const metadata: Metadata = {
  title: { absolute: "Bower" },
  description: "Request and manage scoped property-management access.",
}

export default async function CompanyManagementRequestsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/auth/login")

  try {
    const { company, member } = await requireCompanyMember(supabase, user.id)
    const canRequest = ["admin", "manager"].includes(member.role)

    return (
      <div className="space-y-5">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Management requests</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {company.name} · Request scoped access and track workspace decisions.
          </p>
        </header>
        <CompanyNav />
        <Panel title="Management requests">
          <p className="text-[13px] leading-6 text-muted-foreground">
            Requests remain pending until the property's operating workspace or a linked legal owner approves them. Approval is what grants scoped access.
          </p>
        </Panel>
        <CompanyManagementRequests canRequest={canRequest} />
      </div>
    )
  } catch (error) {
    if (!(error instanceof CompanyAuthError)) throw error
    return (
      <div className="space-y-5">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Management requests</h1>
        </header>
        <CompanyNav />
        <Panel title="Company workspace required">
          <p className="text-sm text-muted-foreground">{error.message}</p>
        </Panel>
      </div>
    )
  }
}
