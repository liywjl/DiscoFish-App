import Foundation

struct StartFailure: Error {}

final class FakeCapture: ManagedCapture {
    let streamId = "window_1"
    let name: String
    let log: EventLog
    let openFor: UInt64
    let closeFor: UInt64
    let fails: Bool

    init(_ name: String, log: EventLog, openFor: UInt64 = 40, closeFor: UInt64 = 0, fails: Bool = false) {
        self.name = name
        self.log = log
        self.openFor = openFor
        self.closeFor = closeFor
        self.fails = fails
    }

    func open() async throws {
        await pause(openFor)
        if fails { throw StartFailure() }
    }

    func close() async { await pause(closeFor) }
    func register() { log.add("register \(name)") }
    func unregister() { log.add("unregister \(name)") }
}

final class EventLog {
    private let lock = NSLock()
    private var entries: [String] = []
    var events: [String] { lock.withLock { entries } }
    func add(_ event: String) { lock.withLock { entries.append(event) } }
}

func pause(_ milliseconds: UInt64) async {
    try? await Task.sleep(nanoseconds: milliseconds * 1_000_000)
}

func isStarted(_ task: Task<Void, Error>) async -> Bool {
    do {
        try await task.value
        return true
    } catch {
        return false
    }
}

func expect(_ condition: Bool, _ behaviour: String) {
    guard condition else {
        print("FAIL: \(behaviour)")
        exit(1)
    }
    print("PASS: \(behaviour)")
}

func sharedStartFails() async {
    let registry = CaptureRegistry<FakeCapture>()
    let log = EventLog()
    let first = Task { try await registry.start(FakeCapture("first", log: log, fails: true)) }
    await pause(10)
    let second = Task { try await registry.start(FakeCapture("second", log: log)) }
    let firstStarted = await isStarted(first)
    let secondStarted = await isStarted(second)
    expect(!firstStarted && !secondStarted, "a failed start fails for everyone waiting on it")
}

func sharedStartSucceeds() async {
    let registry = CaptureRegistry<FakeCapture>()
    let log = EventLog()
    let first = Task { try await registry.start(FakeCapture("first", log: log)) }
    await pause(10)
    let second = Task { try await registry.start(FakeCapture("second", log: log)) }
    let firstStarted = await isStarted(first)
    let secondStarted = await isStarted(second)
    expect(firstStarted && secondStarted, "a shared start succeeds for everyone waiting on it")
    expect(log.events == ["register first"], "a shared start opens one capture")
}

func stoppedStartFails() async {
    let registry = CaptureRegistry<FakeCapture>()
    let log = EventLog()
    let start = Task { try await registry.start(FakeCapture("first", log: log)) }
    await pause(10)
    await registry.stop(streamId: "window_1")
    let started = await isStarted(start)
    expect(!started && registry.activeCount == 0, "a start stopped halfway is reported as failed")
    expect(!log.events.contains("register first"), "a start stopped halfway is never registered")
}

func restartDuringTeardown() async {
    let registry = CaptureRegistry<FakeCapture>()
    let log = EventLog()
    try? await registry.start(FakeCapture("first", log: log, closeFor: 120))
    let stop = Task { await registry.stop(streamId: "window_1") }
    await pause(10)
    try? await registry.start(FakeCapture("second", log: log))
    await stop.value
    expect(
        log.events == ["register first", "unregister first", "register second"],
        "a capture added again while stopping is registered last")
    expect(registry.activeCount == 1, "a capture added again while stopping keeps running")
}

func lateErrorFromOldCapture() async {
    let registry = CaptureRegistry<FakeCapture>()
    let log = EventLog()
    let old = FakeCapture("old", log: log)
    try? await registry.start(old)
    await registry.stop(streamId: "window_1")
    try? await registry.start(FakeCapture("new", log: log))
    registry.forget(old)
    expect(registry.activeCount == 1, "an error from a stopped capture leaves its replacement alone")
}

await sharedStartFails()
await sharedStartSucceeds()
await stoppedStartFails()
await restartDuringTeardown()
await lateErrorFromOldCapture()
