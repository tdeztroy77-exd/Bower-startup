"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"

/**
 * Desktop sidebar state.
 *
 * The sidebar can collapse to a narrow icon rail so the workspace gets the
 * width back. The choice is remembered between visits. Both the fixed aside
 * and the content padding read the same `--bower-sidebar-w` variable so they
 * can never drift apart.
 *
 * The rail can also preview a section: hovering or focusing a rail item shows
 * that section's menu in the main sidebar without changing the page. Leaving
 * the rail falls back to the current route's menu.
 */

const STORAGE_KEY = "bower.sidebar.collapsed"

const RAIL_WIDTH = "72px"
const SIDEBAR_WIDTH = { expanded: "264px", collapsed: "0px" } as const
const PREVIEW_CLOSE_DELAY = 140

export type SidebarPreview = {
  /** The rail item that opened the preview (its href). */
  key: string
  /** Which navigation group the main sidebar should show. */
  group: string
  /** Heading shown at the top of the main sidebar. */
  title: string
}

type SidebarState = {
  collapsed: boolean
  toggle: () => void
  preview: SidebarPreview | null
  openPreview: (preview: SidebarPreview) => void
  cancelPreviewClose: () => void
  schedulePreviewClose: () => void
  clearPreview: () => void
}

const SidebarStateContext = createContext<SidebarState | null>(null)

export function SidebarProvider({
  children,
  className,
  style,
}: {
  children: ReactNode
  className?: string
  style?: CSSProperties
}) {
  const [collapsed, setCollapsed] = useState(false)
  const [preview, setPreview] = useState<SidebarPreview | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === "1") setCollapsed(true)
    } catch {
      // Storage can be blocked in private mode; the sidebar still works.
    }
  }, [])

  useEffect(() => {
    return () => {
      if (closeTimer.current) clearTimeout(closeTimer.current)
    }
  }, [])

  const toggle = useCallback(() => {
    setCollapsed((previous) => {
      const next = !previous
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0")
      } catch {
        // Ignore storage failures.
      }
      return next
    })
  }, [])

  const cancelPreviewClose = useCallback(() => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }, [])

  const openPreview = useCallback(
    (next: SidebarPreview) => {
      cancelPreviewClose()
      setPreview(next)
    },
    [cancelPreviewClose],
  )

  const schedulePreviewClose = useCallback(() => {
    cancelPreviewClose()
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null
      setPreview(null)
    }, PREVIEW_CLOSE_DELAY)
  }, [cancelPreviewClose])

  const clearPreview = useCallback(() => {
    cancelPreviewClose()
    setPreview(null)
  }, [cancelPreviewClose])

  const value = useMemo(
    () => ({
      collapsed,
      toggle,
      preview,
      openPreview,
      cancelPreviewClose,
      schedulePreviewClose,
      clearPreview,
    }),
    [collapsed, toggle, preview, openPreview, cancelPreviewClose, schedulePreviewClose, clearPreview],
  )

  return (
    <SidebarStateContext.Provider value={value}>
      <div
        className={className}
        style={
          {
            ...style,
            "--bower-rail-w": RAIL_WIDTH,
            "--bower-sidebar-w": collapsed ? SIDEBAR_WIDTH.collapsed : SIDEBAR_WIDTH.expanded,
          } as CSSProperties
        }
      >
        {children}
      </div>
    </SidebarStateContext.Provider>
  )
}

export function useSidebarState(): SidebarState {
  const context = useContext(SidebarStateContext)
  return (
    context ?? {
      collapsed: false,
      toggle: () => undefined,
      preview: null,
      openPreview: () => undefined,
      cancelPreviewClose: () => undefined,
      schedulePreviewClose: () => undefined,
      clearPreview: () => undefined,
    }
  )
}
