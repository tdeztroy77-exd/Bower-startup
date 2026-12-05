"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Building2, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Panel } from "@/components/dashboard/panel"

/**
 * Create the workspace, here.
 *
 * The company page used to answer "you have no workspace" with a link
 * to Settings. Settings asks for a company name on a page about
 * profile, preferences, notifications, security, data and backup --
 * seven tabs, none of which says "company". People went there, found
 * the right field, saved, and came back. People who did not find the
 * field never got a workspace at all, and the entire company section
 * -- directory, calendar, invitations -- looked abandoned.
 *
 * So the workspace is created where it is needed.
 */
export function CreateWorkspaceCard({ suggestedName }: { suggestedName?: string | null }) {
  const router = useRouter()
  const [name, setName] = useState(suggestedName ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function create() {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch("/api/company/workspace", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
      })
      const data = await response.json().catch(() => ({}))

      if (!response.ok) {
        setError(
          data?.code === "schema_missing"
            ? "The workspace tables are not installed on this database yet. Apply the schema patch first."
            : data?.error || "The workspace could not be created.",
        )
        return
      }

      router.refresh()
    } catch {
      setError("The workspace could not be created. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel title="Set up your workspace" description="One workspace holds your team, the landlords you manage and the work in between.">
      <div className="max-w-md">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
            <Building2 className="size-4" strokeWidth={1.9} />
          </span>
          <div className="min-w-0">
            <p className="text-[13.5px] font-medium text-foreground">
              What is this company called?
            </p>
            <p className="mt-1 text-[12.5px] leading-5 text-muted-foreground">
              You become its owner. Invite your manager, your clerk and your
              agents afterwards, and decide what each of them may change.
            </p>
          </div>
        </div>

        <form
          className="mt-5 space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            void create()
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="company-name">Company name</Label>
            <Input
              id="company-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Acme Property Co"
              maxLength={120}
              required
            />
          </div>

          {error ? (
            <p role="alert" className="text-[12.5px] leading-5 text-destructive">
              {error}
            </p>
          ) : null}

          <Button type="submit" disabled={busy || !name.trim()} className="rounded-lg">
            {busy ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
            Create the workspace
          </Button>
        </form>
      </div>
    </Panel>
  )
}
