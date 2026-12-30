export class RollingWindow {
	private readonly values: Float64Array;
	private count = 0;
	private nextIndex = 0;
	private sum = 0;

	constructor(capacity: number) {
		this.values = new Float64Array(capacity);
	}

	push(value: number) {
		if (this.count === this.values.length) {
			this.sum -= this.values[this.nextIndex];
		} else {
			this.count++;
		}
		this.values[this.nextIndex] = value;
		this.sum += value;
		this.nextIndex = (this.nextIndex + 1) % this.values.length;
	}

	get average(): number {
		if (this.count === 0) return 0;
		return this.sum / this.count;
	}

	get max(): number {
		let max = 0;
		for (let index = 0; index < this.count; index++) {
			max = Math.max(max, this.values[index]);
		}
		return max;
	}
}
