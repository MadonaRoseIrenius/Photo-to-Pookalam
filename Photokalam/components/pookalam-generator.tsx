"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Slider } from "@/components/ui/slider"
import { Separator } from "@/components/ui/separator"

// Types
type PaletteColor = {
  hex: string
  name: string
  flowers: string[]
}

type Counts = Record<string, number>

// Provided flower color mapping (deduplicated by hex, merged flower suggestions)
const FLOWER_PALETTE: PaletteColor[] = [
  {
    hex: "#FFFFFF",
    name: "White",
    flowers: [
      "Thumba (Ceylon Slitwort)",
      "Kongini (Lantana)",
      "Mandaram (Bauhinia)",
      "Marigold (Jamanthi)",
      "Chrysanthemum (Chendumalli)",
      "Lotus",
      "Daisy",
    ],
  },
  {
    hex: "#FF0000",
    name: "Red",
    flowers: ["Chethi (Jungle Geranium)", "Chemparathy (Hibiscus)", "Red Pagoda Flower", "Marigold (Jamanthi)", "Rose"],
  },
  {
    hex: "#FFA500",
    name: "Orange",
    flowers: ["Chethi (Jungle Geranium)", "Kongini (Lantana)", "Marigold (Jamanthi)", "Chrysanthemum (Chendumalli)"],
  },
  {
    hex: "#FFFF00",
    name: "Yellow",
    flowers: ["Mukkutti", "Kongini (Lantana)", "Marigold (Jamanthi)", "Chrysanthemum (Chendumalli)", "Rose", "Daisy"],
  },
  { hex: "#0000FF", name: "Blue", flowers: ["Sankhupushpam (Butterfly Pea)"] },
  { hex: "#008000", name: "Green", flowers: ["Tulasi (leaves)", "Leaves (various)"] },
  { hex: "#800080", name: "Purple", flowers: ["Globe Amaranth(Vadamalli)","Orchid"] },
  { hex: "#DC143C", name: "Crimson", flowers: ["Chemparathy (Hibiscus)"] },
  { hex: "#FFC0CB", name: "Pink", flowers: ["Rose", "Lotus"] },
]

// Utils
function hexToRgb(hex: string) {
  const v = hex.replace("#", "")
  const bigint = Number.parseInt(v, 16)
  return { r: (bigint >> 16) & 255, g: (bigint >> 8) & 255, b: bigint & 255 }
}
function dist2(a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) {
  const dr = a.r - b.r
  const dg = a.g - b.g
  const db = a.b - b.b
  return dr * dr + dg * dg + db * db
}
function nearestPaletteColor(rgb: { r: number; g: number; b: number }, palette: PaletteColor[]) {
  let best = palette[0]
  let bestD = Number.POSITIVE_INFINITY
  for (const p of palette) {
    const d = dist2(rgb, hexToRgb(p.hex))
    if (d < bestD) {
      bestD = d
      best = p
    }
  }
  return best
}
function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n))
}

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function CSVFromCounts(counts: Counts, palette: PaletteColor[]) {
  const header = "hex,color,flowers,count"
  const rows = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([hex, count]) => {
      const meta = palette.find((p) => p.hex === hex)
      const color = meta?.name ?? ""
      const flowers = meta?.flowers?.join(" / ") ?? ""
      return `${hex},${color},"${flowers.replace(/"/g, '""')}",${count}`
    })
  return [header, ...rows].join("\n")
}

function drawWedge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r0: number,
  r1: number,
  a0: number,
  a1: number,
  color: string,
) {
  ctx.beginPath()
  ctx.moveTo(cx + r0 * Math.cos(a0), cy + r0 * Math.sin(a0))
  ctx.arc(cx, cy, r1, a0, a1, false)
  ctx.arc(cx, cy, r0, a1, a0, true)
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
}

function samplePixel(imgData: ImageData, x: number, y: number) {
  const ix = Math.round(clamp(x, 0, imgData.width - 1))
  const iy = Math.round(clamp(y, 0, imgData.height - 1))
  const i = (iy * imgData.width + ix) * 4
  return { r: imgData.data[i], g: imgData.data[i + 1], b: imgData.data[i + 2] }
}

