// Public snowfall; extra controls exist only on the local development server.
const localPreview = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)
const publicSite = ["catoblepaspress.ru", "www.catoblepaspress.ru"].includes(location.hostname)

if ((localPreview || publicSite) && !document.getElementById("catoblepas-snow")) {
  const host = document.createElement("div")
  host.id = "catoblepas-snow"
  const shadow = host.attachShadow({ mode: "open" })
  shadow.innerHTML = `
    <style>
      :host { position:fixed; inset:0; z-index:10000; pointer-events:none; }
      canvas { display:block; width:100%; height:100%; }
      aside { position:fixed; right:18px; bottom:18px; max-width:calc(100vw - 48px);
        padding:12px 14px; border:1px solid #c5ced4; border-radius:14px;
        background:rgba(250,248,248,.96); color:#273841; box-shadow:0 5px 28px #14263122;
        font:14px/1.4 system-ui,sans-serif; pointer-events:auto; }
      :host([data-dark]) aside { background:rgba(26,30,34,.97); color:#eef3f7; border-color:#56616a; }
      .title { display:flex; justify-content:space-between; gap:18px; align-items:center; margin-bottom:8px; }
      strong { font-size:14px; font-weight:600; } small { font-size:11px; opacity:.7; }
      .row { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
      button,select { font:inherit; color:inherit; background:transparent; border:1px solid #8999a577;
        border-radius:7px; padding:5px 8px; cursor:pointer; }
      button:hover { background:#90a9b533; } button:focus-visible,select:focus-visible { outline:2px solid #668ca6; outline-offset:2px; }
      select option { color:#273841; background:#faf8f8; }
      label { display:flex; align-items:center; gap:6px; }
      [hidden] { display:none; }
      @media(max-width:600px) { aside { right:10px; bottom:10px; padding:10px; } .row { gap:6px; } }
    </style>
    <canvas aria-hidden="true"></canvas>
    ${
      localPreview
        ? `<aside aria-label="Предпросмотр снегопада">
      <div class="title"><strong>Снег в «Катоблепасе»</strong><small>локальный просмотр</small></div>
      <div class="row">
        <button type="button" id="toggle" aria-pressed="true">Снег: вкл.</button>
        <label>Темп <select id="speed" aria-label="Скорость накопления снега">
          <option value="1">×1</option><option value="10">×10</option>
          <option value="50">×50</option><option value="200">×200</option>
        </select></label>
        <button type="button" id="drift">Намести</button>
        <button type="button" id="reset">Сбросить</button>
      </div>
    </aside>`
        : ""
    }`
  document.body.append(host)
  const canvas = shadow.querySelector("canvas")
  const ctx = canvas.getContext("2d")
  const toggle = shadow.getElementById("toggle")
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)")
  const rand = (min, max) => min + Math.random() * (max - min)
  const step = 8
  let width = 0
  let height = 0
  let enabled = !reducedMotion.matches
  let speed = 1
  let animation = 0
  let previous = 0
  let geometryDirty = true
  let visibleSurfaces = []
  const deposits = new WeakMap()
  let ground = { values: new Float32Array(0), left: 0, top: 0, width: 0 }
  const flakes = []
  const selectors = ".bases-card, .callout, .graph-outer, .toc, article img, article h2, article h3"

  function freshFlake(flake, anywhere = false) {
    flake.radius = rand(0.65, 1.8)
    flake.velocity = rand(26, 48)
    flake.wind = rand(14, 24)
    flake.phase = rand(0, Math.PI * 2)
    // Match the incoming flux to both exposed edges. Tall phone viewports
    // receive more side arrivals, including below wide snow-catching ledges.
    const sideChance = (19 * height) / Math.max(1, 19 * height + 37 * width)
    const fromLeft = !anywhere && Math.random() < sideChance
    flake.x = fromLeft ? -flake.radius - rand(1, 12) : rand(0, width)
    flake.y = anywhere ? rand(0, height) : fromLeft ? rand(0, height) : rand(-45, -5)
    return flake
  }

  function resizedValues(old, count) {
    const values = new Float32Array(count)
    for (let i = 0; i < count && old.length; i++) {
      values[i] = old[Math.round((i / Math.max(1, count - 1)) * (old.length - 1))]
    }
    return values
  }

  function makeCaps(count) {
    const caps = new Float32Array(count)
    const phases = [rand(0, 7), rand(0, 7), rand(0, 7)]
    const maximum = rand(5, 13)
    for (let i = 0; i < count; i++) {
      const t = i / Math.max(1, count - 1)
      const waves =
        0.52 +
        0.25 * Math.sin(t * 7 + phases[0]) +
        0.15 * Math.sin(t * 16 + phases[1]) +
        0.08 * Math.sin(t * 29 + phases[2])
      const edge = Math.min(1, t * 12, (1 - t) * 12)
      caps[i] = maximum * Math.max(0.18, waves) * edge
    }
    return caps
  }

  const capacity = (pile, i) => (pile.caps ? pile.caps[i] : height)

  function resize() {
    const oldHeight = height
    width = innerWidth
    height = innerHeight
    const pixelRatio = Math.min(devicePixelRatio || 1, 2)
    canvas.width = Math.round(width * pixelRatio)
    canvas.height = Math.round(height * pixelRatio)
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
    ground.values = resizedValues(ground.values, Math.ceil(width / step) + 1)
    for (let i = 0; i < ground.values.length; i++) {
      ground.values[i] = Math.min(height, ground.values[i] * (oldHeight ? height / oldHeight : 1))
    }
    ground.top = height
    ground.width = width
    if (!flakes.length) {
      for (let i = 0; i < Math.min(240, Math.max(90, Math.round(width / 6))); i++) {
        flakes.push(freshFlake({}, true))
      }
    }
    geometryDirty = true
    draw()
  }

  function readSurfaces() {
    visibleSurfaces = []
    if (!document.querySelector('dialog[open], [aria-modal="true"]')) {
      for (const el of document.querySelectorAll(selectors)) {
        if (visibleSurfaces.length >= 64) break
        // Quartz keeps link previews in the DOM after hiding them. Their boxes
        // still have coordinates, but must never become independent snow ledges.
        if (el.closest(".popover, [hidden], [aria-hidden='true']")) continue
        if (el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false)
          continue
        const style = getComputedStyle(el)
        if (style.visibility !== "visible" || Number(style.opacity) === 0) continue
        const rect = el.getBoundingClientRect()
        if (
          rect.width < 45 ||
          rect.top < 24 ||
          rect.top > height - 10 ||
          rect.right < 0 ||
          rect.left > width
        )
          continue
        let pile = deposits.get(el)
        const count = Math.ceil(rect.width / step) + 1
        if (!pile) {
          pile = {
            values: new Float32Array(count),
            caps: makeCaps(count),
            left: rect.left,
            top: rect.top,
            width: rect.width,
          }
          deposits.set(el, pile)
        } else if (pile.values.length !== count) {
          pile.values = resizedValues(pile.values, count)
          pile.caps = resizedValues(pile.caps, count)
        }
        pile.left = rect.left
        pile.top = rect.top
        pile.width = rect.width
        visibleSurfaces.push(pile)
      }
    }
    geometryDirty = false
  }

  function elevation(pile, x) {
    const p = Math.max(0, Math.min(1, (x - pile.left) / pile.width)) * (pile.values.length - 1)
    const i = Math.floor(p)
    return (
      pile.values[i] * (1 - p + i) + pile.values[Math.min(i + 1, pile.values.length - 1)] * (p - i)
    )
  }

  // Each ledge has its own small, uneven cap. Only the bottom drift can grow
  // to fill the screen; local avalanches distribute new snow sideways.
  function deposit(pile, x, amount) {
    const center = Math.round(((x - pile.left) / pile.width) * (pile.values.length - 1))
    for (let offset = -4; offset <= 4; offset++) {
      const i = center + offset
      if (i < 0 || i >= pile.values.length) continue
      const weight = Math.exp(-(offset * offset) / 5)
      pile.values[i] = Math.min(capacity(pile, i), pile.values[i] + amount * weight)
    }
  }

  function settle(pile, dt) {
    const v = pile.values
    const rate = Math.min(0.24, dt * 6)
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < v.length - 1; k++) {
        const i = pass ? v.length - 2 - k : k
        const delta = v[i] - v[i + 1]
        if (Math.abs(delta) > 1.5) {
          const destination = delta > 0 ? i + 1 : i
          const space = Math.max(0, capacity(pile, destination) - v[destination])
          const transfer = Math.min((Math.abs(delta) - 1.5) * rate, space) * Math.sign(delta)
          v[i] -= transfer
          v[i + 1] += transfer
        }
      }
    }
  }

  function drawPile(pile, dark) {
    const values = pile.values
    let max = 0
    for (const value of values) max = Math.max(max, value)
    if (max < 0.1) return
    const spacing = pile.width / (values.length - 1)
    ctx.beginPath()
    ctx.moveTo(pile.left, pile.top)
    ctx.lineTo(pile.left, pile.top - values[0])
    for (let i = 0; i < values.length - 1; i++) {
      const x = pile.left + i * spacing
      const y = pile.top - values[i]
      const nx = x + spacing
      const ny = pile.top - values[i + 1]
      ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2)
    }
    ctx.lineTo(pile.left + pile.width, pile.top - values[values.length - 1])
    ctx.lineTo(pile.left + pile.width, pile.top)
    ctx.closePath()
    const gradient = ctx.createLinearGradient(0, pile.top - max, 0, pile.top)
    gradient.addColorStop(0, dark ? "#ffffff" : "#f9fdff")
    gradient.addColorStop(0.35, "#e8f1f7")
    gradient.addColorStop(1, dark ? "#aec6d7" : "#c2d5e2")
    ctx.fillStyle = gradient
    ctx.shadowColor = dark ? "#09172555" : "#405b7133"
    ctx.shadowBlur = 5
    ctx.shadowOffsetY = 1
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.shadowOffsetY = 0
  }

  function draw() {
    ctx.clearRect(0, 0, width, height)
    if (!enabled) return
    if (geometryDirty) readSurfaces()
    const dark =
      document.documentElement.getAttribute("saved-theme") === "dark" ||
      (document.documentElement.getAttribute("saved-theme") !== "light" &&
        matchMedia("(prefers-color-scheme: dark)").matches)
    host.toggleAttribute("data-dark", dark)
    // Lower ledges first; the higher ledges remain visually in front.
    for (const pile of [...visibleSurfaces].sort((a, b) => b.top - a.top)) drawPile(pile, dark)
    drawPile(ground, dark)
    ctx.beginPath()
    for (const flake of flakes) {
      if (flake.y < 0) continue
      ctx.moveTo(flake.x + flake.radius, flake.y)
      ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2)
    }
    ctx.fillStyle = dark ? "#ffffffdd" : "#7194abc9"
    ctx.fill()
  }

  function tick(now) {
    animation = 0
    if (!enabled || document.hidden) return
    const dt = Math.min((now - (previous || now)) / 1000, 0.05)
    previous = now
    // Synchronise before collisions as well as before drawing. A 100ms throttle
    // makes snow remain at old screen coordinates while the page is moving.
    if (geometryDirty) readSurfaces()
    const piles = [...visibleSurfaces, ground]
    for (const flake of flakes) {
      const oldY = flake.y
      flake.x += (flake.wind + Math.sin(now / 2200 + flake.phase) * 4) * dt
      flake.y += flake.velocity * dt
      if (flake.x > width + flake.radius) {
        freshFlake(flake)
        continue
      }
      let hit = null
      let highest = Infinity
      for (const pile of piles) {
        if (flake.x < pile.left || flake.x > pile.left + pile.width) continue
        const top = pile.top - elevation(pile, flake.x)
        if (
          top <= flake.y + flake.radius &&
          top < highest &&
          (oldY <= top + flake.radius || pile === ground)
        ) {
          hit = pile
          highest = top
        }
      }
      if (hit) {
        deposit(hit, flake.x, (0.3 + flake.radius * 0.35) * speed)
        freshFlake(flake)
      } else if (flake.y > height + 5) freshFlake(flake)
    }
    for (const pile of piles) settle(pile, dt)
    draw()
    animation = requestAnimationFrame(tick)
  }

  function start() {
    if (enabled && !document.hidden && !animation) {
      previous = 0
      animation = requestAnimationFrame(tick)
    }
  }

  function updateToggle() {
    if (toggle) {
      toggle.textContent = enabled ? "Снег: вкл." : "Снег: выкл."
      toggle.setAttribute("aria-pressed", String(enabled))
    }
    cancelAnimationFrame(animation)
    animation = 0
    draw()
    start()
  }

  toggle?.addEventListener("click", () => {
    enabled = !enabled
    updateToggle()
  })
  shadow.getElementById("speed")?.addEventListener("change", (event) => {
    speed = Number(event.target.value)
  })
  shadow.getElementById("reset")?.addEventListener("click", () => {
    ground.values.fill(0)
    for (const el of document.querySelectorAll(selectors)) deposits.get(el)?.values.fill(0)
    draw()
  })
  shadow.getElementById("drift")?.addEventListener("click", () => {
    enabled = true
    readSurfaces()
    for (const pile of [...visibleSurfaces, ground]) {
      const phase = rand(0, 6)
      for (let i = 0; i < pile.values.length; i++) {
        const bump = 0.65 + 0.35 * Math.sin(i / 15 + phase) ** 2
        const limit = capacity(pile, i)
        const layer = pile === ground ? height * 0.17 : limit * rand(0.18, 0.4)
        pile.values[i] = Math.min(limit, pile.values[i] + layer * bump)
      }
    }
    updateToggle()
  })
  reducedMotion.addEventListener("change", () => {
    if (reducedMotion.matches) {
      enabled = false
      updateToggle()
    }
  })
  window.addEventListener("resize", resize)
  window.addEventListener(
    "scroll",
    () => {
      geometryDirty = true
    },
    { passive: true, capture: true },
  )
  document.addEventListener("nav", () => {
    if (!host.isConnected) document.body.append(host)
    geometryDirty = true
  })
  document.addEventListener("visibilitychange", () => {
    cancelAnimationFrame(animation)
    animation = 0
    if (!document.hidden) {
      geometryDirty = true
      start()
    }
  })
  const observer = new MutationObserver(() => {
    geometryDirty = true
    if (!enabled) draw()
  })
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "style", "hidden", "aria-hidden", "open"],
  })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["saved-theme"] })
  resize()
  readSurfaces()
  updateToggle()
}
