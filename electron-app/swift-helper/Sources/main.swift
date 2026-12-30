import Foundation
import ScreenCaptureKit
import AVFoundation
import AppKit

func requireRecordingAccess() throws {
    guard CGPreflightScreenCaptureAccess() else {
        throw NSError(domain: "DiscoFishPermission", code: 1, userInfo: [NSLocalizedDescriptionKey: "Enable DiscoFish in System Settings → Privacy & Security → Screen & System Audio Recording."])
    }
}

func invalidCaptureRequest(_ request: [String: Any]) -> [String: Any] {
    [
        "type": "capture_error",
        "code": "invalid_request",
        "error": "The capture request is missing required fields.",
        "requestId": request["requestId"] ?? ""
    ]
}

func captureFailure(_ error: Error) -> [String: Any] {
    let native = error as NSError
    let denied = native.domain == "DiscoFishPermission" ||
        (native.domain == SCStreamErrorDomain && native.code == SCStreamError.Code.userDeclined.rawValue)
    return [
        "type": "capture_error",
        "code": denied ? "recording_permission_missing" : "capture_failed",
        "error": denied
            ? "Enable DiscoFish in System Settings. Access is checked automatically."
            : "Audio capture failed. Retry audio setup or restart DiscoFish.",
        "nativeDomain": native.domain,
        "nativeCode": native.code
    ]
}

// MARK: - WebSocket Client

class WebSocketClient: NSObject, URLSessionWebSocketDelegate {
    private static let replacedCloseCode = 4001

    private let connectionLock = NSLock()
    private var webSocket: URLSessionWebSocketTask?
    private var session: URLSession?
    var onMessage: ((String) -> Void)?
    var onConnect: (() -> Void)?
    var onDisconnect: ((_ wasReplaced: Bool) -> Void)?

    private var currentTask: URLSessionWebSocketTask? {
        connectionLock.withLock { webSocket }
    }

    func connect(to url: URL) {
        let newSession = URLSession(configuration: .default, delegate: self, delegateQueue: OperationQueue())
        let task = newSession.webSocketTask(with: url)
        let previousSession = connectionLock.withLock { () -> URLSession? in
            let previous = session
            session = newSession
            webSocket = task
            return previous
        }
        previousSession?.invalidateAndCancel()
        task.resume()
        receiveMessage(on: task)
    }

    func send(_ message: String) {
        currentTask?.send(.string(message)) { error in
            if let error = error {
                print("WebSocket send error: \(error)")
            }
        }
    }

    func sendJSON(_ payload: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let text = String(data: data, encoding: .utf8) else { return }
        send(text)
    }

    func sendBinary(_ data: Data) {
        currentTask?.send(.data(data)) { error in
            if let error = error {
                print("WebSocket binary send error: \(error)")
            }
        }
    }

    private func receiveMessage(on task: URLSessionWebSocketTask) {
        task.receive { [weak self] result in
            guard let self else { return }
            switch result {
            case .success(.string(let text)):
                self.onMessage?(text)
                self.receiveMessage(on: task)
            case .success:
                self.receiveMessage(on: task)
            case .failure(let error):
                print("WebSocket receive error: \(error)")
                self.connectionEnded(task)
            }
        }
    }

    private func connectionEnded(_ task: URLSessionWebSocketTask) {
        let endedSession = connectionLock.withLock { () -> URLSession? in
            guard webSocket === task else { return nil }
            let ended = session
            webSocket = nil
            session = nil
            return ended
        }
        guard let endedSession else { return }
        endedSession.invalidateAndCancel()
        onDisconnect?(task.closeCode.rawValue == Self.replacedCloseCode)
    }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
        print("WebSocket connected")
        onConnect?()
    }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didCloseWith closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) {
        print("WebSocket closed")
        connectionEnded(webSocketTask)
    }
}

// MARK: - Audio Capture Manager (supports multiple streams)

@available(macOS 13.0, *)
class AudioCaptureManager {
    private var webSocket: WebSocketClient
    private let icons = AppIconCache()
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

