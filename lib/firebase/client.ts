"use client"

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app"
import { getAuth } from "firebase/auth"
import { getFirebasePublicConfig } from "@/lib/auth/firebase-contract"

const APP_NAME = "bower-web-auth"

export function getFirebaseApp(): FirebaseApp {
  const config = getFirebasePublicConfig()
  if (!config) throw new Error("Firebase web configuration is incomplete")
  return getApps().some((item) => item.name === APP_NAME)
    ? getApp(APP_NAME)
    : initializeApp(config, APP_NAME)
}

export function getFirebaseAuth() {
  return getAuth(getFirebaseApp())
}