function aspectFitContain(srcW: number, srcH: number, dst: number) {
  const ratio = Math.min(dst / srcW, dst / srcH)
  const w = Math.round(srcW * ratio)
  const h = Math.round(srcH * ratio)
  const x = Math.round((dst - w) / 2)
  const y = Math.round((dst - h) / 2)
  return { x, y, w, h }
}

export default function PookalamGenerator() {
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [rings, setRings] = useState(20)
  const [segments, setSegments] = useState(48)
  const [innerGapPct, setInnerGapPct] = useState(0) // center hole as percentage of radius
  const [outline, setOutline] = useState(true)
  const [isGenerating, setIsGenerating] = useState(false)
  const [counts, setCounts] = useState<Counts>({})
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const offscreenRef = useRef<HTMLCanvasElement | null>(null)

  const palette = useMemo(() => FLOWER_PALETTE, [])

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  async function handleGenerate() {
    if (!file) return
    setIsGenerating(true)

    const size = 1024
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    // Prepare offscreen for sampling original image
    let off = offscreenRef.current
    if (!off) {
      off = document.createElement("canvas")
      offscreenRef.current = off
    }
    off.width = size
    off.height = size
    const octx = off.getContext("2d")
    if (!octx) return

    const img = new Image()
    img.crossOrigin = "anonymous" // avoid canvas tainting
    img.src = preview || URL.createObjectURL(file)

    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error("Failed to load image"))
    })

    octx.clearRect(0, 0, size, size)
    const fit = aspectFitContain(img.naturalWidth, img.naturalHeight, size)
    octx.drawImage(img, fit.x, fit.y, fit.w, fit.h)
    const imgData = octx.getImageData(0, 0, size, size)

    // Clear destination
    ctx.clearRect(0, 0, size, size)
    const cx = size / 2
    const cy = size / 2
    const R = size * 0.48
    const innerR0 = (innerGapPct / 100) * R
    const ringWidth = (R - innerR0) / rings
    const twoPi = Math.PI * 2

    const countsLocal: Counts = {}

    for (let r = 0; r < rings; r++) {
      const r0 = innerR0 + r * ringWidth
      const r1 = r0 + ringWidth
      for (let s = 0; s < segments; s++) {
        const a0 = (s / segments) * twoPi
        const a1 = ((s + 1) / segments) * twoPi
        // sample at wedge center
        const rc = (r0 + r1) / 2
        const ac = (a0 + a1) / 2
        const sx = cx + rc * Math.cos(ac)
        const sy = cy + rc * Math.sin(ac)
        const rgb = samplePixel(imgData, sx, sy)
        const nearest = nearestPaletteColor(rgb, palette)
        drawWedge(ctx, cx, cy, r0, r1, a0, a1, nearest.hex)
        countsLocal[nearest.hex] = (countsLocal[nearest.hex] || 0) + 1
      }
    }

    if (outline) {
      ctx.save()
      ctx.strokeStyle = "rgba(0,0,0,0.15)"
      ctx.lineWidth = Math.max(1, size / 1024)
      // ring lines
      for (let r = 0; r <= rings; r++) {
        const rr = innerR0 + r * ringWidth
        ctx.beginPath()
        ctx.arc(cx, cy, rr, 0, twoPi)
        ctx.stroke()
      }
      // radial lines
      for (let s = 0; s < segments; s++) {
        const a = (s / segments) * twoPi
        ctx.beginPath()
        ctx.moveTo(cx + innerR0 * Math.cos(a), cy + innerR0 * Math.sin(a))
        ctx.lineTo(cx + R * Math.cos(a), cy + R * Math.sin(a))
        ctx.stroke()
      }
      ctx.restore()
    }

    setCounts(countsLocal)
    setIsGenerating(false)
  }

  function handleDownloadPNG() {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.toBlob((blob) => {
      if (!blob) return
      downloadBlob("pookalam.png", blob)
    }, "image/png")
  }

  function handleDownloadCSV() {
    const csv = CSVFromCounts(counts, palette)
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" })
    downloadBlob("pookalam-plan.csv", blob)
  }

  function totalCells() {
    return rings * segments
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-balance">Generate Pookalam from Image</CardTitle>
        <CardDescription className="text-pretty">
          Map your photo to real flower colors and get a concentric pookalam plan with counts.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="image">Upload image</Label>
              <Input id="image" type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              {preview && (
                <div className="mt-2">
                  <img
                    src={
                      preview ||
                      "/placeholder.svg?height=192&width=320&query=uploaded%20image%20preview%20for%20pookalam" ||
                      "/placeholder.svg"
                    }
                    alt="Uploaded image preview"
                    className="h-48 w-full rounded-md object-contain bg-muted"
                  />
                </div>
              )}
            </div>

            <Separator />

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="rings">Rings</Label>
                <Input
                  id="rings"
                  type="number"
                  min={6}
                  max={50}
                  value={rings}
                  onChange={(e) => setRings(clamp(Number.parseInt(e.target.value || "0", 10), 6, 50))}
                />
                <p className="text-xs text-muted-foreground mt-1">6–50 (default 20)</p>
              </div>
              <div>
                <Label htmlFor="segments">Segments per ring</Label>
                <Input
                  id="segments"
                  type="number"
                  min={12}
                  max={128}
                  step={2}
                  value={segments}
                  onChange={(e) => setSegments(clamp(Number.parseInt(e.target.value || "0", 10), 12, 128))}
                />
                <p className="text-xs text-muted-foreground mt-1">12–128 (default 48)</p>
              </div>
              <div className="col-span-2">
                <Label htmlFor="innerGap">Center gap (%)</Label>
                <div className="pt-2">
                  <Slider
                    id="innerGap"
                    value={[innerGapPct]}
                    onValueChange={(v) => setInnerGapPct(v[0] ?? 0)}
                    min={0}
                    max={40}
                    step={1}
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-1">Leave a small center for a lamp or motif (0–40%)</p>
              </div>
              <div className="col-span-2 flex items-center gap-2">
                <input id="outline" type="checkbox" checked={outline} onChange={(e) => setOutline(e.target.checked)} />
                <Label htmlFor="outline" className="cursor-pointer">
                  Show grid outlines
                </Label>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <Button onClick={handleGenerate} disabled={!file || isGenerating}>
                {isGenerating ? "Generating…" : "Generate Pookalam"}
              </Button>
              <Button variant="secondary" onClick={handleDownloadPNG} disabled={!Object.keys(counts).length}>
                Download PNG
              </Button>
              <Button variant="outline" onClick={handleDownloadCSV} disabled={!Object.keys(counts).length}>
                Download CSV Plan
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Cells: {totalCells().toLocaleString()} • Used colors: {Object.keys(counts).length}
            </p>
          </div>

          <div className="space-y-3">
            <canvas
              ref={canvasRef}
              className="aspect-square w-full rounded-md border bg-background"
              aria-label="Generated pookalam canvas"
            />
            <div className="rounded-md border p-3">
              <h3 className="text-sm font-medium">Flower Color Legend</h3>
              <p className="text-xs text-muted-foreground mb-2">
                Suggested flowers for each color used. Counts indicate number of segments to fill.
              </p>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {Object.entries(counts)
                  .sort((a, b) => b[1] - a[1])
                  .map(([hex, count]) => {
                    const meta = palette.find((p) => p.hex === hex)
                    const name = meta?.name ?? hex
                    const flowers = meta?.flowers?.join(" • ") ?? ""
                    return (
                      <li key={hex} className="flex items-start gap-3 rounded-md border p-2">
                        <span
                          className="mt-0.5 inline-block h-5 w-5 rounded-sm border"
                          style={{ backgroundColor: hex }}
                          aria-hidden
                        />
                        <div>
                          <div className="text-sm font-medium">
                            {name} ({hex}) — {count}
                          </div>
                          <div className="text-xs text-muted-foreground">{flowers}</div>
                        </div>
                      </li>
                    )
                  })}
              </ul>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
