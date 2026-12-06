"use client"

import { getApp, getApps, initializeApp } from "firebase/app"
import { getAuth } from "firebase/auth"
import { getFirebasePublicConfig } from "@/lib/auth/firebase-contract"

const APP_NAME = "bower-web-auth"

export function getFirebaseAuth() {
  const config = getFirebasePublicConfig()
  if (!config) {
    throw new Error("Firebase web configuration is incomplete")
  }

  const app = getApps().some((item) => item.name === APP_NAME)
    ? getApp(APP_NAME)
    : initializeApp(config, APP_NAME)

  return getAuth(app)
}
