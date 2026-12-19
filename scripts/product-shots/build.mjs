#!/usr/bin/env node
/**
 * Rebuilds the marketing product screens in public/marketing/.
 *
 *     npm run shots:marketing
 *
 * It renders scripts/product-shots/shots.html with a local Chrome/Edge in
 * headless mode (four 1600x1000 screens stacked in one page), then crops
 * each screen and writes it as WebP:
 *
 *     public/marketing/shot-overview.webp
 *     public/marketing/shot-payments.webp
 *     public/marketing/shot-maintenance.webp
 *     public/marketing/shot-finances.webp
 *
 * Set CHROME_PATH to use a specific browser binary. The page uses Bower's
 * self-hosted Satoshi font, so no network or dev server is needed.
 */
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import sharp from "sharp"

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, "../..")
const htmlPath = path.join(here, "shots.html")
const outDir = path.join(root, "public", "marketing")

const names = ["overview", "payments", "maintenance", "finances"]
const WIDTH = 1600
const HEIGHT = 1000

function findBrowser() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH
  }
  const candidates = []
  if (process.platform === "win32") {
    const pf = process.env.ProgramFiles ?? "C:/Program Files"
    const pf86 = process.env["ProgramFiles(x86)"] ?? "C:/Program Files (x86)"
    const local = process.env.LOCALAPPDATA ?? ""
    candidates.push(
      path.join(pf, "Google/Chrome/Application/chrome.exe"),
      path.join(pf86, "Google/Chrome/Application/chrome.exe"),
      path.join(local, "Google/Chrome/Application/chrome.exe"),
      path.join(pf86, "Microsoft/Edge/Application/msedge.exe"),
      path.join(pf, "Microsoft/Edge/Application/msedge.exe"),
    )
  } else if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    )
  } else {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/snap/bin/chromium",
    )
  }
  const found = candidates.find((candidate) => candidate && fs.existsSync(candidate))
  if (!found) {
    throw new Error("No Chrome/Edge found. Set CHROME_PATH to the browser executable.")
  }
  return found
}

async function main() {
  const browser = findBrowser()
  const shotPng = path.join(os.tmpdir(), `bower-product-shots-${process.pid}.png`)

  const result = spawnSync(
    browser,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      `--window-size=${WIDTH},${HEIGHT * names.length}`,
      "--virtual-time-budget=3000",
      `--screenshot=${shotPng}`,
      pathToFileURL(htmlPath).href,
    ],
    { encoding: "utf8" },
  )

  if (result.error) throw result.error
  if (!fs.existsSync(shotPng)) {
    throw new Error(`Chrome did not write a screenshot.\n${result.stderr ?? ""}`)
  }

  fs.mkdirSync(outDir, { recursive: true })
  for (let i = 0; i < names.length; i++) {
    const file = path.join(outDir, `shot-${names[i]}.webp`)
    await sharp(shotPng)
      .extract({ left: 0, top: i * HEIGHT, width: WIDTH, height: HEIGHT })
      .webp({ quality: 82 })
      .toFile(file)
    console.log("wrote", path.relative(root, file))
  }
  fs.rmSync(shotPng, { force: true })
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
