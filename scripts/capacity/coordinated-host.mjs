import { EventEmitter } from "node:events";

export const isCoordinatedShard = () =>
	process.env.DISCOFISH_LOAD_COORDINATOR === "1";

// A shard shares the coordinator's host rather than creating another audio engine.
export function coordinatedHost() {
	const host = new EventEmitter();
	host.connected = true;
	host.exitCode = null;
	host.signalCode = null;
	const forward = (message) => {
		if (message.type === "host-message") host.emit("message", message.value);
		if (message.type === "measurement-start") host.emit("measurement-start");
	};
	process.on("message", forward);
	host.send = (message) => {
		if (message.type === "shutdown") {
			host.exitCode = 0;
			host.connected = false;
			process.off("message", forward);
			host.emit("exit", 0);
			process.disconnect();
			return;
		}
		process.send({ type: "host-request", value: message });
	};
	host.kill = () => {
		process.send({ type: "abort-host" });
	};
	setImmediate(() => process.send({ type: "generator-ready" }));
	return host;
}
