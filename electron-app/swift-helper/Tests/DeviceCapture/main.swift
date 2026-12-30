import AVFoundation
import CoreAudio

// Compile with DeviceCapture.swift to exercise the production capture path without a server.
final class WebSocketClient {
    private let lock = NSLock()
    private var matchingFrames: [Int: Int] = [:]
    private var invalidPacket = false
    private var referenceLevels: [Float] = []
    let deviceID: AudioDeviceID

    init(deviceID: AudioDeviceID) { self.deviceID = deviceID }
    func send(_ message: String) {}

    func recordInput(_ input: UnsafePointer<AudioBufferList>) {
        lock.withLock {
            guard referenceLevels.isEmpty else { return }
            var levels: [Float] = []
            for buffer in UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input)) {
                guard let data = buffer.mData, buffer.mDataByteSize >= buffer.mNumberChannels * 4 else {
                    return
                }
                let samples = data.assumingMemoryBound(to: Float.self)
                for channel in 0..<Int(buffer.mNumberChannels) { levels.append(samples[channel]) }
            }
            // Account for the loopback driver's volume without changing the user's device settings.
            guard let first = levels.first, first > 0.0001 else { return }
            for (index, value) in levels.enumerated() {
                let sign: Float = index % 2 == 0 ? 1 : -1
                guard abs(value - sign * first * Float(index + 1)) < 0.00001 else { return }
            }
            referenceLevels = levels
        }
    }

    func sendBinary(_ data: Data) {
        lock.withLock {
            guard data.count >= 12, (data.count - 12) % 8 == 0 else {
                invalidPacket = true
                return
            }
            data.withUnsafeBytes { bytes in
                let kind = UInt32(littleEndian: bytes.loadUnaligned(as: UInt32.self))
                let id = UInt32(littleEndian: bytes.loadUnaligned(fromByteOffset: 4, as: UInt32.self))
                let first = Int(UInt32(littleEndian: bytes.loadUnaligned(fromByteOffset: 8, as: UInt32.self)))
                guard kind == 2, id == deviceID else {
                    invalidPacket = true
                    return
                }
                guard first >= 1, first < referenceLevels.count else { return }
                let expectedLeft = referenceLevels[first - 1]
                let expectedRight = referenceLevels[first]
                for offset in stride(from: 12, to: data.count, by: 8) {
                    let left = bytes.loadUnaligned(fromByteOffset: offset, as: Float.self)
                    let right = bytes.loadUnaligned(fromByteOffset: offset + 4, as: Float.self)
                    if abs(left - expectedLeft) < 0.0001 && abs(right - expectedRight) < 0.0001 {
                        matchingFrames[first, default: 0] += 1
                    }
                }
            }
        }
    }

    func verify(first: Int) throws {
        try lock.withLock {
            let frames = matchingFrames[first, default: 0]
            guard !invalidPacket, frames >= 24000 else {
                throw testFailure("Pair \(first)–\(first + 1): only \(frames) matching stereo frames")
            }
            print("PASS pair \(first)–\(first + 1): \(frames) matching frames")
        }
    }
}

func testFailure(_ message: String) -> Error {
    NSError(domain: "DeviceCaptureTest", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
}

func check(_ status: OSStatus) throws {
    guard status == noErr else { throw testFailure("Core Audio failed: \(status)") }
}

func test(_ device: CaptureDevice) throws {
    print("Testing \(device.name) (\(device.channelCount) channels)")
    let socket = WebSocketClient(deviceID: device.id)
    var writer: AudioDeviceIOProcID?
    let queue = DispatchQueue(label: "discofish.test-signal")
    // Different constant levels and opposite polarities detect wrong pairs, swaps, and downmixing.
    try check(AudioDeviceCreateIOProcIDWithBlock(&writer, device.id, queue) { _, input, _, output, _ in
        socket.recordInput(input)
        var channelOffset = 0
        for buffer in UnsafeMutableAudioBufferListPointer(output) {
            let channels = Int(buffer.mNumberChannels)
            guard channels > 0, let data = buffer.mData else { continue }
            let samples = data.assumingMemoryBound(to: Float.self)
            let sampleCount = Int(buffer.mDataByteSize) / MemoryLayout<Float>.size
            for index in 0..<sampleCount {
                let channel = channelOffset + index % channels + 1
                let sign: Float = channel % 2 == 1 ? 1 : -1
                samples[index] = sign * Float(channel) / 32
            }
            channelOffset += channels
        }
    })
    defer {
        if let writer {
            AudioDeviceStop(device.id, writer)
            AudioDeviceDestroyIOProcID(device.id, writer)
        }
    }
    try check(AudioDeviceStart(device.id, writer))
    var captures: [DeviceCapture] = []
    defer { captures.forEach { $0.stop() } }
    for first in stride(from: 1, to: device.channelCount, by: 2) {
        let capture = DeviceCapture(device: device, firstChannel: first, socket: socket)
        try capture.start()
        captures.append(capture)
    }
    Thread.sleep(forTimeInterval: 1.5)
    for capture in captures {
        guard capture.isRunning else { throw testFailure("Capture stopped unexpectedly") }
        capture.stop()
        capture.stop()
        guard !capture.isRunning else { throw testFailure("Capture did not stop") }
    }
    for first in stride(from: 1, to: device.channelCount, by: 2) {
        try socket.verify(first: first)
    }
    let invalid = DeviceCapture(device: device, firstChannel: device.channelCount + 1, socket: socket)
    do {
        try invalid.start()
    } catch {
        print("PASS unavailable pair rejected")
        return
    }
    invalid.stop()
    throw testFailure("Unavailable pair was accepted")
}

do {
    let names = Array(CommandLine.arguments.dropFirst())
    guard !names.isEmpty else { throw testFailure("Pass the names of idle virtual loopback devices to test") }
    let devices = CaptureDevice.list()
    for name in names {
        guard let device = devices.first(where: { $0.name == name && $0.isVirtual }) else {
            throw testFailure("Virtual device not found: \(name)")
        }
        try test(device)
    }
} catch {
    fputs("FAIL: \(error.localizedDescription)\n", stderr)
    exit(1)
}
