"use client"

import { useEffect, useState } from "react"
import { useTheme } from "next-themes"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

/**
 * Theme preference, bound to the same next-themes store the top-bar toggle
 * uses. Choosing here and clicking the top bar always agree.
 */
export function ThemePreference() {
  const { theme, setTheme } = useTheme()
  const [value, setValue] = useState("system")

  useEffect(() => {
    if (theme) setValue(theme)
  }, [theme])

  return (
    <Select
      value={value}
      onValueChange={(next) => {
        setValue(next)
        setTheme(next)
      }}
    >
      <SelectTrigger className="w-full sm:max-w-[440px]" aria-label="Theme">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="system">Follow device</SelectItem>
        <SelectItem value="light">Light</SelectItem>
        <SelectItem value="dark">Dark</SelectItem>
      </SelectContent>
    </Select>
  )
}
