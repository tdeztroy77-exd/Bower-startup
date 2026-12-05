import { NextResponse } from "next/server"
import { z } from "zod"
import { withAuth, dbError, errorResponse } from "@/lib/api"
import { CompanyAuthError, requireCompanyMember } from "@/lib/company/auth"
import { can } from "@/lib/company/permissions"
import { channelSlug } from "@/lib/company/chat"
import {
  CHANNEL_COLUMNS,
  loadChannels,
  loadUnreadCounts,
  uniqueChannelSlug,
} from "@/lib/company/chat-store"

export const runtime = "nodejs"

/**
 * GET  /api/company/channels
 * POST /api/company/channels
 *
 * The channel list, and the creation of one.
 *
 * GET returns the channels AND the unread counts in one response, so
 * the surface renders in a single round trip.
 */

const CreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).optional(),
})

export const GET = withAuth(async (_request, { supabase, userId }) => {
  try {
    const { company, member } = await requireCompanyMember(supabase, userId)

    if (!can(member.role, "read_chat")) {
      return errorResponse("You cannot read chat", 403)
    }

    const channels = await loadChannels(supabase, company.id)

    // An archived channel is closed. Admins and managers can still
    // open it and read the history; everybody else sees it gone.
    const visible = channels.filter(
      (channel) => !channel.is_archived || can(member.role, "manage_channel"),
    )

    const unread = await loadUnreadCounts(supabase, company.id)

    return NextResponse.json({ channels: visible, unread })
  } catch (e) {
    if (e instanceof CompanyAuthError) return errorResponse(e.message, e.status)
    return dbError("app/api/company/channels/route.ts", e, 500)
  }
})

export const POST = withAuth(async (request, { supabase, userId }) => {
  try {
    const { company, member } = await requireCompanyMember(supabase, userId)

    if (!can(member.role, "create_channel")) {
      return errorResponse("You cannot create channels", 403)
    }

    const parsed = CreateSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 },
      )
    }

    const slug = await uniqueChannelSlug(supabase, company.id, channelSlug(parsed.data.name))

    const { data: channel, error } = await supabase
      .from("company_channels")
      .insert({
        company_id: company.id,
        slug,
        name: parsed.data.name,
        description: parsed.data.description || null,
        // A channel an administrator makes by hand is a company
        // channel. There is no third kind.
        kind: "company",
        created_by: userId,
        created_by_name: member.name,
      })
      .select(CHANNEL_COLUMNS)
      .single()

    if (error) return dbError("app/api/company/channels/route.ts", error, 500)

    return NextResponse.json({ channel }, { status: 201 })
  } catch (e) {
    if (e instanceof CompanyAuthError) return errorResponse(e.message, e.status)
    return dbError("app/api/company/channels/route.ts", e, 500)
  }
})
