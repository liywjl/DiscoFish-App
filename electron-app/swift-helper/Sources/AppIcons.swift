import AppKit

private let iconSize = NSSize(width: 64, height: 64)

final class AppIconCache {
    private let lock = NSLock()
    private var encodedIcons: [String: String] = [:]

    func base64PNG(for app: NSRunningApplication) -> String? {
        let key = app.bundleIdentifier ?? "pid:\(app.processIdentifier)"
        if let cached = lock.withLock({ encodedIcons[key] }) {
            return cached
        }
        guard let icon = app.icon, let encoded = encodePNG(icon) else { return nil }
        lock.withLock { encodedIcons[key] = encoded }
        return encoded
    }
}

private func encodePNG(_ icon: NSImage) -> String? {
    guard let representation = icon.bestRepresentation(for: NSRect(origin: .zero, size: iconSize), context: nil, hints: nil) else {
        return nil
    }
    let resizedIcon = NSImage(size: iconSize, flipped: false) { rect in
        representation.draw(in: rect)
    }
    guard let tiffData = resizedIcon.tiffRepresentation,
          let bitmap = NSBitmapImageRep(data: tiffData),
          let pngData = bitmap.representation(using: .png, properties: [:]) else {
        return nil
    }
    return pngData.base64EncodedString()
}
