import Foundation
import ScreenCaptureKit
import os

@available(macOS 13.0, *)
struct ScreenCaptureTarget {
    let streamId: String
    let label: String
    let frameKind: UInt32
    let frameId: UInt32
    let registerMessage: [String: Any]
    let makeFilter: (SCShareableContent) throws -> SCContentFilter

    static func app(pid: pid_t, appName: String) -> ScreenCaptureTarget {
        let streamId = "stream_\(pid)"
        return ScreenCaptureTarget(
            streamId: streamId,
            label: "\(appName) (PID: \(pid))",
            frameKind: 0,
            frameId: UInt32(pid),
            registerMessage: [
                "type": "register_stream",
                "streamId": streamId,
                "appName": appName,
                "appPid": pid
            ],
            makeFilter: { content in
                guard content.applications.contains(where: { $0.processID == pid }) else {
                    throw NSError(domain: "AudioCapture", code: 1, userInfo: [NSLocalizedDescriptionKey: "App not found: \(appName)"])
                }
                guard let display = content.displays.first else {
                    throw NSError(domain: "AudioCapture", code: 2, userInfo: [NSLocalizedDescriptionKey: "No display found"])
                }
                // Exclude all apps except the one we want
                let otherApps = content.applications.filter { $0.processID != pid }
                return SCContentFilter(display: display, excludingApplications: otherApps, exceptingWindows: [])
            }
        )
    }

    static func window(windowID: CGWindowID, windowTitle: String, ownerPID: pid_t, ownerAppName: String) -> ScreenCaptureTarget {
        let streamId = "window_\(windowID)"
        return ScreenCaptureTarget(
            streamId: streamId,
            label: "\(ownerAppName) - \(windowTitle) (WindowID: \(windowID))",
            frameKind: 1,
            frameId: UInt32(windowID),
            registerMessage: [
                "type": "register_stream",
                "streamId": streamId,
                "appName": "\(ownerAppName) - \(windowTitle)",
                "appPid": ownerPID,
                "windowID": windowID,
                "isWindowCapture": true
            ],
            makeFilter: { content in
                // Find the window in the shareable content
                guard let window = content.windows.first(where: { $0.windowID == windowID }) else {
                    throw NSError(domain: "AudioCapture", code: 3, userInfo: [NSLocalizedDescriptionKey: "Window not found: \(windowTitle)"])
                }
                // Window filters capture audio from the entire owning application.
                return SCContentFilter(desktopIndependentWindow: window)
            }
        )
    }
}

@available(macOS 13.0, *)
final class ScreenAudioCapture: NSObject, ManagedCapture, SCStreamDelegate, SCStreamOutput {
    let target: ScreenCaptureTarget
    var streamId: String { target.streamId }
    private var stream: SCStream?
    private weak var webSocket: WebSocketClient?
    var onStoppedWithError: ((ScreenAudioCapture) -> Void)?
    private let registration = OSAllocatedUnfairLock(initialState: false)
    private var isRegistered: Bool { registration.withLock { $0 } }

    init(target: ScreenCaptureTarget, webSocket: WebSocketClient) {
        self.target = target
        self.webSocket = webSocket
        super.init()
    }

    func open() async throws {
        try requireRecordingAccess()
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
        let filter = try target.makeFilter(content)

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
        try stream?.addStreamOutput(self, type: .audio, sampleHandlerQueue: DispatchQueue(label: "audio.capture.\(target.streamId)"))

        try await stream?.startCapture()
    }

    func close() async {
        try? await stream?.stopCapture()
        stream = nil
        print("⏹️ Stopped capture for \(target.label)")
    }

    func register() {
        registration.withLock { $0 = true }
        webSocket?.sendJSON(target.registerMessage)
        print("✅ Started capture for \(target.label)")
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
              let frame = stereoFrame(kind: target.frameKind, id: target.frameId, from: sampleBuffer) else { return }
        webSocket?.sendBinary(frame)
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        print("❌ Stream stopped with error for \(target.label): \(error)")
        self.stream = nil
        webSocket?.sendJSON(captureFailure(error))
        onStoppedWithError?(self)
    }
}
