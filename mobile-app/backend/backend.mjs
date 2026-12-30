/* global Bare, BareKit */
// Pear-end entry point, run inside the Bare worklet on the phone.
// Bare.argv[0] is the pairing code typed into the UI.
import RPC from "bare-rpc";
import {
	encodeDiagnostic,
	encodeError,
	encodeReady,
	RPC_DIAGNOSTIC,
	RPC_ERROR,
	RPC_READY,
} from "../lib/worklet-messages.mjs";

const rpc = new RPC(BareKit.IPC, () => {
	// No UI → worklet commands yet; teardown happens via worklet termination.
});

try {
	// Native addon loading can fail before the bridge starts.
	const { default: net } = await import("bare-tcp");
	const { startBridge } = await import("./bridge.mjs");
	const { port } = await startBridge(Bare.argv[0], {
		net,
		onDiagnostic: (name, values) =>
			rpc.event(RPC_DIAGNOSTIC).send(encodeDiagnostic(name, values)),
	});
	rpc.event(RPC_READY).send(encodeReady(port));
} catch (err) {
	rpc.event(RPC_ERROR).send(encodeError(err));
}
