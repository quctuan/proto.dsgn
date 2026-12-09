import AppKit

// Renders the Proto Local Agent app icon (white XOR Frames mark on a black tile)
// into a macOS .iconset folder. Geometry follows the macOS icon grid: a 1024 pt
// canvas with an 824 pt tile inset by 100 pt.

let output = URL(fileURLWithPath: CommandLine.arguments.dropFirst().first ?? "AppIcon.iconset")
try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)

// Filled cells of the 6 × 6 brand mark as (column, row), row 0 at the top.
let cells: [(Int, Int)] = [
    (0, 0), (1, 0), (2, 0), (3, 0),
    (0, 1), (3, 1),
    (0, 2), (2, 2), (4, 2), (5, 2),
    (0, 3), (1, 3), (3, 3), (5, 3),
    (2, 4), (5, 4),
    (2, 5), (3, 5), (4, 5), (5, 5),
]

func render(pixels: Int) -> Data {
    guard let bitmap = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
    ), let context = NSGraphicsContext(bitmapImageRep: bitmap) else {
        fatalError("Could not create the icon bitmap.")
    }
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = context
    let scale = CGFloat(pixels) / 1024
    context.cgContext.scaleBy(x: scale, y: scale)

    let tile = NSRect(x: 100, y: 100, width: 824, height: 824)
    let body = NSBezierPath(roundedRect: tile, xRadius: 185, yRadius: 185)

    NSGraphicsContext.saveGraphicsState()
    let shadow = NSShadow()
    shadow.shadowColor = NSColor.black.withAlphaComponent(0.3)
    shadow.shadowOffset = NSSize(width: 0, height: -10 * scale)
    shadow.shadowBlurRadius = 20 * scale
    shadow.set()
    NSColor(srgbRed: 0.039, green: 0.039, blue: 0.039, alpha: 1).setFill()
    body.fill()
    NSGraphicsContext.restoreGraphicsState()

    // Hairline edge keeps the tile readable on a dark Dock.
    let edge = NSBezierPath(roundedRect: tile.insetBy(dx: 2, dy: 2), xRadius: 183, yRadius: 183)
    edge.lineWidth = 4
    NSColor(white: 1, alpha: 0.12).setStroke()
    edge.stroke()

    // Mark spans ~56% of the tile, matching the brand app icon proportions.
    let pitch: CGFloat = 78
    let size: CGFloat = 70.4
    let span = pitch * 5 + size
    let origin = (1024 - span) / 2
    NSColor.white.setFill()
    for (column, row) in cells {
        let x = origin + CGFloat(column) * pitch
        let y = 1024 - origin - CGFloat(row) * pitch - size
        NSBezierPath(roundedRect: NSRect(x: x, y: y, width: size, height: size), xRadius: 3.5, yRadius: 3.5).fill()
    }

    NSGraphicsContext.restoreGraphicsState()
    guard let png = bitmap.representation(using: .png, properties: [:]) else {
        fatalError("Could not encode the icon.")
    }
    return png
}

for points in [16, 32, 128, 256, 512] {
    try render(pixels: points).write(to: output.appendingPathComponent("icon_\(points)x\(points).png"))
    try render(pixels: points * 2).write(to: output.appendingPathComponent("icon_\(points)x\(points)@2x.png"))
}
