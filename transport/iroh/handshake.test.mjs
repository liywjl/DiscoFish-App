import assert from "node:assert/strict";
import crypto from "node:crypto";
import dgram from "node:dgram";
import { once } from "node:events";
import http from "node:http";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { IrohDevProcess } from "./adapter.mjs";

const TICKET_PREFIX = "discofish-iroh-v2:";
const QUIC_V1_INITIAL_SALT = Buffer.from(
	"38762cf7f55934b34d179ae6a4c80cadccbb7f0a",
	"hex",
);

// RFC 9001 section 5: Initial packets are protected with keys anyone can derive
// from the destination connection id, so one captured Initial can be resent as
// any number of new handshakes.
function expandLabel(secret, label, length) {
	const name = Buffer.from(`tls13 ${label}`);
	const info = Buffer.concat([
		Buffer.from([0, length, name.length]),
		name,
		Buffer.from([0]),
	]);
	return crypto
		.createHmac("sha256", secret)
		.update(Buffer.concat([info, Buffer.from([1])]))
		.digest()
		.subarray(0, length);
}

function clientInitialKeys(connectionId) {
	const initial = crypto
		.createHmac("sha256", QUIC_V1_INITIAL_SALT)
		.update(connectionId)
		.digest();
	const secret = expandLabel(initial, "client in", 32);
	return {
		key: expandLabel(secret, "quic key", 16),
		iv: expandLabel(secret, "quic iv", 12),
		hp: expandLabel(secret, "quic hp", 16),
	};
}

function readVarint(packet, offset) {
	const length = 1 << (packet[offset] >> 6);
	let value = packet[offset] & 0x3f;
	for (let i = 1; i < length; i++) value = value * 256 + packet[offset + i];
	return { value, end: offset + length };
}

function headerMask(keys, packet, packetNumberOffset) {
	const sample = packet.subarray(
		packetNumberOffset + 4,
		packetNumberOffset + 20,
	);
	return crypto.createCipheriv("aes-128-ecb", keys.hp, null).update(sample);
}

function nonceFor(keys, packetNumber) {
	const nonce = Buffer.from(keys.iv);
	nonce.writeUInt32BE((nonce.readUInt32BE(8) ^ packetNumber) >>> 0, 8);
	return nonce;
}

function encodeVarint(value) {
	if (value < 64) return Buffer.from([value]);
	return Buffer.from([0x40 | (value >> 8), value & 0xff]);
}

function openInitial(initial) {
	const idLength = initial[5];
	const connectionId = initial.subarray(6, 6 + idLength);
	const sourceIdLength = initial[6 + idLength];
	const sourceId = initial.subarray(
		7 + idLength,
		7 + idLength + sourceIdLength,
	);
	const token = readVarint(initial, 7 + idLength + sourceIdLength);
	const length = readVarint(initial, token.end + token.value);
	const packetNumberOffset = length.end;
	const keys = clientInitialKeys(connectionId);

	const header = Buffer.from(initial.subarray(0, packetNumberOffset + 4));
	const mask = headerMask(keys, initial, packetNumberOffset);
	header[0] ^= mask[0] & 0x0f;
	const packetNumberLength = (header[0] & 0x03) + 1;
	let packetNumber = 0;
	for (let i = 0; i < packetNumberLength; i++) {
		header[packetNumberOffset + i] ^= mask[1 + i];
		packetNumber = packetNumber * 256 + header[packetNumberOffset + i];
	}
	const sealed = initial.subarray(
		packetNumberOffset + packetNumberLength,
		packetNumberOffset + length.value,
	);
	const decipher = crypto.createDecipheriv(
		"aes-128-gcm",
		keys.key,
		nonceFor(keys, packetNumber),
	);
	decipher.setAAD(header.subarray(0, packetNumberOffset + packetNumberLength));
	decipher.setAuthTag(sealed.subarray(-16));
	const frames = Buffer.concat([
		decipher.update(sealed.subarray(0, -16)),
		decipher.final(),
	]);
	return {
		firstByte: header[0],
		version: header.subarray(1, 5),
		sourceId,
		packetNumber: header.subarray(
			packetNumberOffset,
			packetNumberOffset + packetNumberLength,
		),
		frames,
	};
}

