import Link from "next/link"
import { ArrowUpRight } from "lucide-react"

/**
 * The announcement bar.
 *
 * A thin mint band above the navigation, carrying the thing that actually
 * shipped this month. Letter.ai uses the same slot for its Forrester Wave
 * line; we use it for a fact we can defend.
 *
 * The rest of this file used to hold the pass-four editorial devices — the
 * ledger ticker, the ink manifesto, the ruled matrix, the ruled price
 * table and the ruled FAQ. Pass five replaced that structure with the
 * Letter-style front door, so they are gone rather than left behind as
 * dead alternatives.
 */
export function AnnouncementBar() {
  return (
    <div className="m-banner relative z-50">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-center gap-x-2 gap-y-1 px-5 py-2 text-center sm:px-8 lg:px-12">
        <p className="text-[12.5px] font-medium">
          New: M-Pesa STK prompts — your tenants pay from their phone, with nothing
          to install
        </p>
        <Link
          href="/features/paybill-integration"
          className="inline-flex items-center gap-1 text-[12.5px] font-bold hover:underline"
        >
          Read <ArrowUpRight className="size-3.5" />
        </Link>
      </div>
    </div>
  )
}
