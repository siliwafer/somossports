// Renders SVGs to square PNGs with AppKit. Input: a file of "svg<TAB>png<TAB>size" lines.
// Used by generate.py; run on macOS.
import AppKit

let list = try! String(contentsOfFile: CommandLine.arguments[1], encoding: .utf8)
for line in list.split(separator: "\n") {
    let parts = line.split(separator: "\t").map(String.init)
    guard parts.count == 3, let size = Int(parts[2]), let image = NSImage(contentsOfFile: parts[0]) else {
        FileHandle.standardError.write("skipped: \(line)\n".data(using: .utf8)!)
        exit(1)
    }
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8, samplesPerPixel: 4,
                               hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    rep.size = NSSize(width: size, height: size)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    NSGraphicsContext.current?.imageInterpolation = .high
    image.draw(in: NSRect(x: 0, y: 0, width: size, height: size), from: .zero, operation: .copy, fraction: 1)
    NSGraphicsContext.restoreGraphicsState()
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: parts[1]))
}
