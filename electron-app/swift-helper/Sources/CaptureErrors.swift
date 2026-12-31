import Foundation
import ScreenCaptureKit

func requireRecordingAccess() throws {
    guard CGPreflightScreenCaptureAccess() else {
        throw NSError(domain: "DiscoFishPermission", code: 1, userInfo: [NSLocalizedDescriptionKey: "Enable DiscoFish in System Settings → Privacy & Security → Screen & System Audio Recording."])
    }
}

func invalidCaptureRequest() -> NSError {
    NSError(domain: "DiscoFishRequest", code: 1, userInfo: [NSLocalizedDescriptionKey: "The capture request is missing required fields."])
}

func captureFailure(_ error: Error) -> [String: Any] {
    let native = error as NSError
    if native.domain == "MicrophoneCapture" || native.domain == "DeviceCapture" {
        return inputDeviceFailure(native)
    }
    let denied = native.domain == "DiscoFishPermission" ||
        (native.domain == SCStreamErrorDomain && native.code == SCStreamError.Code.userDeclined.rawValue)
    return [
        "type": "capture_error",
        "code": denied ? "recording_permission_missing" : "capture_failed",
        "error": denied
            ? "Enable DiscoFish in System Settings. Access is checked automatically."
            : "Audio capture failed. Retry audio setup or restart DiscoFish."
    ]
}

private func inputDeviceFailure(_ error: NSError) -> [String: Any] {
    let access = microphoneAccessStatus()
    let denied = access == "denied" || access == "restricted"
    return [
        "type": "capture_error",
        "code": denied ? "microphone_permission_missing" : "capture_failed",
        "error": error.localizedDescription
    ]
}
