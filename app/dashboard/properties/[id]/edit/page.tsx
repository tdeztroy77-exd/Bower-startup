"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { ArrowLeft, Building2, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/dashboard/page-header"
import { Panel } from "@/components/dashboard/panel"
import { EmptyBlock } from "@/components/dashboard/empty-block"
import { PropertyForm } from "@/components/property-form"
import { createClient } from "@/lib/supabase/client"

export default function EditPropertyPage() {
  const params = useParams<{ id: string }>()
  const [property, setProperty] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    if (!params?.id) return
    const fetchProperty = async () => {
      try {
        const supabase = createClient()
        const { data, error } = await supabase
          .from("properties")
          .select("*")
          .eq("id", params.id)
          .maybeSingle()
        if (error) throw error
        if (!data) setNotFound(true)
        else setProperty(data)
      } catch (error) {
        console.error("[bower] fetch property error", error)
        setNotFound(true)
      } finally {
        setLoading(false)
      }
    }
    fetchProperty()
  }, [params?.id])

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Loading property
      </div>
    )
  }

  if (notFound || !property) {
    return (
      <Panel bodyClassName="p-0">
        <EmptyBlock
          icon={Building2}
          title="Property not found"
          description="It may have been removed, or the link is out of date."
          actionHref="/dashboard/properties"
          actionLabel="Back to properties"
        />
      </Panel>
    )
  }

  return (
    <div className="dashboard-page-enter space-y-5">
      <section className="relative overflow-hidden rounded-3xl bg-[#0a0a0a] text-white">
        <div className="relative flex flex-col gap-4 px-6 py-7 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/55">Editing property</p>
            <h1 className="mt-2 text-[30px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[36px]">{property.name}</h1>
            <p className="mt-2.5 text-[13.5px] leading-6 text-white/65">
              Update the recorded details for this property.
            </p>
          </div>
          <div>
            <Button asChild size="sm" variant="outline" className="rounded-lg border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white">
              <Link href={`/dashboard/properties/${property.id}`}>
                <ArrowLeft className="mr-1.5 size-4" /> Back to property
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <div className="rounded-2xl border border-border/70 bg-card p-5 sm:p-6">
        <PropertyForm property={property} isEditing={true} />
      </div>
    </div>
  )
}
