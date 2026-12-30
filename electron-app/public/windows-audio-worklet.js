class DiscoFishLoopbackProcessor extends AudioWorkletProcessor {
	process(inputs) {
		const input = inputs[0];
		if (!input || input.length === 0) return true;
		const left = input[0];
		const right = input[1] || left;
		const samples = new Float32Array(left.length * 2);
		for (let index = 0; index < left.length; index++) {
			samples[index * 2] = left[index];
			samples[index * 2 + 1] = right[index];
		}
		this.port.postMessage(samples, [samples.buffer]);
		return true;
	}
}

registerProcessor("discofish-loopback", DiscoFishLoopbackProcessor);
