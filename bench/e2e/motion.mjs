// Browser probe for the rendering paths in motion.html. Sample all
// rows in one frozen screenshot so a compositor tick cannot skew the result.
import assert from "node:assert/strict"
import { chromium } from "playwright"

const browser = await chromium.launch({ executablePath: process.env.SYC_BROWSER || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 800 }, deviceScaleFactor: 1 })
  const errors = []
  page.on("pageerror", e => errors.push(e.message))
  await page.goto(new URL("../motion.html", import.meta.url).href)
  await page.evaluate(() => document.fonts.ready)
  await page.click("#middle")
  const regions = await page.locator(".track").evaluateAll(lines => lines.map(line => {
    const { x, y, width, height } = line.getBoundingClientRect()
    return { id: line.id, x: Math.round(x), y: Math.round(y), width, height }
  }))
  const shot = await page.screenshot({ path: process.env.SYC_MOTION_OUT, fullPage: true })
  const results = await page.evaluate(async ({ boxes, data }) => {
    const image = new Image()
    image.src = "data:image/png;base64," + data
    await image.decode()
    const reader = document.createElement("canvas")
    reader.width = image.width
    reader.height = image.height
    const ctx = reader.getContext("2d", { willReadFrequently: true })
    ctx.drawImage(image, 0, 0)
    const samples = boxes.map(({ id, x, y, width, height }) => {
      const pixels = ctx.getImageData(x, y, width, height).data
      let bright = 0, energy = 0, weighted = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] >= 230) bright++
        energy += pixels[i]
        weighted += pixels[i] * ((i / 4) % width)
      }
      return { id, bright, center: +(weighted / energy).toFixed(2) }
    })
    return {
      samples,
      supported: {
        linear: CSS.supports("animation-timing-function", "linear(0, 1)"),
        steps: CSS.supports("animation-timing-function", "steps(30, end)"),
        timeline: CSS.supports("animation-timeline", "scroll()"),
        trigger: CSS.supports("animation-trigger", "--show play"),
        composition: CSS.supports("animation-composition", "add"),
        waapi: typeof Element.prototype.animate === "function",
        offscreen: "OffscreenCanvas" in window,
        webgpu: "gpu" in navigator,
        videoFrames: "requestVideoFrameCallback" in HTMLVideoElement.prototype,
        yield: typeof globalThis.scheduler?.yield === "function",
        loaf: PerformanceObserver.supportedEntryTypes.includes("long-animation-frame"),
      },
    }
  }, { boxes: regions, data: shot.toString("base64") })
  console.log(browser.version(), results)
  const [ref, web, step, fade, additive, js] = results.samples
  assert.ok(ref.bright > 100 && results.samples.every(row => Number.isFinite(row.center)))
  assert.ok(Math.abs(ref.center - web.center) < 1 && Math.abs(ref.center - js.center) < 1)
  assert.ok(Math.abs(step.center - ref.center - 6) < 1)
  assert.ok(fade.bright < ref.bright)
  assert.ok(additive.bright > fade.bright && additive.bright < ref.bright)
  const positions = () => page.locator(".word").evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().x))
  const initial = await positions()
  await page.click("#step")
  const stepped = await positions()
  assert.ok(Math.abs(initial[0] - stepped[0] - 6) < .5)
  await page.click("#play")
  await page.waitForFunction(x => Math.abs(document.querySelector(".word").getBoundingClientRect().x - x) > 20, stepped[0])
  await page.click("#play")
  const paused = await positions()
  await page.waitForTimeout(100)
  assert.deepEqual(await positions(), paused)
  await page.setViewportSize({ width: 320, height: 740 })
  for (const size of ["100%", "200%"]) {
    await page.evaluate(value => { document.documentElement.style.fontSize = value }, size)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
