import { HelperFrameKind } from "@discofish/protocol";

const sampleRate = 48000;
const framesPerPacket = 960;
const packetsPerSource = 50;
const headerBytes = 8;
const bytesPerStereoFrame = 8;

function nextNoise(noise) {
	return (Math.imul(noise, 1664525) + 1013904223) >>> 0;
}

function toneSample(sourceId, time, noise) {
	return (
		0.2 * Math.sin(2 * Math.PI * (150 + sourceId * 100) * time) +
		0.1 * Math.sin(2 * Math.PI * (300 + sourceId * 150) * time) +
		0.02 * (noise / 0xffffffff - 0.5)
	);
}

export function makeSourcePackets(sourceId) {
	const packets = [];
	let noise = sourceId;
	for (let packetIndex = 0; packetIndex < packetsPerSource; packetIndex++) {
		const data = Buffer.alloc(
			headerBytes + framesPerPacket * bytesPerStereoFrame,
		);
		data.writeUInt32LE(HelperFrameKind.window, 0);
		data.writeUInt32LE(sourceId, 4);
		for (let frame = 0; frame < framesPerPacket; frame++) {
			const time = (packetIndex * framesPerPacket + frame) / sampleRate;
			noise = nextNoise(noise);
			const sample = toneSample(sourceId, time, noise);
			const leftOffset = headerBytes + frame * bytesPerStereoFrame;
			data.writeFloatLE(sample, leftOffset);
			data.writeFloatLE(sample * 0.9, leftOffset + 4);
		}
		packets.push(data);
	}
	return packets;
}
