/**
 * 液态玻璃 · 边缘透镜（Liquid Glass rim lens，Chromium 专属）
 *
 * 为圆角表面生成 SVG 位移贴图：仅边缘 44px 内弯折（1.1×rim×(1-d/rim)^2.6，边缘硬、
 * 内缘归零，中心平整），经 feImage + feDisplacementMap 折射背景；红/蓝通道 ±15% 色散
 * （feColorMatrix 分离 + screen 合成）还原棱镜分光。
 *
 * Firefox 解析 url() 但画不出、Safari 整条丢弃 → 均回退纯 CSS 玻璃（lensSupported 拦截）。
 * 材质 filter 与透镜必须在同一 backdrop-filter 声明内一次合成。
 */

export interface LiquidGlassOptions {
  /** 元素 CSS border-radius（px） */
  radius?: number
  /** 偏移系数：最大位移 = offsetFactor × rim */
  offsetFactor?: number
  /** 沿边缘的衰减指数 */
  exponent?: number
  /** 通道色散比例 */
  chromaSplit?: number
  /** 透镜前的材质 filter（blur/saturate/brightness） */
  materialFilter?: string
}

export interface LiquidGlassHandle {
  destroy: () => void
  /** 自适应更新材质后同步内联声明（内联会覆盖 CSS 变量版） */
  setMaterial: (material: string) => void
}

let uid = 0

/** Chromium 才真正绘制 url() in backdrop-filter */
export function lensSupported(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const ff = /firefox/i.test(navigator.userAgent)
    return (
      !ff &&
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('backdrop-filter', 'url(#a)') &&
      typeof ResizeObserver === 'function'
    )
  } catch {
    return false
  }
}

/** 生成位移贴图：R=水平偏移，G=垂直偏移，128=无 */
function buildMapDataURL(
  w: number,
  h: number,
  radius: number,
  rim: number,
  factor: number,
  exponent: number,
): string {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  const img = ctx.createImageData(w, h)
  const data = img.data
  const corners = [
    { cx: radius, cy: radius },
    { cx: w - radius, cy: radius },
    { cx: radius, cy: h - radius },
    { cx: w - radius, cy: h - radius },
  ]
  const scaleFilter = 2 * factor * rim

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5
      const py = y + 0.5
      let bestD = px
      let nx = -1
      let ny = 0
      const cands: Array<[number, number, number]> = [
        [px, -1, 0],
        [w - px, 1, 0],
        [py, 0, -1],
        [h - py, 0, 1],
      ]
      for (const [d, cnx, cny] of cands) {
        if (d < bestD) {
          bestD = d
          nx = cnx
          ny = cny
        }
      }
      for (const c of corners) {
        const inQ =
          (c.cx < w / 2 ? px <= radius : px >= w - radius) &&
          (c.cy < h / 2 ? py <= radius : py >= h - radius)
        if (!inQ) continue
        const vx = px - c.cx
        const vy = py - c.cy
        const dist = Math.hypot(vx, vy)
        if (dist < 0.0001) continue
        const d = radius - dist
        if (d < bestD) {
          bestD = d
          nx = vx / dist
          ny = vy / dist
        }
      }
      const dd = Math.max(0, bestD)
      const off = dd >= rim ? 0 : factor * rim * Math.pow(1 - dd / rim, exponent)
      const dx = nx * off
      const dy = ny * off
      const r = Math.round(Math.min(1, Math.max(0, 0.5 + dx / scaleFilter)) * 255)
      const g = Math.round(Math.min(1, Math.max(0, 0.5 + dy / scaleFilter)) * 255)
      const i = (y * w + x) * 4
      data[i] = r
      data[i + 1] = g
      data[i + 2] = 128
      data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return canvas.toDataURL()
}

