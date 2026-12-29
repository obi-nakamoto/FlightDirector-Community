// Draw a stationary field of sampled contours, entirely offline.
export function terrain() {
  const c = document.querySelector('#terrain')
  if (!c) return
  const w = c.clientWidth,
    h = c.clientHeight,
    d = Math.min(2, window.devicePixelRatio || 1)
  c.width = w * d
  c.height = h * d
  const g = c.getContext('2d')
  g.scale(d, d)
  let seed = 325
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const wash = g.createRadialGradient(
    0.78 * w,
    0.58 * h,
    0,
    0.78 * w,
    0.58 * h,
    w * 0.54,
  )
  wash.addColorStop(0, '#76481966')
  wash.addColorStop(0.64, '#51371730')
  wash.addColorStop(1, '#422c1200')
  g.fillStyle = wash
  g.fillRect(0, 0, w, h)
  for (let i = 0; i < 450; i++) {
    const x = rand() * w,
      y = rand() * h
    g.fillStyle = 'rgba(255,215,141,' + rand() * 0.65 + ')'
    g.fillRect(x, y, rand() * 1.6, 1)
  }
  const mound = (x, c, s) => Math.exp(-(((x - c) / s) ** 2))
  function height(x, t) {
    return (
      h *
      (0.71 +
        0.39 * t -
        0.3 * mound(x, 0.56 - 0.04 * t, 0.108) -
        0.54 * mound(x, 0.79 + 0.14 * t, 0.1 + 0.055 * t) -
        0.26 * mound(x, 1.04 - 0.04 * t, 0.09) +
        0.04 * Math.sin(x * 26 + 5 * t) +
        0.018 * Math.cos(62 * x + 3 * t) +
        0.01 * Math.sin(89 * x - 4 * t) +
        0.065 * Math.sin(x * 16 - 6 * t))
    )
  }
  for (let j = 0; j < 84; j++) {
    const t = j / 83
    g.beginPath()
    for (let i = 0; i <= w; i += 2) g.lineTo(i, height(i / w, t))
    g.strokeStyle = 'rgba(255,191,75,' + (0.85 - 0.67 * t) + ')'
    g.lineWidth = j % 8 === 0 ? 1.05 : 0.58
    g.stroke()
  }
  for (let i = 0; i < w; i += 9) {
    g.beginPath()
    for (let j = 0; j <= 80; j++) {
      const t = j / 80,
        x = i / w + 0.07 * t
      g.lineTo(x * w, height(x, t))
    }
    g.strokeStyle = '#ffd07732'
    g.lineWidth = 0.5
    g.stroke()
  }
  for (const [x, t, len] of [
    [0.565, 0.09, 29],
    [0.791, 0.045, 25],
    [0.92, 0.25, 52],
  ]) {
    const y = height(x, t)
    g.setLineDash([2, 3])
    g.beginPath()
    g.moveTo(x * w, y)
    g.lineTo(x * w, y - len)
    g.strokeStyle = '#ffe8a8bd'
    g.lineWidth = 1
    g.stroke()
    g.setLineDash([])
    g.shadowBlur = 12
    g.shadowColor = '#ffd154'
    for (const r of [7, 3]) {
      g.beginPath()
      g.arc(x * w, y - len, r, 0, 7)
      g.fillStyle = r === 7 ? '#ffc04d44' : '#ffda76'
      g.fill()
    }
    g.shadowBlur = 0
  }
}
