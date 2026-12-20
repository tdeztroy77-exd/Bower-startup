"use client"

import * as React from "react"
import Link from "next/link"
import { useTheme } from "next-themes"
import { SignOutButton } from "@/components/auth/sign-out-button"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Bell,
  Building2,
  CirclePlus,
  CreditCard,
  LifeBuoy,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Receipt,
  Settings,
  SlidersHorizontal,
  Sun,
  UserRound,
  Wrench,
} from "lucide-react"
import { ProfileSheet } from "@/components/profile/profile-sheet"

function initials(name?: string | null, email?: string | null): string {
  const src = (name || email || "").trim()
  if (!src) return "?"
  return (
    src
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || "")
      .join("") || "?"
  )
}

const THEMES = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const

export function UserMenu({
  name,
  email,
  workspace,
  avatarUrl,
}: {
  name?: string | null
  email?: string | null
  workspace?: string | null
  avatarUrl?: string | null
}) {
  const [profileOpen, setProfileOpen] = React.useState(false)
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = React.useState(false)

  React.useEffect(() => setMounted(true), [])

  const displayName = name || workspace || "Your account"

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Open account menu"
            className="relative ml-0.5 grid size-8 shrink-0 place-items-center rounded-full outline-none transition-shadow hover:ring-2 hover:ring-muted focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Avatar className="size-8">
              {avatarUrl ? <AvatarImage src={avatarUrl} alt="" /> : null}
              <AvatarFallback className="bg-[var(--brand-ink)] text-[11px] font-semibold text-white">
                {initials(name, email)}
              </AvatarFallback>
            </Avatar>
            <span
              aria-hidden="true"
              className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-card bg-muted-foreground/60"
            />
          </button>
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end" className="w-[292px] rounded-2xl border-border/80 p-2 shadow-xl">
          <div className="flex items-center gap-3 px-2 pb-2.5 pt-1.5">
            <Avatar className="size-10">
              <AvatarFallback className="bg-[var(--brand-ink)] text-[13px] font-semibold text-white">
                {initials(name, email)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold leading-5 tracking-[-0.01em] text-foreground">
                {displayName}
              </p>
              <p className="truncate text-[12px] leading-4 text-muted-foreground">
                {email || (workspace ? workspace : "Signed in")}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mb-1.5 h-8 w-full justify-start rounded-lg bg-card px-2.5 text-[12.5px] font-medium text-foreground"
            onClick={() => setProfileOpen(true)}
          >
            <UserRound className="size-4 text-muted-foreground" />
            Edit profile
          </Button>

          <DropdownMenuSeparator />

          <DropdownMenuItem asChild className="rounded-lg px-2 py-1.5 text-[13px]">
            <Link href="/dashboard/settings?section=my-preferences">
              <SlidersHorizontal className="size-4 text-muted-foreground" />
              Preferences
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild className="rounded-lg px-2 py-1.5 text-[13px]">
            <Link href="/dashboard/settings?section=my-notifications">
              <Bell className="size-4 text-muted-foreground" />
              Notifications
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="rounded-lg px-2 py-1.5 text-[13px]">
              <Palette className="size-4 text-muted-foreground" />
              Theme
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-40 rounded-xl p-1">
              <DropdownMenuRadioGroup value={mounted ? theme : "system"} onValueChange={setTheme}>
                {THEMES.map((option) => (
                  <DropdownMenuRadioItem key={option.value} value={option.value} className="rounded-lg text-[13px]">
                    <option.icon className="size-4 text-muted-foreground" />
                    {option.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem asChild className="rounded-lg px-2 py-1.5 text-[13px]">
            <Link href="/dashboard/billing">
              <CreditCard className="size-4 text-muted-foreground" />
              Plan &amp; billing
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild className="rounded-lg px-2 py-1.5 text-[13px]">
            <Link href="/help">
              <LifeBuoy className="size-4 text-muted-foreground" />
              Help &amp; support
            </Link>
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          <DropdownMenuLabel className="px-2 pb-1 pt-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Quick actions
          </DropdownMenuLabel>
          <DropdownMenuItem asChild className="rounded-lg px-2 py-1.5 text-[13px]">
            <Link href="/dashboard/properties/new">
              <Building2 className="size-4 text-muted-foreground" />
              Add a property
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild className="rounded-lg px-2 py-1.5 text-[13px]">
            <Link href="/dashboard/finances/payments/new">
              <CirclePlus className="size-4 text-muted-foreground" />
              Record a payment
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild className="rounded-lg px-2 py-1.5 text-[13px]">
            <Link href="/dashboard/finances/expenses/new">
              <Receipt className="size-4 text-muted-foreground" />
              Add an expense
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild className="rounded-lg px-2 py-1.5 text-[13px]">
            <Link href="/dashboard/maintenance/new">
              <Wrench className="size-4 text-muted-foreground" />
              Log maintenance
            </Link>
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          <DropdownMenuItem asChild className="rounded-lg px-2 py-1.5 text-[13px]">
            <Link href="/dashboard/settings">
              <Settings className="size-4 text-muted-foreground" />
              All settings
            </Link>
          </DropdownMenuItem>
          <SignOutButton
            className="relative flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] text-destructive outline-none transition-colors hover:bg-destructive/10 focus-visible:bg-destructive/10"
            ariaLabel="Sign out"
          >
            <LogOut className="size-4" />
            Sign out
          </SignOutButton>
        </DropdownMenuContent>
      </DropdownMenu>

      <ProfileSheet open={profileOpen} onOpenChange={setProfileOpen} />
    </>
  )
}
