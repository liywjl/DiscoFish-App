import AVFoundation
import CoreAudio

// Mutable capture state is confined to queue; hardware work never holds the application capture lock.
final class MicrophoneCaptureManager: @unchecked Sendable {
    private let queue = DispatchQueue(label: "discofish.microphones")
    private let socket: WebSocketClient
    private var captures: [String: MicrophoneCapture] = [:]
    private var pending: [String: [CheckedContinuation<String, Error>]] = [:]

    init(socket: WebSocketClient) { self.socket = socket }

    func start(uid: String, channel: Int) async throws -> String {
        guard channel >= 1, channel <= 256,
            let device = CaptureDevice.list().first(where: { $0.uid == uid && !$0.isVirtual }),
            channel <= device.channelCount
        else {
            throw microphoneFailure("The microphone or input is no longer available.")
        }
        guard await AVCaptureDevice.requestAccess(for: .audio) else {
            throw microphoneFailure(
                "Allow microphone access in System Settings → Privacy & Security → Microphone.")
        }
        return try await withCheckedThrowingContinuation { continuation in
            queue.async {
                let streamId = "microphone_\(device.id)_\(channel)"
                if self.captures[streamId]?.isRunning == true {
                    continuation.resume(returning: streamId)
                    return
                }
                if self.pending[streamId] != nil {
                    self.pending[streamId]?.append(continuation)
                    return
                }
                self.captures.removeValue(forKey: streamId)?.stop()
                let capture = MicrophoneCapture(
                    device: device, channel: channel, queue: self.queue, socket: self.socket)
                self.captures[streamId] = capture
                self.pending[streamId] = [continuation]
                capture.start { result in
                    let waiting = self.pending.removeValue(forKey: streamId) ?? []
                    if case .failure = result { self.captures.removeValue(forKey: streamId) }
                    for waiter in waiting { waiter.resume(with: result.map { streamId }) }
                }
            }
        }
    }

    func activeStreamIds() async -> [String] {
        await withCheckedContinuation { continuation in
            queue.async {
                continuation.resume(
                    returning: self.captures.values.filter { $0.isRunning }.map { $0.streamId })
            }
        }
    }

    func stop(streamId: String) async {
        await withCheckedContinuation { continuation in
            queue.async {
                self.captures.removeValue(forKey: streamId)?.stop()
                continuation.resume()
            }
        }
    }

    func stopAll() async {
        await withCheckedContinuation { continuation in
            queue.async {
                let captures = Array(self.captures.values)
                self.captures.removeAll()
                for capture in captures { capture.stop() }
                continuation.resume()
            }
        }
    }
}

