const guarded = new WeakSet<NodeJS.EventEmitter>();

// `discofish --list-inputs | head -1` closes the pipe while output is still being
// written, and closing the terminal a host started from fails with EIO. Neither is a
// failure of the host, and they must not stop one that's running.
export function ignoreClosedOutput(stream: NodeJS.EventEmitter) {
	if (guarded.has(stream)) return;
	guarded.add(stream);
	stream.on("error", (error: NodeJS.ErrnoException) => {
		if (error.code !== "EPIPE" && error.code !== "EIO") throw error;
	});
}
