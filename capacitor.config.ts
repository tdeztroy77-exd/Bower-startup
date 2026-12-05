import type { CapacitorConfig } from "@capacitor/cli"

const config: CapacitorConfig = {
  appId: "africa.bower.app",
  appName: "Bower",
  webDir: "public",
  server: {
    url: process.env.CAPACITOR_SERVER_URL ?? "https://bower-startup-83.vercel.app",
    cleartext: false,
  },
}

export default config
