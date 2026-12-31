import AVFoundation
import Foundation

@available(macOS 13.0, *)
class AudioCaptureManager {
    private var webSocket: WebSocketClient
    private let screenCaptures = CaptureRegistry<ScreenAudioCapture>()
    private let capturesLock = NSLock()
    private var deviceCaptures: [String: DeviceCapture] = [:]

    init(webSocket: WebSocketClient) {
        self.webSocket = webSocket
    }

    func startDeviceCapture(uid: String, firstChannel: Int) async throws -> String {
        guard let device = CaptureDevice.list().first(where: { $0.uid == uid }), firstChannel > 0, firstChannel % 2 == 1, firstChannel + 1 <= device.channelCount else {
            throw NSError(domain: "DeviceCapture", code: 1, userInfo: [NSLocalizedDescriptionKey: "Device or channel pair is no longer available"])
        }
        guard await AVCaptureDevice.requestAccess(for: .audio) else {
            throw NSError(domain: "DeviceCapture", code: 2, userInfo: [NSLocalizedDescriptionKey: "Allow microphone access in System Settings to capture an audio input device"])
        }
        return try capturesLock.withLock {
            let capture = DeviceCapture(device: device, firstChannel: firstChannel, socket: webSocket)
            if deviceCaptures[capture.streamId]?.isRunning != true {
                deviceCaptures.removeValue(forKey: capture.streamId)?.stop()
                try capture.start()
                deviceCaptures[capture.streamId] = capture
            }
            return capture.streamId
        }
    }

    func stopDeviceCapture(streamId: String) {
        let capture = capturesLock.withLock { deviceCaptures.removeValue(forKey: streamId) }
        capture?.stop()
    }

    func startWindowCapture(_ window: CapturedWindow) async throws {
        try requireRecordingAccess()
        let capture = ScreenAudioCapture(window: window, webSocket: webSocket)
        capture.onStoppedWithError = { [screenCaptures] capture in
            screenCaptures.forget(capture)
        }
        try await screenCaptures.start(capture)
        print("📊 Active captures: \(screenCaptures.activeCount)")
    }

    func stopCapture(streamId: String) async {
        await screenCaptures.stop(streamId: streamId)
        print("📊 Active captures: \(screenCaptures.activeCount)")
    }

    func stopAllCaptures() async {
        let allDeviceCaptures = capturesLock.withLock { () -> [DeviceCapture] in
            let devices = Array(deviceCaptures.values)
            deviceCaptures.removeAll()
            return devices
        }

        for capture in allDeviceCaptures { capture.stop() }
        await screenCaptures.stopAll()
        print("📊 All captures stopped")
    }
}
