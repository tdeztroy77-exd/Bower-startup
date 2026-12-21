"use client"

import { useState } from "react"
import { Download } from "lucide-react"

/**
 * Owner statement download with a month picker. Defaults to the current month;
 * the API accepts any YYYY-MM. When `properties` is given, the person can pick
 * one property or the whole portfolio. On a property page, `propertyId` fixes
 * the statement to that property.
 */
export function OwnerStatementButton({
  propertyId,
  properties,
}: {
  propertyId?: string
  properties?: Array<{ id: string; name: string }>
}) {
  const current = new Date()
  const [month, setMonth] = useState(
    `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, "0")}`,
  )
  const [selectedProperty, setSelectedProperty] = useState(propertyId || "")
  const effectiveProperty = propertyId || selectedProperty

  return (
    <div className="inline-flex h-9 flex-wrap items-center gap-1.5 border-b border-border/60 bg-transparent px-2">
      <input
        type="month"
        value={month}
        onChange={(event) => setMonth(event.target.value)}
        aria-label="Statement month"
        className="h-7 w-[118px] border-0 bg-transparent px-1 text-[11.5px] text-foreground outline-none"
      />
      {properties && properties.length > 0 ? (
        <select
          value={selectedProperty}
          onChange={(event) => setSelectedProperty(event.target.value)}
          aria-label="Statement property"
          className="h-7 max-w-[130px] border-0 bg-transparent px-1 text-[11.5px] text-foreground outline-none"
        >
          <option value="">Whole portfolio</option>
          {properties.map((property) => (
            <option key={property.id} value={property.id}>
              {property.name}
            </option>
          ))}
        </select>
      ) : null}
      <a
        href={`/api/reports/owner-statement?month=${month}${effectiveProperty ? `&property_id=${encodeURIComponent(effectiveProperty)}` : ""}`}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11.5px] font-medium text-foreground hover:text-primary"
      >
        <Download className="size-3.5" /> PDF
      </a>
    </div>
  )
}