private func microphoneFailure(_ message: String) -> Error {
    NSError(domain: "MicrophoneCapture", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
}

private final class MicrophoneCapture {
    let streamId: String
    private(set) var isRunning = false
    private let device: CaptureDevice
    private let channel: Int
    private let queue: DispatchQueue
    private let audioQueue = DispatchQueue(label: "discofish.microphone-audio", qos: .userInteractive)
    private let socket: WebSocketClient
    private var ioProc: AudioDeviceIOProcID?
    private var listeners: [(AudioObjectPropertyAddress, AudioObjectPropertyListenerBlock)] = []
    private var onStarted: ((Result<Void, Error>) -> Void)?

    init(device: CaptureDevice, channel: Int, queue: DispatchQueue, socket: WebSocketClient) {
        self.device = device
        self.channel = channel
        self.queue = queue
        self.socket = socket
        streamId = "microphone_\(device.id)_\(channel)"
    }

    func start(completion: @escaping (Result<Void, Error>) -> Void) {
        onStarted = completion
        do {
            var address = AudioObjectPropertyAddress(
                mSelector: kAudioDevicePropertyStreamFormat, mScope: kAudioObjectPropertyScopeInput,
                mElement: kAudioObjectPropertyElementMain)
            var description = AudioStreamBasicDescription()
            var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
            try check(
                AudioObjectGetPropertyData(device.id, &address, 0, nil, &size, &description),
                "read the microphone format")
            guard description.mSampleRate > 0,
                let format = AVAudioFormat(streamDescription: &description), channel <= format.channelCount,
                let output = AVAudioFormat(
                    commonFormat: .pcmFormatFloat32, sampleRate: 48000, channels: 2, interleaved: true),
                let converter = AVAudioConverter(from: format, to: output)
            else {
                throw microphoneFailure("The microphone format is unavailable. Reconnect it and try again.")
            }
            converter.channelMap = [NSNumber(value: channel - 1), NSNumber(value: channel - 1)]
            var receivedBuffer = false
            // Open this device directly: creating an AVAudioEngine input can activate the default Bluetooth mic first.
            try check(
                AudioDeviceCreateIOProcIDWithBlock(&ioProc, device.id, audioQueue) {
                    [weak self] _, input, _, _, _ in
                    guard let self,
                        let buffer = AVAudioPCMBuffer(
                            pcmFormat: format, bufferListNoCopy: input, deallocator: nil)
                    else { return }
                    let capacity =
                        AVAudioFrameCount(ceil(Double(buffer.frameLength) * 48000 / format.sampleRate)) + 64
                    guard let converted = AVAudioPCMBuffer(pcmFormat: output, frameCapacity: capacity) else {
                        return
                    }
                    var supplied = false
                    var error: NSError?
                    let result = converter.convert(to: converted, error: &error) { _, status in
                        if supplied {
                            status.pointee = .noDataNow
                            return nil
                        }
                        supplied = true
                        status.pointee = .haveData
                        return buffer
                    }
                    guard result != .error, converted.frameLength > 0,
                        let data = converted.audioBufferList.pointee.mBuffers.mData
                    else { return }
                    if !receivedBuffer {
                        receivedBuffer = true
                        self.queue.async { [weak self] in self?.didReceiveAudio() }
                    }
                    var packet = Data()
                    for value in [UInt32(3), self.device.id, UInt32(self.channel)] {
                        var little = value.littleEndian
                        withUnsafeBytes(of: &little) { packet.append(contentsOf: $0) }
                    }
                    packet.append(
                        data.assumingMemoryBound(to: UInt8.self), count: Int(converted.frameLength) * 8)
                    self.socket.sendBinary(packet)
                }, "open the microphone")
            try check(AudioDeviceStart(device.id, ioProc), "start the microphone")
            for selector in [
                kAudioDevicePropertyDeviceIsAlive, kAudioDevicePropertyNominalSampleRate,
                kAudioDevicePropertyStreamConfiguration,
            ] {
                var property = AudioObjectPropertyAddress(
                    mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal,
                    mElement: kAudioObjectPropertyElementMain)
                if selector == kAudioDevicePropertyStreamConfiguration {
                    property.mScope = kAudioObjectPropertyScopeInput
                }
                let listener: AudioObjectPropertyListenerBlock = { [weak self] _, _ in self?.stop() }
                if AudioObjectAddPropertyListenerBlock(device.id, &property, queue, listener) == noErr {
                    listeners.append((property, listener))
                }
            }
            queue.asyncAfter(deadline: .now() + 5) { [weak self] in
                guard let self, self.onStarted != nil else { return }
                self.finishStart(
                    .failure(
                        microphoneFailure(
                            "No audio arrived from this microphone. Reconnect it and try again.")))
                self.stop()
            }
        } catch {
            finishStart(.failure(error))
            stop()
        }
    }

    private func didReceiveAudio() {
        guard ioProc != nil, onStarted != nil else { return }
        isRunning = true
        socket.sendJSON([
            "type": "register_stream", "streamId": streamId, "appName": device.name, "appPid": 0,
        ])
        finishStart(.success(()))
    }

    private func finishStart(_ result: Result<Void, Error>) {
        let completion = onStarted
        onStarted = nil
        completion?(result)
    }

    func stop() {
        for (var address, listener) in listeners {
            AudioObjectRemovePropertyListenerBlock(device.id, &address, queue, listener)
        }
        listeners.removeAll()
        if let ioProc {
            AudioDeviceStop(device.id, ioProc)
            AudioDeviceDestroyIOProcID(device.id, ioProc)
            self.ioProc = nil
        }
        if isRunning { socket.sendJSON(["type": "stop_stream", "streamId": streamId]) }
        isRunning = false
        finishStart(.failure(microphoneFailure("Microphone capture stopped. Select it again to retry.")))
    }

    private func check(_ status: OSStatus, _ action: String) throws {
        if status != noErr {
            throw microphoneFailure("Could not \(action) (\(status)). Reconnect it and try again.")
        }
    }
}