// The same ClientHello under another connection id, with a token if the host
// sent a Retry. Trailing padding makes room for the token.
function sealInitial(opened, connectionId, token = Buffer.alloc(0)) {
	const fixedLength = 1200 - 16 - opened.packetNumber.length;
	const prefix = Buffer.concat([
		Buffer.from([opened.firstByte]),
		opened.version,
		Buffer.from([connectionId.length]),
		connectionId,
		Buffer.from([opened.sourceId.length]),
		opened.sourceId,
		encodeVarint(token.length),
		token,
	]);
	const frames = opened.frames.subarray(0, fixedLength - prefix.length - 2);
	const length = 0x4000 | (opened.packetNumber.length + frames.length + 16);
	const header = Buffer.concat([
		prefix,
		Buffer.from([length >> 8, length & 0xff]),
		opened.packetNumber,
	]);
	const packetNumberOffset = header.length - opened.packetNumber.length;
	const packetNumber = opened.packetNumber.reduce(
		(value, byte) => value * 256 + byte,
		0,
	);
	const keys = clientInitialKeys(connectionId);
	const cipher = crypto.createCipheriv(
		"aes-128-gcm",
		keys.key,
		nonceFor(keys, packetNumber),
	);
	cipher.setAAD(header);
	const packet = Buffer.concat([
		header,
		cipher.update(frames),
		cipher.final(),
		cipher.getAuthTag(),
	]);
	const mask = headerMask(keys, packet, packetNumberOffset);
	packet[0] ^= mask[0] & 0x0f;
	for (let i = 0; i < opened.packetNumber.length; i++)
		packet[packetNumberOffset + i] ^= mask[1 + i];
	return packet;
}

function readRetry(packet) {
	const isRetry = (packet[0] & 0xf0) === 0xf0;
	if (!isRetry) return null;
	const sourceIdOffset = 7 + packet[5];
	const sourceIdLength = packet[sourceIdOffset - 1];
	return {
		connectionId: packet.subarray(
			sourceIdOffset,
			sourceIdOffset + sourceIdLength,
		),
		token: packet.subarray(sourceIdOffset + sourceIdLength, -16),
	};
}

function decodeTicket(ticket) {
	return JSON.parse(
		Buffer.from(ticket.slice(TICKET_PREFIX.length), "base64url"),
	);
}

function encodeTicket(contents) {
	return (
		TICKET_PREFIX + Buffer.from(JSON.stringify(contents)).toString("base64url")
	);
}

function strangerEndpointId() {
	return crypto
		.generateKeyPairSync("ed25519")
		.publicKey.export({ format: "der", type: "spki" })
		.subarray(-32)
		.toString("hex");
}

async function udpSocket(address = "127.0.0.1") {
	const socket = dgram.createSocket("udp4");
	socket.bind(0, address);
	await once(socket, "listening");
	return socket;
}

// A stranger's client dials a socket that records its first datagram and never
// answers, which is all the stranger needs to know about the host's handshake.
async function captureInitial() {
	const recorder = await udpSocket();
	const stranger = encodeTicket({
		endpoint: {
			id: strangerEndpointId(),
			addrs: [{ Ip: `127.0.0.1:${recorder.address().port}` }],
		},
		joinSecret: crypto.randomBytes(32).toString("base64url"),
	});
	const dialer = new IrohDevProcess();
	const first = once(recorder, "message");
	dialer.client(stranger).catch(() => {});
	const [initial] = await first;
	await dialer.close();
	recorder.close();
	return initial;
}

function hostUdpAddress(ticket) {
	const address = decodeTicket(ticket).endpoint.addrs.find((entry) => entry.Ip);
	const [host, port] = address.Ip.split(":");
	return { host, port: Number(port) };
}

async function getThrough(port) {
	const response = await fetch(`http://127.0.0.1:${port}/`);
	return response.status;
}

async function hostBehindIroh(t) {
	const page = http.createServer((_request, response) => response.end("ok"));
	page.listen(0, "127.0.0.1");
	await once(page, "listening");
	t.after(() => new Promise((resolve) => page.close(resolve)));
	const host = new IrohDevProcess();
	t.after(() => host.close());
	const { ticket } = await host.request("host", {
		port: page.address().port,
	});
	return ticket;
}

async function flood(t, ticket, { from, answerRetries }) {
	const initial = openInitial(await captureInitial());
	const flooder = await udpSocket(from);
	t.after(() => flooder.close());
	const target = hostUdpAddress(ticket);
	flooder.on("message", (packet) => {
		const retry = readRetry(packet);
		if (retry && answerRetries)
			flooder.send(
				sealInitial(initial, retry.connectionId, retry.token),
				target.port,
				target.host,
			);
	});
	for (let i = 0; i < 200; i++)
		flooder.send(
			sealInitial(initial, crypto.randomBytes(20)),
			target.port,
			target.host,
		);
	await delay(300);
}

async function joinAsTicketHolder(t, ticket) {
	const listener = new IrohDevProcess();
	t.after(() => listener.close());
	const client = await listener.client(ticket);
	return getThrough(client.port);
}

test("handshakes nobody finishes don't keep ticket holders out", {
	timeout: 30000,
}, async (t) => {
	const ticket = await hostBehindIroh(t);
	await flood(t, ticket, { from: "127.0.0.1", answerRetries: false });
	assert.equal(await joinAsTicketHolder(t, ticket), 200);
});

test("one address answering Retries can't keep ticket holders out", {
	timeout: 30000,
	skip: process.platform !== "linux" && "needs a second loopback address",
}, async (t) => {
	const ticket = await hostBehindIroh(t);
	await flood(t, ticket, { from: "127.0.0.2", answerRetries: true });
	assert.equal(await joinAsTicketHolder(t, ticket), 200);
});
