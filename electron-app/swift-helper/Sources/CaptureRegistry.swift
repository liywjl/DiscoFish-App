import Foundation

protocol ManagedCapture: AnyObject {
    var streamId: String { get }
    func open() async throws
    func close() async
    func register()
    func unregister()
}

struct CaptureStoppedError: LocalizedError {
    var errorDescription: String? { "The capture was stopped before it started." }
}

final class CaptureRegistry<Capture: ManagedCapture> {
    private struct PendingStart {
        let capture: Capture
        let task: Task<Void, Error>
    }

    private let lock = NSLock()
    private var starting: [String: PendingStart] = [:]
    private var running: [String: Capture] = [:]

    var activeCount: Int { lock.withLock { running.count } }

    func start(_ capture: Capture) async throws {
        try await sharedStart(of: capture)?.value
    }

    func stop(streamId: String) async {
        let stopped = lock.withLock { () -> Capture? in
            starting.removeValue(forKey: streamId)
            let capture = running.removeValue(forKey: streamId)
            capture?.unregister()
            return capture
        }
        await stopped?.close()
    }

    func stopAll() async {
        let stopped = lock.withLock { () -> [Capture] in
            let captures = Array(running.values)
            starting.removeAll()
            running.removeAll()
            for capture in captures { capture.unregister() }
            return captures
        }
        for capture in stopped { await capture.close() }
    }

    func forget(_ capture: Capture) {
        lock.withLock {
            if starting[capture.streamId]?.capture === capture {
                starting.removeValue(forKey: capture.streamId)
            }
            if running[capture.streamId] === capture {
                running.removeValue(forKey: capture.streamId)
            }
            capture.unregister()
        }
    }

    private func sharedStart(of capture: Capture) -> Task<Void, Error>? {
        lock.withLock {
            if running[capture.streamId] != nil { return nil }
            if let pending = starting[capture.streamId] { return pending.task }

            let task = Task { try await self.open(capture) }
            starting[capture.streamId] = PendingStart(capture: capture, task: task)
            return task
        }
    }

    private func open(_ capture: Capture) async throws {
        do {
            try await capture.open()
        } catch {
            forget(capture)
            throw error
        }

        guard promote(capture) else {
            await capture.close()
            throw CaptureStoppedError()
        }
    }

    private func promote(_ capture: Capture) -> Bool {
        lock.withLock {
            guard starting[capture.streamId]?.capture === capture else { return false }
            starting.removeValue(forKey: capture.streamId)
            running[capture.streamId] = capture
            capture.register()
            return true
        }
    }
}
