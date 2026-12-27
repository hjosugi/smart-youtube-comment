// Playwright e2e for the two views: the danmaku overlay and the comment list,
// each independently toggleable (💬 / 📋), in mock mode (no network/YouTube).

import { chromium } from "playwright"
import { serveWeb } from "./_serve.mjs"

const { port, close } = await serveWeb()
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
const errors = []
page.on("pageerror", e => errors.push(e.message))

await page.goto(`http://localhost:${port}/index.html?mock=1`, { waitUntil: "load" })
await page.waitForSelector(".clist", { timeout: 8000 })
await page.waitForTimeout(2000) // let the mock feed both views

const initial = await page.evaluate(() => {
  const c = document.querySelector("canvas.syc-danmaku-canvas")
  const data = c.getContext("2d").getImageData(0, 0, c.width, c.height).data
  let lit = 0
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] > 0) lit++ // count non-transparent pixels (alpha channel)
  }
  return {
    listRows: document.querySelectorAll(".clist-row").length,
    listVisible: !document.querySelector(".clist").hidden,
    canvasLit: lit,
    emojiImgs: document.querySelectorAll(".clist-emoji").length, // custom-emoji <img> in the list
  }
})

// turn the comment list OFF
await page.click("#listToggle")
await page.waitForTimeout(300)
const listOff = await page.evaluate(() => ({
  hidden: document.querySelector(".clist").hidden,
  saved: JSON.parse(localStorage.getItem("syc:settings")).listEnabled,
}))

// turn danmaku OFF (persisted)
await page.click("#toggle")
await page.waitForTimeout(300)
const danmakuOff = await page.evaluate(
  () => JSON.parse(localStorage.getItem("syc:settings")).enabled,
)

// Hold an entire translation batch, switch sources and let the new batch
// finish first. Neither the old promise nor old message IDs can block it.
await page.evaluate(async () => {
  const app = globalThis.SYCApp
  app.stop()
  await globalThis.SYCSettings.save({
    ...(await globalThis.SYCSettings.load()),
    translateTo: "ja",
    enabled: true,
    listEnabled: true,
  })
  const test = (globalThis.translationTest = { texts: [], filtered: 0, pushed: [] })
  const apply = globalThis.SYCFilter.apply
  globalThis.SYCFilter.apply = (...args) => {
    test.filtered++
    return apply(...args)
  }
  const push = app.overlay.push.bind(app.overlay)
  app.overlay.push = m => {
    test.pushed.push(m.text)
    return push(m)
  }
  const waiting = new Promise(resolve => {
    test.release = resolve
  })
  globalThis.SYCTranslate.translate = async text => {
    test.texts.push(text)
    await waiting
    return "old " + text
  }
  app.startMockMode()
})
await page.waitForFunction(() => globalThis.translationTest.texts.length > 0)
const translated = await page.evaluate(() => {
  const test = globalThis.translationTest
  globalThis.SYCTranslate.translate = async text => "new " + text
  globalThis.SYCApp.startMockMode()
  return { filtered: test.filtered, calls: test.texts.length, unique: new Set(test.texts).size }
})
await page.waitForFunction(() => globalThis.SYCApp.list.count > 0)
const ordered = await page.evaluate(async () => {
  const test = globalThis.translationTest
  test.release()
  await new Promise(resolve => setTimeout(resolve, 0))
  const rows = [...document.querySelectorAll(".clist-text")].map(el => el.textContent)
  return (
    rows.length > 0 &&
    test.pushed.length > 0 &&
    [...rows, ...test.pushed].every(text => text.startsWith("new "))
  )
})

await browser.close()
close()

const checks = [
  ["comment list populated", initial.listRows > 3],
  ["comment list visible by default", initial.listVisible === true],
  ["danmaku renders alongside list", initial.canvasLit > 1000],
  ["custom emoji rendered as <img> in list", initial.emojiImgs > 0],
  ["list toggle hides the list", listOff.hidden === true],
  ["list toggle persists (listEnabled=false)", listOff.saved === false],
  ["danmaku toggle persists (enabled=false)", danmakuOff === false],
  ["filter only once per message", translated.filtered === 15],
  [
    "one translation for each distinct string across both views",
    translated.calls === translated.unique && translated.calls === 11,
  ],
  ["late translations never repopulate the next stream", ordered],
  ["no page errors", errors.length === 0],
]

let ok = true
for (const [name, pass] of checks) {
  console.log(`${pass ? "✅" : "❌"} ${name}`)
  if (!pass) ok = false
}
if (!ok) console.log("detail:", JSON.stringify({ initial, listOff, danmakuOff }), errors)
console.log(ok ? "RESULT: ✅ danmaku + comment list views verified" : "RESULT: ❌ FAIL")
process.exit(ok ? 0 : 1)
