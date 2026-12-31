import AppKit
import ScreenCaptureKit

@available(macOS 13.0, *)
class WindowList {
    private let icons = AppIconCache()

    private func regularApplicationsByPID() -> [pid_t: NSRunningApplication] {
        let regular = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }
        return Dictionary(regular.map { ($0.processIdentifier, $0) }, uniquingKeysWith: { first, _ in first })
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

    func listApps() async throws -> [[String: Any]] {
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
                "id": window.windowID,
                "title": windowTitle,
                "appPid": app.processID,
                "appName": app.applicationName,
                "bundleId": app.bundleIdentifier
            ]
            windowInfo["icon"] = icons.base64PNG(for: runningApp)
            return windowInfo
        }
    }
}
