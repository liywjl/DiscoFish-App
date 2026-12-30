type SerialQueue = <T>(operation: () => Promise<T>) => Promise<T>;

export function createSerialQueue(): SerialQueue {
	let tail: Promise<unknown> = Promise.resolve();
	return (operation) => {
		const result = tail.then(operation, operation);
		tail = result.catch(() => {});
		return result;
	};
}
