import type { PerfPayload } from "../../shared/host-payloads";

export function basePerfPayload(): PerfPayload {
	return {
		now: Date.now(),
		uptimeSec: 10,
		cpu: {
			percent: 20,
			cores: 8,
			load1: 1,
			load5: 1,
			load15: 1,
		},
		memory: {
			total: 1024,
			free: 512,
			processRss: 128,
		},
		network: {
			audioBytesPerSec: 0,
			audioBytesTotal: 0,
		},
		listeners: {
			total: 0,
			streams: [],
		},
		users: {
			count: 0,
			clients: [],
		},
		eventLoop: {
			lagMs: 0,
		},
		audioQuality: {
			framesEncoded: 100,
			framesDropped: 2,
			softBackpressureDrops: 2,
			hardBackpressureDisconnects: 0,
			encodeErrors: 0,
			inputSamplesClipped: 0,
			inputSamplesInvalid: 0,
			averageEncodeTimeMs: 1,
			maxEncodeTimeMs: 2,
		},
		resources: {},
		helperConnected: true,
	};
}
