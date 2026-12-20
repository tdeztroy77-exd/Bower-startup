import Link from "next/link"
import { ArrowLeft, Building2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PropertyForm } from "@/components/property-form"

export default function NewPropertyPage() {
  return (
    <div className="dashboard-page-enter space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-foreground sm:text-[34px]">Add property</h1>
        <Button asChild variant="outline" size="sm" className="rounded-lg bg-card">
          <Link href="/dashboard/properties">
            <ArrowLeft className="mr-1.5 size-4" /> Back to properties
          </Link>
        </Button>
      </div>

      <div className="rounded-2xl border border-border/70 bg-card p-5 sm:p-6">
        <PropertyForm />
      </div>
    </div>
  )
}