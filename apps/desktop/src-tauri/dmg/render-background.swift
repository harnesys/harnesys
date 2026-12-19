#!/usr/bin/env swift
// Renders the macOS DMG background image (660x400 pt @2x, 144 dpi) to match the
// bundle layout in tauri.conf.json:
//   Harnesys.app            centered at (180, 170)
//   Applications shortcut   centered at (480, 170)
// Finder draws icon labels in black over a custom background picture (in both
// Light and Dark appearance), so this uses a warm light paper palette where
// Finder's native labels stay readable without workarounds.
// Keep the visible content within the top 372 pt: Finder crops the bottom of the
// 400 pt window to the title bar. The background is top-left anchored at 1:1.
import AppKit

let W: CGFloat = 660
let H: CGFloat = 400
let scale: CGFloat = 2
let output = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "background.png"

func rgb(_ hex: UInt32, _ alpha: CGFloat = 1) -> NSColor {
    NSColor(
        srgbRed: CGFloat((hex >> 16) & 0xff) / 255,
        green: CGFloat((hex >> 8) & 0xff) / 255,
        blue: CGFloat(hex & 0xff) / 255,
        alpha: alpha
    )
}

let space = CGColorSpace(name: CGColorSpace.sRGB)!
let pxW = Int(W * scale)
let pxH = Int(H * scale)
guard let ctx = CGContext(
    data: nil,
    width: pxW,
    height: pxH,
    bitsPerComponent: 8,
    bytesPerRow: 0,
    space: space,
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
) else { fatalError("cannot create bitmap context") }

// 2x backing scale, then top-left origin in points.
ctx.scaleBy(x: scale, y: scale)
ctx.translateBy(x: 0, y: H)
ctx.scaleBy(x: 1, y: -1)

let nsctx = NSGraphicsContext(cgContext: ctx, flipped: true)
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = nsctx

// Warm paper gradient.
let paperColors = [rgb(0xf9f5ee).cgColor, rgb(0xf4eee4).cgColor, rgb(0xebe3d5).cgColor] as CFArray
let paper = CGGradient(colorsSpace: space, colors: paperColors, locations: [0.0, 0.5, 1.0])!
ctx.drawLinearGradient(
    paper,
    start: CGPoint(x: W / 2, y: 0),
    end: CGPoint(x: W / 2, y: H),
    options: []
)

// Soft amber daylight behind the icon row.
let glowColors = [
    rgb(0xe8954a, 0.16).cgColor,
    rgb(0xe8954a, 0.06).cgColor,
    rgb(0xe8954a, 0.0).cgColor,
] as CFArray
let glow = CGGradient(colorsSpace: space, colors: glowColors, locations: [0.0, 0.5, 1.0])!
let glowCenter = CGPoint(x: W / 2, y: 166)
ctx.drawRadialGradient(
    glow,
    startCenter: glowCenter,
    startRadius: 0,
    endCenter: glowCenter,
    endRadius: 285,
    options: []
)

// Very fine dot grid for subtle texture.
ctx.setFillColor(rgb(0x3b3126, 0.06).cgColor)
for x in stride(from: CGFloat(22), to: W, by: 24) {
    for y in stride(from: CGFloat(22), to: H - 20, by: 24) {
        let ax = x - 180
        let ay = y - 170
        let bx = x - 480
        let by = y - 170
        if ax * ax + ay * ay < 82 * 82 || bx * bx + by * by < 82 * 82 { continue }
        // Keep the label row and footer airy.
        if (y > 232 && y < 280) || y > 326 { continue }
        ctx.fillEllipse(in: CGRect(x: x - 0.7, y: y - 0.7, width: 1.4, height: 1.4))
    }
}

// Gentle warm vignette toward the edges.
let vignetteColors = [
    rgb(0x9a7a4c, 0.0).cgColor,
    rgb(0x9a7a4c, 0.0).cgColor,
    rgb(0x9a7a4c, 0.14).cgColor,
] as CFArray
let vignette = CGGradient(colorsSpace: space, colors: vignetteColors, locations: [0.0, 0.62, 1.0])!
ctx.drawRadialGradient(
    vignette,
    startCenter: CGPoint(x: W / 2, y: 168),
    startRadius: 0,
    endCenter: CGPoint(x: W / 2, y: 168),
    endRadius: 440,
    options: []
)

