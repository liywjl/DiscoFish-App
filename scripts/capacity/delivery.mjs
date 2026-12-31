const deliveryHistogramBuckets = 2001;
const lastBucket = deliveryHistogramBuckets - 1;

function histogramPercentile(histogram, fraction) {
	const total = histogram.reduce((sum, count) => sum + count, 0);
	if (!total) return null;
	let count = 0;
	for (let ms = 0; ms < histogram.length; ms++) {
		count += histogram[ms];
		if (count >= total * fraction) return ms;
	}
	return null;
}

export class DeliveryRecorder {
	histogram = new Uint32Array(deliveryHistogramBuckets);
	samples = 0;
	maxMs = 0;
	negativeSamples = 0;

	record(deliveryMs) {
		const bucket = Math.max(0, Math.min(lastBucket, Math.ceil(deliveryMs)));
		this.histogram[bucket]++;
		this.samples++;
		this.maxMs = Math.max(this.maxMs, deliveryMs);
		if (deliveryMs < 0) this.negativeSamples++;
	}

	summary() {
		return {
			scope:
				"Same-machine host packet timestamp to client receive, including encoding and transport; 1 ms histogram, last bucket >= 2000 ms. Excludes capture, decoding, playback buffering and audible latency.",
			samples: this.samples,
			p50Ms: histogramPercentile(this.histogram, 0.5),
			p95Ms: histogramPercentile(this.histogram, 0.95),
			p99Ms: histogramPercentile(this.histogram, 0.99),
			maxMs: this.maxMs,
			negativeSamples: this.negativeSamples,
		};
	}
}
