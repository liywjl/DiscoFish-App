import Foundation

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
