import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import vm from "node:vm"

const source = readFileSync(new URL("../quartz/static/seasonal-snow.js", import.meta.url), "utf8")

// Run the real animation with a deterministic clock and record its Canvas paths.
// Hidden popovers keep layout boxes in Quartz, just as they do in the browser.
function scene({ twoSurfaces = false, hostname = "localhost", mobile = false } = {}) {
  const element = () => ({
    handlers: new Map(),
    addEventListener(name, fn) {
      this.handlers.set(name, fn)
    },
    setAttribute() {},
    toggleAttribute() {},
    closest() {
      return null
    },
    checkVisibility() {
      return true
    },
  })
  const controls = Object.fromEntries(
    ["toggle", "speed", "reset", "drift"].map((id) => [id, element()]),
  )
  let paths = []
  let particles = []
  let path = []
  const context = {
    clearRect() {
      paths = []
      particles = []
    },
    beginPath() {
      path = []
    },
    moveTo(x, y) {
      path.push([x, y])
    },
    lineTo(x, y) {
      path.push([x, y])
    },
    quadraticCurveTo(x, y, endX, endY) {
      path.push([x, y], [endX, endY])
    },
    arc(x, y, radius) {
      particles.push({ x, y, radius })
    },
    closePath() {},
    setTransform() {},
    createLinearGradient() {
      return { addColorStop() {} }
    },
    fill() {
      if (path.length > 2) paths.push([...path])
    },
  }
  const canvas = { getContext: () => context }
  const shadow = {
    innerHTML: "",
    querySelector: () => canvas,
    getElementById: (id) => (shadow.innerHTML.includes(`id="${id}"`) ? controls[id] : null),
  }
  const host = {
    ...element(),
    attachShadow() {
      return shadow
    },
  }
  const surface = {
    ...element(),
    rect: { left: 100, top: 400, width: 300, height: 180, right: 400 },
  }
  surface.getBoundingClientRect = () => surface.rect
  if (mobile) surface.rect = { left: 0, top: 250, width: 390, height: 180, right: 390 }
  const second = { ...element(), rect: { ...surface.rect, left: 500, right: 800 } }
  second.getBoundingClientRect = () => second.rect
  const popover = { ...element(), hidden: true }
  const ghost = { ...element(), rect: { left: 18, top: 150, width: 460, height: 160, right: 478 } }
  ghost.getBoundingClientRect = () => ghost.rect
  ghost.closest = (selector) => (selector.includes("popover") ? popover : null)
  ghost.checkVisibility = () => false
  const document = {
    ...element(),
    hidden: false,
    getElementById: () => null,
    createElement: () => host,
    querySelector: () => null,
    querySelectorAll: () => (twoSurfaces ? [surface, second, ghost] : [surface, ghost]),
    body: {
      append() {
        host.isConnected = true
      },
    },
    documentElement: { getAttribute: () => "light" },
  }
  const window = element()
  let callback
  let seed = 23456
  const sandbox = {
    location: { hostname },
    document,
    window,
    innerWidth: mobile ? 390 : 1000,
    innerHeight: mobile ? 844 : 800,
    devicePixelRatio: 1,
    Math: Object.assign(Object.create(Math), {
      random: () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 4294967296
      },
    }),
    matchMedia: () => ({ ...element(), matches: false }),
    getComputedStyle: (el) => ({
      display: "block",
      visibility: el === ghost ? "hidden" : "visible",
      opacity: el === ghost ? "0" : "1",
    }),
    requestAnimationFrame: (fn) => {
      callback = fn
      return 1
    },
    cancelAnimationFrame() {
      callback = null
    },
    MutationObserver: class {
      observe() {}
    },
  }
  vm.runInNewContext(source, sandbox)
  return {
    hasPanel: () => shadow.innerHTML.includes("<aside"),
    particles: () => particles,
    frame(now) {
      const fn = callback
      assert.ok(fn, "animation is running")
      fn(now)
    },
    drift() {
      controls.drift.handlers.get("click")()
    },
    scroll(top) {
      surface.rect.top = top
      window.handlers.get("scroll")()
    },
    baseAt(left) {
      return paths.find((p) => p[0][0] === left)?.[0][1]
    },
    profileAt(left) {
      const path = paths.find((p) => p[0][0] === left)
      assert.ok(path, `snow is drawn at x=${left}`)
      return path.map((point) => path[0][1] - point[1])
    },
  }
}

test("attached snow follows the surface on the first frame after scrolling", () => {
  const page = scene()
  page.scroll(400)
  page.frame(1000)
  page.drift()
  assert.equal(page.baseAt(100), 400)
  page.scroll(200)
  page.frame(1016)
  assert.equal(page.baseAt(100), 200, "snow must not stay at the previous viewport position")
})

test("hidden Quartz popovers never leave floating snow strips", () => {
  const page = scene()
  page.drift()
  assert.equal(page.baseAt(18), undefined, "an invisible preview must not collect or draw snow")
})

test("only the bottom drift fills the screen; ledges keep small individual profiles", () => {
  const page = scene({ twoSurfaces: true })
  for (let i = 0; i < 12; i++) page.drift()
  const first = page.profileAt(100)
  const second = page.profileAt(500)
  assert.ok(Math.max(...first) > 1 && Math.max(...first) <= 13)
  assert.ok(Math.max(...second) > 1 && Math.max(...second) <= 13)
  assert.notDeepEqual(first, second, "each ledge must have its own irregular shape")
  assert.equal(Math.max(...page.profileAt(0)), 800, "bottom drift can reach the top")
  page.scroll(200)
  page.frame(1000)
  assert.equal(page.baseAt(0), 800, "bottom drift stays at the viewport bottom during scrolling")
})

test("public site runs snowfall without creating preview controls", () => {
  for (const hostname of ["catoblepaspress.ru", "www.catoblepaspress.ru"]) {
    const page = scene({ hostname })
    page.frame(1000)
    assert.equal(page.hasPanel(), false)
  }
  assert.equal(scene().hasPanel(), true, "local controls remain available for development")
})

test("wind carries snow consistently from left to right", () => {
  const page = scene({ mobile: true })
  page.frame(1000)
  const before = new Map(page.particles().map((p) => [p.radius, p]))
  page.frame(1016)
  const pairs = page.particles().filter((p) => before.has(p.radius) && p.x > 2 && p.x < 388)
  assert.ok(pairs.length > 10)
  assert.ok(
    pairs.every((p) => p.x > before.get(p.radius).x),
    "gentle gusts must not reverse the left-to-right wind",
  )
})

test("side entry sustains snow in the lower mobile viewport below a full-width ledge", () => {
  const page = scene({ mobile: true })
  for (let i = 0; i < 4800; i++) page.frame(1000 + (i * 1000) / 60)
  assert.ok(
    page.particles().some((p) => p.x >= 0 && p.x < 390 && p.y > 600 && p.y < 820),
    "lower screen must keep receiving fresh snow even when the upper ledge catches all top arrivals",
  )
})
