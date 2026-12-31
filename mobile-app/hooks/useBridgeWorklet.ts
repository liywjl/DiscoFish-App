import { type DiagnosticName, extractPairingCode } from "@discofish/protocol";
import b4a from "b4a";
import RPC from "bare-rpc";
import { useCallback, useEffect, useRef, useState } from "react";
import { Worklet } from "react-native-bare-kit";
import { mobileDiagnostics } from "../lib/diagnostics";
import {
	parseDiagnostic,
	parseReady,
	RPC_DIAGNOSTIC,
	RPC_ERROR,
	RPC_READY,
} from "../worklet/messages.mjs";
import bundle from "../worklet/worklet.bundle.mjs";

type Connection =
	| { name: "idle" }
	| { name: "connecting" }
	| { name: "listening"; port: number; pairingCode: string };

type RpcStream = ConstructorParameters<typeof RPC>[0];

const START_FAILED_MESSAGE =
	"Could not start the connection. Please try again.";

function readText(request: RPC.IncomingRequest): string {
	return request.data ? b4a.toString(request.data) : "";
}

function recordWorkletDiagnostic(text: string) {
	const diagnostic = parseDiagnostic(text);
	if (!diagnostic) {
		mobileDiagnostics.record("mobile.error");
		return;
	}
	mobileDiagnostics.record(
		diagnostic.name as DiagnosticName,
		diagnostic.values,
	);
}

export function useBridgeWorklet(showError: (message: string | null) => void) {
	const [connection, setConnection] = useState<Connection>({ name: "idle" });
	const workletRef = useRef<Worklet | null>(null);

	const isWorkletRunning = useCallback(() => workletRef.current !== null, []);

	const terminateWorklet = useCallback(() => {
		try {
			workletRef.current?.terminate();
		} catch {
			// The worklet may already have stopped.
		}
		workletRef.current = null;
	}, []);

	// A pairing link routes through /pair, which remounts the index screen. An
	// untracked bridge would keep its DHT node and tunnels running in the background.
	useEffect(() => terminateWorklet, [terminateWorklet]);

	const disconnect = useCallback(() => {
		mobileDiagnostics.record("mobile.disconnected");
		terminateWorklet();
		setConnection({ name: "idle" });
	}, [terminateWorklet]);

	const failConnection = useCallback(
		(message: string) => {
			mobileDiagnostics.record("mobile.error");
			showError(message);
			disconnect();
		},
		[disconnect, showError],
	);

	const startListening = useCallback(
		(text: string, pairingCode: string) => {
			const ready = parseReady(text);
			if (!ready) {
				failConnection(START_FAILED_MESSAGE);
				return;
			}
			setConnection({ name: "listening", port: ready.port, pairingCode });
		},
		[failConnection],
	);

	const subscribeToWorklet = useCallback(
		(worklet: Worklet, pairingCode: string) => {
			// bare-rpc's stream typings don't cover the compatible worklet IPC duplex.
			new RPC(worklet.IPC as unknown as RpcStream, (request) => {
				if (workletRef.current !== worklet) return;
				const text = readText(request);
				switch (request.command) {
					case RPC_DIAGNOSTIC:
						recordWorkletDiagnostic(text);
						break;
					case RPC_READY:
						startListening(text, pairingCode);
						break;
					case RPC_ERROR:
						failConnection(text);
						break;
				}
			});
		},
		[failConnection, startListening],
	);

	const connectWith = useCallback(
		(input: string) => {
			const pairingCode = extractPairingCode(input);
			if (!pairingCode) {
				showError("Invalid pairing code");
				return;
			}
			showError(null);
			setConnection({ name: "connecting" });
			mobileDiagnostics.record("mobile.connecting");

			const worklet = new Worklet();
			workletRef.current = worklet;
			try {
				worklet.start("/app.bundle", bundle, [pairingCode]);
			} catch {
				failConnection(START_FAILED_MESSAGE);
				return;
			}
			subscribeToWorklet(worklet, pairingCode);
		},
		[failConnection, subscribeToWorklet, showError],
	);

	return {
		connection,
		connectWith,
		disconnect,
		failConnection,
		isWorkletRunning,
	};
}
