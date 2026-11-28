// Crops a PNG to its top-left W×H pixels: swift croptop.swift in.png out.png 1200 630
import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

let a = CommandLine.arguments
guard a.count == 5, let w = Int(a[3]), let h = Int(a[4]),
	let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: a[1]) as CFURL, nil),
	let img = CGImageSourceCreateImageAtIndex(src, 0, nil),
	let cropped = img.cropping(to: CGRect(x: 0, y: 0, width: w, height: h)),
	let dst = CGImageDestinationCreateWithURL(URL(fileURLWithPath: a[2]) as CFURL, UTType.png.identifier as CFString, 1, nil)
else { fputs("usage: croptop in.png out.png width height\n", stderr); exit(1) }
CGImageDestinationAddImage(dst, cropped, nil)
exit(CGImageDestinationFinalize(dst) ? 0 : 1)
