import AVFoundation
import Foundation
import ScreenCaptureKit

@available(macOS 13.0, *)
class AudioCaptureApp {
    let webSocket: WebSocketClient
    var captureManager: AudioCaptureManager?
    let microphones: MicrophoneCaptureManager
    private let windowList = WindowList()

    init() {
        let socket = WebSocketClient()
        webSocket = socket
        microphones = MicrophoneCaptureManager(socket: socket)
    }
    
    func run() {
        captureManager = AudioCaptureManager(webSocket: webSocket)
        
        webSocket.onConnect = {
            print("Connected to server")
        }
        
        webSocket.onMessage = { [weak self] message in
            self?.handleMessage(message)
        }
        
        webSocket.onDisconnect = { [weak self] wasReplaced in
            print("Disconnected from server")
            Task {
                await self?.releaseCaptures()
                guard !wasReplaced else { return }
                try? await Task.sleep(nanoseconds: 2_000_000_000)
                self?.connectToServer()
            }
        }
        
        connectToServer()
        
        // Keep running
        RunLoop.main.run()
    }
    
    private func releaseCaptures() async {
        await microphones.stopAll()
        await captureManager?.stopAllCaptures()
    }

    func connectToServer() {
        let envUrl = ProcessInfo.processInfo.environment["AUDIO_STREAMER_SERVER"]
        let serverURL = URL(string: envUrl ?? "ws://localhost:3456/api/audio-input")!
        // The URL carries the per-launch control token in its query string.
        // Log the path only — stdout is piped into the app log, which ends up
        // in bug reports.
        var redacted = URLComponents(url: serverURL, resolvingAgainstBaseURL: false)
        redacted?.query = nil
        print("Connecting to \(redacted?.string ?? "the audio server")...")
        webSocket.connect(to: serverURL)
    }
    
    func handleMessage(_ message: String) {
        guard let data = message.data(using: .utf8),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let type = json["type"] as? String else {
            return
        }

        Task {
            if type == "stop_capture" {
                await stopCapture(streamId: json["streamId"] as? String)
                return
            }
            guard let requestId = json["requestId"] as? String else { return }
            var answer = await answerRequest(type, json)
            answer["type"] = "answer"
            answer["requestId"] = requestId
            webSocket.sendJSON(answer)
        }
    }

    private func answerRequest(_ type: String, _ request: [String: Any]) async -> [String: Any] {
        do {
            switch type {
            case "permission_status":
                return recordingAccess()
            case "request_permission":
                _ = await MainActor.run { CGRequestScreenCaptureAccess() }
                return recordingAccess()
            case "list_apps":
                return ["apps": try await windowList.listApps()]
            case "list_microphones":
                return [
                    "devices": CaptureDevice.list().filter { !$0.isVirtual }.map { $0.json },
                    "activeStreamIds": await microphones.activeStreamIds(),
                    "permission": microphoneAccessStatus()
                ]
            case "list_audio_devices":
                return ["devices": CaptureDevice.list().filter { $0.channelCount >= 2 }.map { $0.json }]
            case "start_capture":
                return ["streamId": try await startCapture(request["source"] as? [String: Any] ?? [:])]
            default:
                throw invalidCaptureRequest()
            }
        } catch {
            return captureFailure(error)
        }
    }

    private func recordingAccess() -> [String: Any] {
        ["recording": CGPreflightScreenCaptureAccess() ? "granted" : "missing"]
    }

    private func startCapture(_ source: [String: Any]) async throws -> String {
        guard let captureManager else { throw invalidCaptureRequest() }
        switch source["kind"] as? String {
        case "app":
            return try await startWindowCapture(source, with: captureManager)
        case "microphone":
            guard let uid = source["deviceUID"] as? String, let channel = source["channel"] as? Int else {
                throw invalidCaptureRequest()
            }
            return try await microphones.start(uid: uid, channel: channel)
        case "device":
            guard let uid = source["deviceUID"] as? String, let firstChannel = source["firstChannel"] as? Int else {
                throw invalidCaptureRequest()
            }
            return try await captureManager.startDeviceCapture(uid: uid, firstChannel: firstChannel)
        default:
            throw invalidCaptureRequest()
        }
    }

    private func startWindowCapture(_ source: [String: Any], with captureManager: AudioCaptureManager) async throws -> String {
        guard let windowID = source["id"] as? Int,
              let title = source["title"] as? String,
              let ownerPID = source["appPid"] as? Int,
              let ownerAppName = source["appName"] as? String else {
            throw invalidCaptureRequest()
        }
        print("🎬 Starting window capture for \(ownerAppName) - \(title) (WindowID: \(windowID))")
        let window = CapturedWindow(id: CGWindowID(windowID), title: title, ownerPID: pid_t(ownerPID), ownerAppName: ownerAppName)
        try await captureManager.startWindowCapture(window)
        return window.streamId
    }

    private func stopCapture(streamId: String?) async {
        guard let streamId else { return }
        print("⏹️ Stopping capture for \(streamId)")
        if streamId.hasPrefix("microphone_") {
            await microphones.stop(streamId: streamId)
        } else if streamId.hasPrefix("device_") {
            captureManager?.stopDeviceCapture(streamId: streamId)
        } else {
            await captureManager?.stopCapture(streamId: streamId)
        }
    }
}
