// Deterministic model, no browser. Report timing and geometric limits for
// sample-and-hold motion. No model of perception, layout, GPU or OS delays.
import assert from "node:assert/strict"

globalThis.self = globalThis
await import("../extension/scoring.js")
await import("../extension/danmaku.js")
const engine = new globalThis.SYCDanmaku.DanmakuOverlay()
const counts = { cases: 0, uneven: 0, uniformHolds: 0, everyTick: 0, tooWide: 0, crowded: 0 }
const example = []

// Count display ticks between successive new positions for one full cycle.
// Integer arithmetic prevents rounding a coincident tick into the next slot.
function cadence(hz, rate) {
  const intervals = []
  let previous = 0
  for (let i = 1; i <= rate; i++) {
    const tick = Math.ceil(i * hz / rate)
    intervals.push(tick - previous)
    previous = tick
  }
  return { min: Math.min(...intervals), max: Math.max(...intervals) }
}
for (const hz of [60, 90, 120, 144]) {
  for (const rate of [24, 30, 40, 45, 48, 50, 55, 60, 72, 90, 120, 144]) {
    if (rate > hz) continue
    const { min, max } = cadence(hz, rate)
    for (const width of [360, 640, 960, 1280, 1536, 1920]) {
      for (const font of [18, 22, 24, 30]) {
        const lanes = Math.max(3, Math.floor(width * 9 / 16 * .78 / Math.round(font * 1.25)))
        for (const speed of [80, 100, 110, 120, 140]) {
          engine.cfg.durationScale = 100 / speed
          for (const [tier, chars] of [1, 10, 28].entries()) {
            const ms = engine._duration({ text: "あ".repeat(chars), tier })
            const pixelsPerSecond = (width + engine.gap) * 1000 / ms
            // Approximate full-width glyphs, fixed size, unwrapped, no images.
            const line = chars * font
            const jumpEm = pixelsPerSecond / rate / font
            for (const incoming of [3, 10, 20, 40]) {
              counts.cases++
              if (min !== max) counts.uneven++
              else if (min > 1) counts.uniformHolds++
              else counts.everyTick++
              if (line > width) counts.tooWide++
              if ((line + engine.gap) * incoming > lanes * pixelsPerSecond) counts.crowded++
              if (hz === 60 && width === 1280 && font === 24 && speed === 110 && tier === 1 && incoming === 20) {
                example.push({ hz, rate, holds: hz - rate, ticks: [min, max], jumpEm: +jumpEm.toFixed(3) })
              }
            }
          }
        }
      }
    }
  }
}
assert.deepEqual(cadence(60, 50), { min: 1, max: 2 })
assert.deepEqual(cadence(60, 30), { min: 2, max: 2 })
assert.equal(counts.cases, counts.uneven + counts.uniformHolds + counts.everyTick)
console.log(JSON.stringify({ counts, example }, null, 2))
