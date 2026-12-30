import AVFoundation
import CoreAudio

func microphoneAccessStatus() -> String {
    switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .authorized: return "granted"
    case .notDetermined: return "not-determined"
    case .denied: return "denied"
    case .restricted: return "restricted"
    @unknown default: return "restricted"
    }
}

struct CaptureDevice {
    let id: AudioDeviceID
    let uid: String
    let name: String
    let channelCount: Int
    let isVirtual: Bool

    var json: [String: Any] { ["id": id, "uid": uid, "name": name, "channelCount": channelCount] }

    static func list() -> [CaptureDevice] {
        var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDevices, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var size: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size) == noErr else { return [] }
        var ids = [AudioDeviceID](repeating: 0, count: Int(size) / MemoryLayout<AudioDeviceID>.size)
        guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &ids) == noErr else { return [] }
        return ids.compactMap { id in
            var channelsAddress = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyStreamConfiguration, mScope: kAudioDevicePropertyScopeInput, mElement: kAudioObjectPropertyElementMain)
            var bufferSize: UInt32 = 0
            guard AudioObjectGetPropertyDataSize(id, &channelsAddress, 0, nil, &bufferSize) == noErr, bufferSize > 0 else { return nil }
            let memory = UnsafeMutableRawPointer.allocate(byteCount: Int(bufferSize), alignment: MemoryLayout<AudioBufferList>.alignment)
            defer { memory.deallocate() }
            guard AudioObjectGetPropertyData(id, &channelsAddress, 0, nil, &bufferSize, memory) == noErr else { return nil }
            let count = UnsafeMutableAudioBufferListPointer(memory.assumingMemoryBound(to: AudioBufferList.self)).reduce(0) { $0 + Int($1.mNumberChannels) }
            guard count >= 1 else { return nil }
            func string(_ selector: AudioObjectPropertySelector) -> String? {
                var property = AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
                let value = UnsafeMutablePointer<CFString?>.allocate(capacity: 1)
                value.initialize(to: nil)
                defer { value.deinitialize(count: 1); value.deallocate() }
                var length = UInt32(MemoryLayout<CFString>.size)
                guard AudioObjectGetPropertyData(id, &property, 0, nil, &length, value) == noErr else { return nil }
                return value.pointee as String?
            }
            guard let uid = string(kAudioDevicePropertyDeviceUID) else { return nil }
            var transportAddress = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyTransportType, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
            var transport: UInt32 = 0
            var transportSize = UInt32(MemoryLayout<UInt32>.size)
            _ = AudioObjectGetPropertyData(id, &transportAddress, 0, nil, &transportSize, &transport)
            return CaptureDevice(id: id, uid: uid, name: string(kAudioObjectPropertyName) ?? "Audio device", channelCount: count, isVirtual: transport == kAudioDeviceTransportTypeVirtual)
        }.sorted { $0.name < $1.name }
    }
}

final class DeviceCapture {
    private let socket: WebSocketClient
    private let device: CaptureDevice
    private let firstChannel: Int
    private let audioQueue = DispatchQueue(label: "discofish.device-audio", qos: .userInteractive)
    private let listenerQueue = DispatchQueue(label: "discofish.device-changes")
    private let stateLock = NSRecursiveLock()
    private var ioProc: AudioDeviceIOProcID?
    private var listeners: [(AudioObjectPropertyAddress, AudioObjectPropertyListenerBlock)] = []
    private var running = false
    let streamId: String

    init(device: CaptureDevice, firstChannel: Int, socket: WebSocketClient) {
        self.device = device
        self.firstChannel = firstChannel
        self.socket = socket
        self.streamId = "device_\(device.id)_\(firstChannel)"
    }

    var isRunning: Bool { stateLock.withLock { running } }

    func start() throws {
        stateLock.lock()
        defer { stateLock.unlock() }
        guard !running else { return }

        var address = AudioObjectPropertyAddress(
            mSelector: kAudioDevicePropertyStreamFormat, mScope: kAudioObjectPropertyScopeInput,
            mElement: kAudioObjectPropertyElementMain)
        var description = AudioStreamBasicDescription()
        var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
        try check(
            AudioObjectGetPropertyData(device.id, &address, 0, nil, &size, &description),
            "read the input format")
        // Routed channels are numbered independently, rather than arranged as surround speakers.
        let layout = AVAudioChannelLayout(
            layoutTag: kAudioChannelLayoutTag_DiscreteInOrder | description.mChannelsPerFrame)
        guard description.mSampleRate > 0, let layout,
            let format = AVAudioFormat(streamDescription: &description, channelLayout: layout),
            firstChannel >= 1, firstChannel + 1 <= format.channelCount,
            let output = AVAudioFormat(
                commonFormat: .pcmFormatFloat32, sampleRate: 48000, channels: 2, interleaved: true),
            let converter = AVAudioConverter(from: format, to: output)
        else { throw failure("This device cannot capture the selected stereo pair") }
        converter.channelMap = [NSNumber(value: firstChannel - 1), NSNumber(value: firstChannel)]

        do {
            // An AVAudioEngine can retain the default input's channel format after switching devices.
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
                    var packet = Data()
                    for value in [UInt32(2), self.device.id, UInt32(self.firstChannel)] {
                        var little = value.littleEndian
                        withUnsafeBytes(of: &little) { packet.append(contentsOf: $0) }
                    }
                    packet.append(
                        data.assumingMemoryBound(to: UInt8.self), count: Int(converted.frameLength) * 8)
                    self.socket.sendBinary(packet)
                }, "open the input device")
            try check(AudioDeviceStart(device.id, ioProc), "start the input device")
            running = true
            send([
                "type": "register_stream", "streamId": streamId,
                "appName": "\(device.name) · \(firstChannel)–\(firstChannel + 1)", "appPid": 0,
            ])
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
                if AudioObjectAddPropertyListenerBlock(device.id, &property, listenerQueue, listener) == noErr {
                    listeners.append((property, listener))
                }
            }
        } catch {
            stop()
            throw error
        }
    }

    func stop() {
        stateLock.lock()
        defer { stateLock.unlock() }
        for (var address, listener) in listeners {
            AudioObjectRemovePropertyListenerBlock(device.id, &address, listenerQueue, listener)
        }
        listeners.removeAll()
        if let ioProc {
            AudioDeviceStop(device.id, ioProc)
            AudioDeviceDestroyIOProcID(device.id, ioProc)
            self.ioProc = nil
        }
        if running { send(["type": "stop_stream", "streamId": streamId]) }
        running = false
    }

    private func send(_ message: [String: Any]) {
        if let data = try? JSONSerialization.data(withJSONObject: message),
            let text = String(data: data, encoding: .utf8)
        {
            socket.send(text)
        }
    }

    private func check(_ status: OSStatus, _ action: String) throws {
        guard status == noErr else { throw failure("Cannot \(action) for \(device.name) (\(status))") }
    }

    private func failure(_ message: String) -> Error {
        NSError(domain: "DeviceCapture", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
    }
}
