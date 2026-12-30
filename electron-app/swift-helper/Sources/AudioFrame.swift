import CoreMedia

private let frameHeaderBytes = 8

// Binary frame format: [u32 kind LE][u32 id LE][Float32 interleaved samples...]
// kind=0 means app capture, id=pid. kind=1 means window capture, id=windowID.
// The two-field header is required so two captures that share a pid
// (e.g. two Chrome windows owned by the same browser process) can be
// routed to distinct streams on the server.
func stereoFrame(kind: UInt32, id: UInt32, from sampleBuffer: CMSampleBuffer) -> Data? {
    guard let formatDescription = CMSampleBufferGetFormatDescription(sampleBuffer),
          let format = CMAudioFormatDescriptionGetStreamBasicDescription(formatDescription)?.pointee,
          let blockBuffer = CMSampleBufferGetDataBuffer(sampleBuffer) else {
        return nil
    }
    let frameCount = CMSampleBufferGetNumSamples(sampleBuffer)
    let isPlanarStereo = (format.mFormatFlags & kAudioFormatFlagIsNonInterleaved) != 0 && format.mChannelsPerFrame == 2

    var frame = Data(count: frameHeaderBytes + frameCount * 2 * MemoryLayout<Float>.size)
    let copied = frame.withUnsafeMutableBytes { bytes -> Bool in
        bytes.storeBytes(of: kind.littleEndian, toByteOffset: 0, as: UInt32.self)
        bytes.storeBytes(of: id.littleEndian, toByteOffset: 4, as: UInt32.self)
        let output = UnsafeMutableRawBufferPointer(rebasing: bytes[frameHeaderBytes...]).bindMemory(to: Float.self)
        return withContiguousSamples(of: blockBuffer) { input in
            writeInterleavedStereo(input, into: output, isPlanar: isPlanarStereo)
        }
    }
    return copied ? frame : nil
}

private func withContiguousSamples(of blockBuffer: CMBlockBuffer, _ body: (UnsafeBufferPointer<Float>) -> Void) -> Bool {
    let byteCount = CMBlockBufferGetDataLength(blockBuffer)
    let sampleCount = byteCount / MemoryLayout<Float>.size
    guard sampleCount > 0 else { return false }

    var lengthAtOffset = 0
    var dataPointer: UnsafeMutablePointer<Int8>?
    let status = CMBlockBufferGetDataPointer(blockBuffer, atOffset: 0, lengthAtOffsetOut: &lengthAtOffset, totalLengthOut: nil, dataPointerOut: &dataPointer)
    if status == kCMBlockBufferNoErr, lengthAtOffset >= byteCount, let dataPointer {
        let samples = UnsafeRawPointer(dataPointer).assumingMemoryBound(to: Float.self)
        body(UnsafeBufferPointer(start: samples, count: sampleCount))
        return true
    }

    var gathered = [Float](repeating: 0, count: sampleCount)
    let copyStatus = gathered.withUnsafeMutableBytes { destination in
        CMBlockBufferCopyDataBytes(blockBuffer, atOffset: 0, dataLength: destination.count, destination: destination.baseAddress!)
    }
    guard copyStatus == kCMBlockBufferNoErr else { return false }
    gathered.withUnsafeBufferPointer(body)
    return true
}

private func writeInterleavedStereo(_ input: UnsafeBufferPointer<Float>, into output: UnsafeMutableBufferPointer<Float>, isPlanar: Bool) {
    guard isPlanar else {
        for index in 0..<min(input.count, output.count) {
            output[index] = input[index]
        }
        return
    }
    let samplesPerChannel = input.count / 2
    for frame in 0..<min(samplesPerChannel, output.count / 2) {
        output[frame * 2] = input[frame]
        output[frame * 2 + 1] = input[samplesPerChannel + frame]
    }
}
