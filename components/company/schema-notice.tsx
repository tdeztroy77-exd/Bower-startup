import { AlertTriangle, Terminal } from "lucide-react"
import { Panel } from "@/components/dashboard/panel"
import type { CompanySchemaStatus } from "@/lib/company/schema"
import { patchCommand } from "@/lib/company/schema"

/**
 * The schema is not installed.
 *
 * This is an OPERATOR problem, not a user problem, and the message
 * has to say so. The previous version of this screen said "your
 * workspace is not ready" and linked to Settings, which sent people
 * to a page that could not fix it -- the company tables simply were
 * not there.
 *
 * So this names the patch, names the tables, and gives the exact
 * command. No guessing, no detour.
 */
export function SchemaNotice({ status }: { status: CompanySchemaStatus }) {
  const patches = status.patches ?? []

  return (
    <Panel
      title="The workspace schema is not installed"
      description="The company tables this page reads do not exist on the database yet."
    >
      <div className="max-w-2xl space-y-5">
        <div className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning/[0.07] p-4">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={2} />
          <div className="min-w-0 text-[13px] leading-6">
            <p className="font-semibold text-foreground">
              This is a setup step, not something you did wrong.
            </p>
            <p className="mt-1 text-muted-foreground">
              The company directory, calendar, invitations and allocation all read
              from tables that have not been added to the database. Nothing you
              did in Settings can change that -- the tables are simply not there.
            </p>
          </div>
        </div>

        {status.problems.length > 0 ? (
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              What is missing
            </p>
            <ul className="mt-2 space-y-1.5">
              {status.problems.map((problem) => (
                <li key={problem.table} className="flex flex-wrap items-baseline gap-2 text-[13px]">
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12px] text-foreground">
                    {problem.table}
                  </code>
                  <span className="text-muted-foreground">
                    {problem.missingTable
                      ? "-- table does not exist"
                      : "-- missing " + problem.missingColumns.join(", ")}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {patches.length > 0 ? (
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              <Terminal className="size-3" />
              {patches.length > 1 ? "Apply the patches, in order" : "Apply the patch"}
            </p>
            <div className="mt-2 space-y-3">
              {patches.map((patch, index) => (
                <div key={patch.id || patch.file}>
                  {patches.length > 1 ? (
                    <p className="mb-1.5 text-[12px] font-medium text-foreground">
                      {index + 1}. {patch.file}
                      {patch.id ? (
                        <span className="font-normal text-muted-foreground"> (patch {patch.id})</span>
                      ) : null}
                    </p>
                  ) : null}
                  <pre className="overflow-x-auto rounded-lg border border-border/70 bg-muted/50 p-3 font-mono text-[11.5px] leading-5 text-foreground">
                    {patchCommand(patch.id || patch.file)}
                  </pre>
                </div>
              ))}
            </div>
                        <p className="mt-3 text-[12px] leading-5 text-muted-foreground">
              Or run {patches.length > 1 ? "the files" : "the file"}{" "}
              {patches.map((patch, index) => (
                <span key={patch.id || patch.file}>
                  {index > 0 ? ", " : ""}
                  <code className="font-mono text-[11.5px] text-foreground">
                    supabase-setup/{patch.file}
                  </code>
                </span>
              ))}
              {" in the Supabase SQL editor, in the same order. The "}
              {patches.length > 1 ? "files are" : "file is"}{" "}
              {"registered in the patch log, so running "}
              {patches.length > 1 ? "them" : "it"}{" "}
              {"twice is safe."}
            </p>
          </div>
        ) : null}
      </div>
    </Panel>
  )
}
