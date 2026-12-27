// CPU probe for actual renderers. Run npm run build first. A second checkout
// with its own web/dist can be passed as argv[2] to measure the same workloads.
import assert from "node:assert/strict"
import { resolve } from "node:path"
import { chromium } from "playwright"

const root = resolve(process.argv[2] || ".")
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" })

async function measure() {
  const { DanmakuOverlay, CompositorOverlay } = globalThis.SYCDanmaku
  const results = {}
  const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
  const timed = fn => {
    fn()
    const samples = []
    for (let i = 0; i < 9; i++) {
      const t0 = performance.now()
      fn()
      samples.push(performance.now() - t0)
    }
    return median(samples)
  }
  const texts = ["草", "that was close", "おつかれさまでした", "Welcome back!", "8888", "次の曲も楽しみです"]
  const messages = Array.from({ length: 2000 }, (_, i) => ({
    text: texts[i % texts.length] + " " + i,
    author: "user" + (i % 80),
    kind: "text",
    authorType: "normal",
    tier: 1,
    score: 0.3,
    emphasis: 0.2,
  }))
  results.score2000Ms = timed(() => {
    const scorer = globalThis.SYCScoring.createFallbackScorer()
    for (const message of messages) scorer.score(message)
  })
  for (const Overlay of [DanmakuOverlay, CompositorOverlay].filter(Boolean)) {
    const layer = document.createElement("div")
    layer.style.cssText = "position:absolute;width:1280px;height:720px"
    document.body.append(layer)
    const o = new Overlay({ maxActive: 100, minActive: 100, dedup: false, maxWaitMs: 0 })
    o.attach(layer)
    if (Overlay === CompositorOverlay) {
      results.motion = []
      // The full line is available to the reader only between the trailing
      // edge entering the viewport and the leading edge starting to leave.
      const samples = ["草", "おつかれさまでした", "この配信の最後にもう一度あの曲を聴けたらうれしいです"]
      for (const [tier, text] of samples.entries()) {
        o._spawn({ ...messages[0], tier, text }, 0.3)
        const a = o.active.at(-1)
        results.motion.push({
          tier,
          pxPerFrame60Hz: +(a.vx * 1000 / 60).toFixed(2),
          fullLineMs: Math.round(Math.max(0, o.w - a.w) / a.vx),
        })
      }
      o.clear()
    }
    // Drive exactly the same number of queue drains without simulating a
    // display clock. Keep 100 higher priority comments on screen throughout.
    for (let i = 0; i < 100; i++) o._spawn(messages[i], 1)
    let prepared = 0
    const prepare = o._prepare.bind(o)
    o._prepare = (...args) => {
      prepared++
      return prepare(...args)
    }
    const count = 500
    const ms = timed(() => {
      o._frameAt = performance.now() // each sample starts in a live frame
      for (let i = 0; i < count; i++) {
        if (!o.push({ ...messages[i], text: messages[i].text + " " + o.dropped })) throw Error("queue")
      }
      while (o.pendingHead < o.pending.length || o.stats().ready) o._drainPending()
    })
    results[Overlay.name] = { ms, prepared, active: o.active.length, dropped: o.dropped }
    o.detach()
    layer.remove()
  }
  const list = globalThis.SYCApp?.list
  if (list) {
    for (const count of [20, 200, 2000]) {
      const batch = messages.slice(0, count)
      results["list" + count + "Ms"] = timed(() => list.pushMany(batch))
    }
    results.rows = list.count
    results.last = document.querySelector(".clist-row:last-child .clist-text").textContent
  }
  return results
}

try {
  await page.goto("about:blank")
  for (const file of ["scoring", "danmaku", "danmaku-dom"]) {
    await page.addScriptTag({ path: resolve(root, "extension", file + ".js") })
  }
  const extension = await page.evaluate(measure)
  const app = "https://syc.test/"
  await page.route(app + "**", route => {
    const filename = new URL(route.request().url()).pathname.slice(1)
    return route.fulfill({ path: resolve(root, "web/dist", filename || "index.html") })
  })
  await page.goto(app)
  await page.waitForFunction(() => globalThis.SYCApp?.list.visible)
  const web = await page.evaluate(measure)
  for (const r of [extension.DanmakuOverlay, extension.CompositorOverlay, web.DanmakuOverlay]) {
    assert.equal(r.active, 100)
    assert.equal(r.dropped, 5000)
  }
  assert.equal(web.rows, 200)
  assert.equal(web.last, "that was close 1999")
  console.log(JSON.stringify({ version: browser.version(), extension, web }, null, 2))
} finally {
  await browser.close()
}
