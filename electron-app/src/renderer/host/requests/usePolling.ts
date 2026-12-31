import { useCallback, useEffect, useRef } from "react";

export type PollingTask = (signal: AbortSignal) => Promise<void> | void;

type PollingSchedule =
	| { intervalMs: number; nextDelayMs?: never }
	| { nextDelayMs: () => number; intervalMs?: never };

export type PollingOptions = PollingSchedule & {
	enabled?: boolean;
	runImmediately?: boolean;
	pauseWhenHidden?: boolean;
	refreshOnFocus?: boolean;
};

function settle(task: PollingTask, signal: AbortSignal) {
	return Promise.resolve()
		.then(() => task(signal))
		.catch(() => undefined);
}

export function usePolling(task: PollingTask, options: PollingOptions) {
	const {
		enabled = true,
		runImmediately = true,
		pauseWhenHidden = false,
		refreshOnFocus = false,
	} = options;
	const latest = useRef({ task, options });
	const runNow = useRef<() => void>(() => {});

	useEffect(() => {
		latest.current = { task, options };
	});

	useEffect(() => {
		if (!enabled) return;
		const controller = new AbortController();
		let timer: ReturnType<typeof setTimeout> | undefined;
		let running = false;
		let rerunRequested = false;
		const isPaused = () => pauseWhenHidden && document.hidden;

		function nextDelay() {
			const schedule = latest.current.options;
			return schedule.nextDelayMs?.() ?? schedule.intervalMs ?? 0;
		}

		function scheduleNext() {
			clearTimeout(timer);
			if (controller.signal.aborted || isPaused()) return;
			timer = setTimeout(run, nextDelay());
		}

		async function run() {
			if (controller.signal.aborted) return;
			if (running) {
				rerunRequested = true;
				return;
			}
			clearTimeout(timer);
			running = true;
			await settle(latest.current.task, controller.signal);
			running = false;
			if (rerunRequested) {
				rerunRequested = false;
				void run();
				return;
			}
			scheduleNext();
		}

		function visibilityChanged() {
			if (!pauseWhenHidden) return;
			if (document.hidden) clearTimeout(timer);
			else void run();
		}

		function focused() {
			if (refreshOnFocus) void run();
		}

		runNow.current = () => void run();
		document.addEventListener("visibilitychange", visibilityChanged);
		window.addEventListener("focus", focused);
		if (runImmediately && !isPaused()) void run();
		else scheduleNext();
		return () => {
			controller.abort();
			clearTimeout(timer);
			runNow.current = () => {};
			document.removeEventListener("visibilitychange", visibilityChanged);
			window.removeEventListener("focus", focused);
		};
	}, [enabled, runImmediately, pauseWhenHidden, refreshOnFocus]);

	return useCallback(() => runNow.current(), []);
}