export function attachLiquidGlass(el: HTMLElement, opts: LiquidGlassOptions = {}): LiquidGlassHandle {
  if (!lensSupported()) return { destroy() {}, setMaterial() {} }

  const radius = opts.radius ?? 16
  const factor = opts.offsetFactor ?? 1.1
  const exponent = opts.exponent ?? 2.6
  const split = opts.chromaSplit ?? 0.15
  let material = opts.materialFilter ?? 'blur(2px) saturate(180%) brightness(1.06)'
  const id = `lg-lens-${++uid}`

  const NS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('width', '0')
  svg.setAttribute('height', '0')
  svg.setAttribute('aria-hidden', 'true')
  svg.style.position = 'absolute'

  const filter = document.createElementNS(NS, 'filter')
  filter.setAttribute('id', id)
  filter.setAttribute('x', '-20%')
  filter.setAttribute('y', '-20%')
  filter.setAttribute('width', '140%')
  filter.setAttribute('height', '140%')
  filter.setAttribute('color-interpolation-filters', 'sRGB')
  svg.appendChild(filter)

  const feImage = document.createElementNS(NS, 'feImage')
  feImage.setAttribute('preserveAspectRatio', 'none')
  feImage.setAttribute('result', 'map')
  filter.appendChild(feImage)

  const passes: Array<{ scale: number; keep: number; result: string }> = [
    { scale: 1 + split, keep: 0, result: 'chR' },
    { scale: 1, keep: 1, result: 'chG' },
    { scale: 1 - split, keep: 2, result: 'chB' },
  ]
  const disps: SVGFEDisplacementMapElement[] = []
  passes.forEach((p) => {
    const disp = document.createElementNS(NS, 'feDisplacementMap')
    disp.setAttribute('in', 'SourceGraphic')
    disp.setAttribute('in2', 'map')
    disp.setAttribute('xChannelSelector', 'R')
    disp.setAttribute('yChannelSelector', 'G')
    disp.setAttribute('result', `disp${p.result}`)
    filter.appendChild(disp)
    disps.push(disp as SVGFEDisplacementMapElement)
    // isolate = 1 仅保留对应通道；alpha 行保留位移后 alpha
    const values = new Array<number>(20).fill(0)
    values[p.keep * 5] = 1
    values[19] = 1
    const matrix = document.createElementNS(NS, 'feColorMatrix')
    matrix.setAttribute('in', `disp${p.result}`)
    matrix.setAttribute('values', values.join(' '))
    matrix.setAttribute('result', p.result)
    filter.appendChild(matrix)
  })
  const blend1 = document.createElementNS(NS, 'feBlend')
  blend1.setAttribute('in', 'chR')
  blend1.setAttribute('in2', 'chG')
  blend1.setAttribute('mode', 'screen')
  blend1.setAttribute('result', 'rg')
  filter.appendChild(blend1)
  const blend2 = document.createElementNS(NS, 'feBlend')
  blend2.setAttribute('in', 'rg')
  blend2.setAttribute('in2', 'chB')
  blend2.setAttribute('mode', 'screen')
  filter.appendChild(blend2)

  const apply = (w: number, h: number) => {
    if (w < 32 || h < 32) return // 小表面跳过透镜
    const rim = Math.max(4, Math.min(44, Math.min(w, h) / 3.5))
    feImage.setAttribute('href', buildMapDataURL(Math.ceil(w), Math.ceil(h), radius, rim, factor, exponent))
    feImage.setAttribute('x', '0')
    feImage.setAttribute('y', '0')
    feImage.setAttribute('width', String(w))
    feImage.setAttribute('height', String(h))
    const baseScale = 2 * factor * rim
    disps.forEach((disp, i) => disp.setAttribute('scale', String(baseScale * passes[i].scale)))
    el.style.backdropFilter = `${material} url(#${id})`
    el.style.setProperty('-webkit-backdrop-filter', `${material} url(#${id})`)
  }

  let frame = 0
  const ro = new ResizeObserver((entries) => {
    const rect = entries[0].contentRect
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => apply(Math.round(rect.width), Math.round(rect.height)))
  })
  ro.observe(el)
  document.body.appendChild(svg)

  return {
    setMaterial(m: string) {
      material = m
      const r = el.getBoundingClientRect()
      apply(Math.round(r.width), Math.round(r.height))
    },
    destroy() {
      cancelAnimationFrame(frame)
      ro.disconnect()
      el.style.backdropFilter = ''
      el.style.removeProperty('-webkit-backdrop-filter')
      svg.remove()
    },
  }
}
