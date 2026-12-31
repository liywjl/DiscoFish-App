import Foundation
import ScreenCaptureKit
import os

private let windowFrameKind: UInt32 = 1

@available(macOS 13.0, *)
struct CapturedWindow {
    let id: CGWindowID
    let title: String
    let ownerPID: pid_t
    let ownerAppName: String

    var streamId: String { "window_\(id)" }
    var label: String { "\(ownerAppName) - \(title) (WindowID: \(id))" }

    var registerMessage: [String: Any] {
        [
            "type": "register_stream",
            "streamId": streamId,
            "appName": "\(ownerAppName) - \(title)",
            "appPid": ownerPID,
            "windowID": id,
            "isWindowCapture": true
        ]
    }

    func makeFilter(from content: SCShareableContent) throws -> SCContentFilter {
        guard let window = content.windows.first(where: { $0.windowID == id }) else {
            throw NSError(domain: "AudioCapture", code: 3, userInfo: [NSLocalizedDescriptionKey: "Window not found: \(title)"])
        }
        // Window filters capture audio from the entire owning application.
        return SCContentFilter(desktopIndependentWindow: window)
    }
}

@available(macOS 13.0, *)
final class ScreenAudioCapture: NSObject, ManagedCapture, SCStreamDelegate, SCStreamOutput {
    let window: CapturedWindow
    var streamId: String { window.streamId }
    private var stream: SCStream?
    private weak var webSocket: WebSocketClient?
    var onStoppedWithError: ((ScreenAudioCapture) -> Void)?
    private let registration = OSAllocatedUnfairLock(initialState: false)
    private var isRegistered: Bool { registration.withLock { $0 } }

    init(window: CapturedWindow, webSocket: WebSocketClient) {
        self.window = window
        self.webSocket = webSocket
        super.init()
    }

    func open() async throws {
        try requireRecordingAccess()
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
        let filter = try window.makeFilter(from: content)

        let config = SCStreamConfiguration()
        config.capturesAudio = true
        config.excludesCurrentProcessAudio = true
        config.sampleRate = 48000
        config.channelCount = 2

        // Minimal video
        config.width = 2
        config.height = 2
        config.minimumFrameInterval = CMTime(value: 1, timescale: 1)

        stream = SCStream(filter: filter, configuration: config, delegate: self)
        try stream?.addStreamOutput(self, type: .audio, sampleHandlerQueue: DispatchQueue(label: "audio.capture.\(window.streamId)"))

        try await stream?.startCapture()
    }

    func close() async {
        try? await stream?.stopCapture()
        stream = nil
        print("⏹️ Stopped capture for \(window.label)")
    }

    func register() {
        registration.withLock { $0 = true }
        webSocket?.sendJSON(window.registerMessage)
        print("✅ Started capture for \(window.label)")
    }

    func unregister() {
        let wasRegistered = registration.withLock { isRegistered -> Bool in
            defer { isRegistered = false }
            return isRegistered
        }
        guard wasRegistered else { return }
        webSocket?.sendJSON(["type": "stop_stream", "streamId": streamId])
    }

    // SCStreamOutput delegate
    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .audio, isRegistered,
              let frame = stereoFrame(kind: windowFrameKind, id: window.id, from: sampleBuffer) else { return }
        webSocket?.sendBinary(frame)
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        print("❌ Stream stopped with error for \(window.label): \(error)")
        self.stream = nil
        webSocket?.sendJSON(captureFailure(error))
        onStoppedWithError?(self)
    }
}
