import Link from "next/link"
import { ArrowLeft, UserRoundPlus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { TenantForm } from "@/components/tenant-form"

export default function NewTenantPage() {
  return (
    <div className="dashboard-page-enter space-y-5">
      <section className="relative overflow-hidden rounded-3xl bg-[#0a0a0a] text-white">
        <div className="relative flex flex-col gap-4 px-6 py-7 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">People</p>
            <h1 className="mt-2 text-[30px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[36px]">Add tenant</h1>
            <p className="mt-2.5 text-[13.5px] leading-6 text-white/65">
              Record a tenant and link them to a property to start tracking rent.
            </p>
          </div>
          <div>
            <Button asChild size="sm" variant="outline" className="rounded-lg border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white">
              <Link href="/dashboard/tenants">
                <ArrowLeft className="mr-1.5 size-4" /> Back to tenants
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <div className="rounded-2xl border border-border/70 bg-card p-5 sm:p-6">
        <TenantForm />
      </div>
    </div>
  )
}