func drawBrandTile(_ rect: CGRect) {
    let radius = rect.width * 0.24
    let tile = CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil)

    // Soft contact shadow to lift the tile off the paper.
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: 2), blur: 5, color: rgb(0x4a1d07, 0.28).cgColor)
    ctx.setFillColor(rgb(0xc4622d).cgColor)
    ctx.addPath(tile)
    ctx.fillPath()
    ctx.restoreGState()

    ctx.saveGState()
    ctx.addPath(tile)
    ctx.clip()

    let tileColors = [rgb(0xd06a33).cgColor, rgb(0xc4622d).cgColor, rgb(0xad4e20).cgColor] as CFArray
    let tileGradient = CGGradient(colorsSpace: space, colors: tileColors, locations: [0.0, 0.5, 1.0])!
    ctx.drawLinearGradient(
        tileGradient,
        start: CGPoint(x: rect.midX, y: rect.minY),
        end: CGPoint(x: rect.midX, y: rect.maxY),
        options: []
    )

    // Diagonal sheen.
    let sweepColors = [rgb(0xffffff, 0.16).cgColor, rgb(0xffffff, 0.0).cgColor] as CFArray
    let sweep = CGGradient(colorsSpace: space, colors: sweepColors, locations: [0.0, 1.0])!
    ctx.drawLinearGradient(
        sweep,
        start: CGPoint(x: rect.minX, y: rect.minY),
        end: CGPoint(x: rect.minX + rect.width * 0.9, y: rect.maxY),
        options: []
    )

    // Strap H mark from icons/app-icon.svg, scaled from its 512-unit viewBox.
    let s = rect.width / 512
    func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
        CGPoint(x: rect.minX + x * s, y: rect.minY + y * s)
    }
    func polygon(_ points: [(CGFloat, CGFloat)]) {
        ctx.beginPath()
        for (i, p) in points.enumerated() {
            let q = pt(p.0, p.1)
            if i == 0 { ctx.move(to: q) } else { ctx.addLine(to: q) }
        }
        ctx.closePath()
        ctx.fillPath()
    }
    ctx.setFillColor(rgb(0xffffff).cgColor)
    polygon([(122, 96), (190, 96), (190, 390), (122, 428)])
    polygon([(322, 96), (390, 96), (390, 428), (322, 390)])
    ctx.addPath(CGPath(
        roundedRect: CGRect(
            x: rect.minX + 122 * s,
            y: rect.minY + 224 * s,
            width: 268 * s,
            height: 64 * s
        ),
        cornerWidth: 32 * s,
        cornerHeight: 32 * s,
        transform: nil
    ))
    ctx.fillPath()

    ctx.restoreGState()
}

func textSize(_ string: String, font: NSFont, tracking: CGFloat) -> NSSize {
    let attrs: [NSAttributedString.Key: Any] = [.font: font, .kern: tracking]
    return (string as NSString).size(withAttributes: attrs)
}

func drawText(
    _ string: String,
    font: NSFont,
    color: NSColor,
    tracking: CGFloat = 0,
    at point: CGPoint
) {
    let attrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .foregroundColor: color,
        .kern: tracking,
    ]
    (string as NSString).draw(at: point, withAttributes: attrs)
}

// Brand lockup, centered near the top.
let wordmark = "Harnesys"
let wordFont = NSFont.systemFont(ofSize: 23, weight: .semibold)
let wordTracking: CGFloat = -0.2
let wordSize = textSize(wordmark, font: wordFont, tracking: wordTracking)
let tileSide: CGFloat = 26
let tileGap: CGFloat = 9
let lockupWidth = tileSide + tileGap + wordSize.width
let lockupX = (W - lockupWidth) / 2
let tileRect = CGRect(x: lockupX, y: 26, width: tileSide, height: tileSide)
drawBrandTile(tileRect)
drawText(
    wordmark,
    font: wordFont,
    color: rgb(0x1c211e),
    tracking: wordTracking,
    at: CGPoint(x: tileRect.maxX + tileGap, y: 23)
)

