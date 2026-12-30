export interface CoalescedTask {
	schedule: () => void;
	cancel: () => void;
}

export function coalesce(task: () => void, delayMs: number): CoalescedTask {
	let timer: ReturnType<typeof setTimeout> | null = null;
	return {
		schedule() {
			if (timer) return;
			timer = setTimeout(() => {
				timer = null;
				task();
			}, delayMs);
		},
		cancel() {
			if (timer) clearTimeout(timer);
			timer = null;
		},
	};
}
