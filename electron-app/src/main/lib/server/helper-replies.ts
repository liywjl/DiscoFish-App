type ReplyWait = {
	timeoutMs: number;
	signal?: AbortSignal;
};

type SettleWait = (replied: boolean) => void;

export class HelperReplyWaiters {
	private readonly waiting = new Map<string, Set<SettleWait>>();

	next(type: string, { timeoutMs, signal }: ReplyWait): Promise<boolean> {
		return new Promise((resolve) => {
			if (signal?.aborted) {
				resolve(false);
				return;
			}
			const waiters = this.waitersFor(type);
			const settle: SettleWait = (replied) => {
				clearTimeout(timer);
				signal?.removeEventListener("abort", abandon);
				waiters.delete(settle);
				resolve(replied);
			};
			const abandon = () => settle(false);
			const timer = setTimeout(abandon, timeoutMs);
			signal?.addEventListener("abort", abandon, { once: true });
			waiters.add(settle);
		});
	}

	deliver(type: string) {
		this.settleAll(this.waiting.get(type), true);
	}

	cancelAll() {
		for (const waiters of this.waiting.values()) this.settleAll(waiters, false);
	}

	private settleAll(waiters: Set<SettleWait> | undefined, replied: boolean) {
		for (const settle of [...(waiters ?? [])]) settle(replied);
	}

	private waitersFor(type: string): Set<SettleWait> {
		let waiters = this.waiting.get(type);
		if (!waiters) {
			waiters = new Set();
			this.waiting.set(type, waiters);
		}
		return waiters;
	}
}