let kicker = "A CONTROL PLANE FOR YOUR AI AGENT TEAM"
let kickerFont = NSFont.monospacedSystemFont(ofSize: 8.5, weight: .medium)
let kickerTracking: CGFloat = 1.35
let kickerSize = textSize(kicker, font: kickerFont, tracking: kickerTracking)
drawText(
    kicker,
    font: kickerFont,
    color: rgb(0x746c60),
    tracking: kickerTracking,
    at: CGPoint(x: (W - kickerSize.width) / 2, y: 64)
)

// Drag arrow between the app icon (x=180) and Applications (x=480), centered at x=330.
let arrowY: CGFloat = 164
let arrowStart: CGFloat = 272
let arrowEnd: CGFloat = 374
let arrowTip: CGFloat = 389

func arrowPath() {
    ctx.beginPath()
    ctx.move(to: CGPoint(x: arrowStart, y: arrowY))
    ctx.addLine(to: CGPoint(x: arrowEnd, y: arrowY))
    ctx.move(to: CGPoint(x: arrowTip - 14, y: arrowY - 11))
    ctx.addLine(to: CGPoint(x: arrowTip, y: arrowY))
    ctx.addLine(to: CGPoint(x: arrowTip - 14, y: arrowY + 11))
}

// Warm glow behind the arrow.
ctx.saveGState()
arrowPath()
ctx.setLineWidth(12)
ctx.setLineCap(.round)
ctx.setLineJoin(.round)
ctx.setStrokeColor(rgb(0xe8954a, 0.16).cgColor)
ctx.strokePath()
ctx.restoreGState()

// Gradient-stroked arrow.
ctx.saveGState()
arrowPath()
ctx.setLineWidth(3.5)
ctx.setLineCap(.round)
ctx.setLineJoin(.round)
ctx.replacePathWithStrokedPath()
ctx.clip()
let arrowColors = [rgb(0xc4622d, 0.62).cgColor, rgb(0x9e4318, 1.0).cgColor] as CFArray
let arrowGradient = CGGradient(colorsSpace: space, colors: arrowColors, locations: [0.0, 1.0])!
ctx.drawLinearGradient(
    arrowGradient,
    start: CGPoint(x: arrowStart, y: arrowY),
    end: CGPoint(x: arrowTip, y: arrowY),
    options: []
)
ctx.restoreGState()

// Label under the arrow.
let hint = "Drag to Applications"
let hintFont = NSFont.systemFont(ofSize: 11, weight: .medium)
let hintTracking: CGFloat = 0.1
let hintSize = textSize(hint, font: hintFont, tracking: hintTracking)
drawText(
    hint,
    font: hintFont,
    color: rgb(0x343a35),
    tracking: hintTracking,
    at: CGPoint(x: (W - hintSize.width) / 2, y: 187)
)

// Footer inside the visible content area (Finder crops below ~372 pt).
let footer = "harnesys.github.io  ·  macOS 13.0 or later"
let footerFont = NSFont.monospacedSystemFont(ofSize: 8.5, weight: .regular)
let footerTracking: CGFloat = 0.7
let footerSize = textSize(footer, font: footerFont, tracking: footerTracking)
drawText(
    footer,
    font: footerFont,
    color: rgb(0x8c8274),
    tracking: footerTracking,
    at: CGPoint(x: (W - footerSize.width) / 2, y: 344)
)

NSGraphicsContext.restoreGraphicsState()

guard let image = ctx.makeImage() else { fatalError("cannot snapshot context") }
let rep = NSBitmapImageRep(cgImage: image)
rep.size = NSSize(width: W, height: H)
guard let png = rep.representation(using: .png, properties: [:]) else { fatalError("cannot encode png") }
let url = URL(fileURLWithPath: output)
try png.write(to: url)
print("wrote \(output) \(pxW)x\(pxH) @\(Int(scale))x")