    private func regularApplicationsByPID() -> [pid_t: NSRunningApplication] {
        let regular = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }
        return Dictionary(regular.map { ($0.processIdentifier, $0) }, uniquingKeysWith: { first, _ in first })
    }

    func listApps() async throws -> [[String: Any]] {
        try requireRecordingAccess()
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
        let runningApps = regularApplicationsByPID()

        return content.applications.compactMap { app in
            // Only include regular apps
            guard let runningApp = runningApps[app.processID] else { return nil }
            var appInfo: [String: Any] = [
                "pid": app.processID,
                "name": app.applicationName,
                "bundleId": app.bundleIdentifier
            ]
            appInfo["icon"] = icons.base64PNG(for: runningApp)
            return appInfo
        }
    }

    private func isListableWindow(_ window: SCWindow) -> Bool {
        guard let title = window.title, !title.isEmpty else { return false }
        guard window.windowLayer == 0 else { return false }
        return window.frame.width >= 40 && window.frame.height >= 40
    }

    private func isBetterListing(_ candidate: SCWindow, than current: SCWindow) -> Bool {
        if candidate.isOnScreen != current.isOnScreen {
            return candidate.isOnScreen
        }
        let candidateArea = candidate.frame.width * candidate.frame.height
        let currentArea = current.frame.width * current.frame.height
        return candidateArea > currentArea
    }

    private func chooseListedWindows(_ windows: [SCWindow]) -> [SCWindow] {
        var chosenWindows: [String: SCWindow] = [:]
        var chosenKeys: [String] = []
        for window in windows {
            guard isListableWindow(window), let ownerPID = window.owningApplication?.processID else {
                continue
            }
            let key = "\(ownerPID)|\(window.title ?? "")"
            if let current = chosenWindows[key] {
                if isBetterListing(window, than: current) {
                    chosenWindows[key] = window
                }
            } else {
                chosenWindows[key] = window
                chosenKeys.append(key)
            }
        }
        return chosenKeys.compactMap { chosenWindows[$0] }
    }

    func listWindows() async throws -> [[String: Any]] {
        try requireRecordingAccess()
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
        let runningApps = regularApplicationsByPID()
        let applications = Dictionary(content.applications.map { ($0.processID, $0) }, uniquingKeysWith: { first, _ in first })

        return chooseListedWindows(content.windows).compactMap { window in
            // Only include regular apps
            guard let windowTitle = window.title,
                  let ownerPID = window.owningApplication?.processID,
                  let app = applications[ownerPID],
                  let runningApp = runningApps[ownerPID] else {
                return nil
            }
            var windowInfo: [String: Any] = [
                "windowID": window.windowID,
                "title": windowTitle,
                "ownerPID": app.processID,
                "ownerAppName": app.applicationName,
                "bundleId": app.bundleIdentifier
            ]
            windowInfo["icon"] = icons.base64PNG(for: runningApp)
            return windowInfo
        }
    }

    func startCapture(pid: pid_t, appName: String) async throws {
        try requireRecordingAccess()
        try await startScreenCapture(ScreenAudioCapture(target: .app(pid: pid, appName: appName), webSocket: webSocket))
    }

    func startWindowCapture(windowID: CGWindowID, windowTitle: String, ownerPID: pid_t, ownerAppName: String) async throws {
        try requireRecordingAccess()
        let target = ScreenCaptureTarget.window(windowID: windowID, windowTitle: windowTitle, ownerPID: ownerPID, ownerAppName: ownerAppName)
        try await startScreenCapture(ScreenAudioCapture(target: target, webSocket: webSocket))
    }

    private func startScreenCapture(_ capture: ScreenAudioCapture) async throws {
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

// MARK: - Main

@available(macOS 13.0, *)
class AudioCaptureApp {
    let webSocket: WebSocketClient
    var captureManager: AudioCaptureManager?
    let microphones: MicrophoneCaptureManager

    init() {
        let socket = WebSocketClient()
        webSocket = socket
        microphones = MicrophoneCaptureManager(socket: socket)
    }
    
    func run() {
        captureManager = AudioCaptureManager(webSocket: webSocket)
        
        webSocket.onConnect = { [weak self] in
            print("Connected to server")
            // Send initial config
            self?.webSocket.sendJSON([
                "type": "config",
                "sampleRate": 48000,
                "channels": 2,
                "format": "float32"
            ])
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
            do {
                switch type {
                case "permission_status", "request_permission":
                    if type == "request_permission" {
                        _ = await MainActor.run { CGRequestScreenCaptureAccess() }
                    }
                    webSocket.sendJSON([
                        "type": "permission_status",
                        "requestId": json["requestId"] ?? "",
                        "recording": CGPreflightScreenCaptureAccess() ? "granted" : "missing"
                    ])
                case "connected":
                    print("✅ Server acknowledged connection")
                    // Request apps list after connection

                case "list_microphones", "start_microphone_capture":
                    var response: [String: Any] = ["type": "microphone_response", "requestId": json["requestId"] as? String ?? ""]
                    do {
                        if type == "list_microphones" {
                            response["devices"] = CaptureDevice.list().filter { !$0.isVirtual }.map { $0.json }
                            response["activeStreamIds"] = await microphones.activeStreamIds()
                        } else if let uid = json["deviceUID"] as? String, let channel = json["channel"] as? Int {
                            response["streamId"] = try await microphones.start(uid: uid, channel: channel)
                        }
                    } catch {
                        response["error"] = error.localizedDescription
                        let access = microphoneAccessStatus()
                        response["code"] = (access == "denied" || access == "restricted") ? "microphone_permission_missing" : "microphone_capture_failed"
                    }
                    response["permission"] = microphoneAccessStatus()
                    webSocket.sendJSON(response)

                case "list_audio_devices", "start_device_capture":
                    var response: [String: Any] = ["type": "device_response", "requestId": json["requestId"] as? String ?? ""]
                    do {
                        if type == "list_audio_devices" {
                            response["devices"] = CaptureDevice.list().filter { $0.channelCount >= 2 }.map { $0.json }
                        } else if let uid = json["deviceUID"] as? String, let first = json["firstChannel"] as? Int {
                            response["streamId"] = try await captureManager?.startDeviceCapture(uid: uid, firstChannel: first)
                        }
                    } catch { response["error"] = error.localizedDescription }
                    webSocket.sendJSON(response)
                
                case "list_apps":
                    print("📋 Fetching apps list...")
                    let apps = try await captureManager?.listApps() ?? []
                    print("📋 Found \(apps.count) apps")
                    webSocket.sendJSON([
                        "type": "apps_list",
                        "requestId": json["requestId"] ?? "",
                        "apps": apps
                    ])
                    print("📤 Sent apps list")
                
                case "list_windows":
                    let windows = try await captureManager?.listWindows() ?? []
                    webSocket.sendJSON([
                        "type": "windows_list",
                        "requestId": json["requestId"] ?? "",
                        "windows": windows
                    ])
                
                case "start_capture":
                    guard let pid = json["appPid"] as? Int,
                          let appName = json["appName"] as? String else {
                        webSocket.sendJSON(invalidCaptureRequest(json))
                        return
                    }
                    print("🎬 Starting capture for \(appName) (PID: \(pid))")
                    try await captureManager?.startCapture(pid: pid_t(pid), appName: appName)
                    webSocket.sendJSON(["type": "capture_started", "requestId": json["requestId"] ?? ""])
                
                case "start_window_capture":
                    guard let windowID = json["windowID"] as? Int,
                          let windowTitle = json["windowTitle"] as? String,
                          let ownerPID = json["ownerPID"] as? Int,
                          let ownerAppName = json["ownerAppName"] as? String else {
                        webSocket.sendJSON(invalidCaptureRequest(json))
                        return
                    }
                    print("🎬 Starting window capture for \(ownerAppName) - \(windowTitle) (WindowID: \(windowID))")
                    try await captureManager?.startWindowCapture(
                        windowID: CGWindowID(windowID),
                        windowTitle: windowTitle,
                        ownerPID: pid_t(ownerPID),
                        ownerAppName: ownerAppName
                    )
                    webSocket.sendJSON(["type": "capture_started", "requestId": json["requestId"] ?? ""])
                
                case "stop_capture":
                    if let streamId = json["streamId"] as? String {
                        // Check if it's a window capture (starts with "window_")
                        if streamId.hasPrefix("microphone_") {
                            await microphones.stop(streamId: streamId)
                        } else if streamId.hasPrefix("device_") {
                            captureManager?.stopDeviceCapture(streamId: streamId)
                        } else {
                            print("⏹️ Stopping capture for \(streamId)")
                            await captureManager?.stopCapture(streamId: streamId)
                        }
                    } else {
                        print("⏹️ Stopping all captures")
                        await microphones.stopAll()
                        await captureManager?.stopAllCaptures()
                    }
                
                default:
                    print("⚠️ Unknown message type: \(type)")
                }
            } catch {
                var response = captureFailure(error)
                response["requestId"] = json["requestId"] ?? ""
                webSocket.sendJSON(response)
            }
        }
    }
}

// Entry point
if #available(macOS 13.0, *) {
    print("Audio Capture Helper starting...")
    let app = AudioCaptureApp()
    app.run()
} else {
    print("This app requires macOS 13.0 or later")
    exit(1)
}
