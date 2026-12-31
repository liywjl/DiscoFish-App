type QuitTask = { name: string; close: () => void | Promise<void> };

export function createQuitHandler(options: {
	tasks: QuitTask[];
	quit: () => void;
	log: (message: string, error?: unknown) => void;
}) {
	let state: "idle" | "closing" | "ready" = "idle";

	async function close() {
		for (const task of options.tasks) {
			options.log(`closing ${task.name}`);
			try {
				await task.close();
				options.log(`closed ${task.name}`);
			} catch (error) {
				options.log(`failed to close ${task.name}`, error);
			}
		}
		// Let the native quit cancellation unwind before requesting another quit.
		setImmediate(() => {
			state = "ready";
			options.log("resuming quit");
			options.quit();
		});
	}

	return (event: { preventDefault: () => void }) => {
		options.log(`before-quit (${state})`);
		if (state === "ready") return;
		event.preventDefault();
		if (state === "closing") return;
		state = "closing";
		void close();
	};
}

// Quitting or closing the window aborts a page load still in progress, and so does
// a reload replacing it. None is a failure to report: a startup error box would keep
// a quitting app alive, or quit one that's working.
export async function unlessAbandoned(
	load: Promise<void>,
	isAbandoned: () => boolean,
): Promise<void> {
	try {
		await load;
	} catch (error) {
		const wasSuperseded = (error as { code?: string }).code === "ERR_ABORTED";
		if (!wasSuperseded && !isAbandoned()) throw error;
	}
}
