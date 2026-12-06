import type { CapacitorConfig } from "@capacitor/cli"

const config: CapacitorConfig = {
  appId: "africa.bower.app",
  appName: "Bower",
  webDir: "public",
  server: {
    url: process.env.CAPACITOR_SERVER_URL ?? "https://v0-bower-startup.vercel.app",
    cleartext: false,
  },
}

export default config
