export class SampleQueue {
	private readonly samples: Float32Array;
	private readPosition = 0;
	private queued = 0;

	constructor(private readonly capacity: number) {
		this.samples = new Float32Array(capacity);
	}

	get length(): number {
		return this.queued;
	}

	push(samples: Float32Array) {
		const kept = samples.subarray(Math.max(0, samples.length - this.capacity));
		this.dropOldest(this.queued + kept.length - this.capacity);
		this.append(kept);
	}

	read(target: Float32Array) {
		this.copy(0, target);
		this.dropOldest(target.length);
	}

	dropOldest(count: number) {
		if (count <= 0) return;
		const dropped = Math.min(count, this.queued);
		this.readPosition = (this.readPosition + dropped) % this.capacity;
		this.queued -= dropped;
	}

	clear() {
		this.dropOldest(this.queued);
	}

	insertSilence(offset: number, count: number) {
		if (count <= 0) return;
		const after = new Float32Array(this.queued - offset);
		this.copy(offset, after);
		this.queued = offset;
		this.push(new Float32Array(count));
		this.push(after);
	}

	private append(samples: Float32Array) {
		const writePosition = (this.readPosition + this.queued) % this.capacity;
		const untilEnd = Math.min(samples.length, this.capacity - writePosition);
		this.samples.set(samples.subarray(0, untilEnd), writePosition);
		this.samples.set(samples.subarray(untilEnd), 0);
		this.queued += samples.length;
	}

	private copy(offset: number, target: Float32Array) {
		const start = (this.readPosition + offset) % this.capacity;
		const untilEnd = Math.min(target.length, this.capacity - start);
		target.set(this.samples.subarray(start, start + untilEnd));
		target.set(this.samples.subarray(0, target.length - untilEnd), untilEnd);
	}
}
