"use client"

import { useMemo, type ReactNode } from "react"
import { initializeUI } from "@firebase-oss/ui-core"
import { FirebaseUIProvider } from "@firebase-oss/ui-react"
import { getFirebaseApp } from "@/lib/firebase/client"

export function BowerFirebaseUIProvider({ children }: { children: ReactNode }) {
  const ui = useMemo(() => initializeUI({ app: getFirebaseApp() }), [])
  return <FirebaseUIProvider ui={ui} policies={{ termsOfServiceUrl: "/legal/terms", privacyPolicyUrl: "/legal/privacy" }}>{children}</FirebaseUIProvider>
}
