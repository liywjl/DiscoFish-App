import Foundation

// Entry point
if #available(macOS 13.0, *) {
    print("Audio Capture Helper starting...")
    let app = AudioCaptureApp()
    app.run()
} else {
    print("This app requires macOS 13.0 or later")
    exit(1)
}
