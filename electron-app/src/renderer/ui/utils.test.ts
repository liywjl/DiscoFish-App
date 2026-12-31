import { describe, expect, it } from "vitest";
import { formatBytes, formatBytesPerSec, formatDateTime, uid } from "./utils";

describe("uid", () => {
	it("generates a unique id with the given prefix", () => {
		const id = uid("ch");
		expect(id.startsWith("ch_")).toBe(true);
	});

	it("generates different ids on consecutive calls", () => {
		const id1 = uid("ch");
		const id2 = uid("ch");
		expect(id1).not.toBe(id2);
	});
});

describe("formatDateTime", () => {
	it("returns 'Never' for null", () => {
		expect(formatDateTime(null)).toBe("Never");
	});

	it("returns 'Never' for undefined", () => {
		expect(formatDateTime(undefined)).toBe("Never");
	});

	it("returns 'Never' for 0", () => {
		expect(formatDateTime(0)).toBe("Never");
	});

	it("returns a formatted string for a valid timestamp", () => {
		const ts = new Date("2024-06-15T10:30:00").getTime();
		const result = formatDateTime(ts);
		expect(result).toContain("2024");
		expect(result).toContain("15");
	});
});

describe("formatBytesPerSec", () => {
	it("returns '0 B/s' for non-finite values", () => {
		expect(formatBytesPerSec(NaN)).toBe("0 B/s");
		expect(formatBytesPerSec(Infinity)).toBe("0 B/s");
		expect(formatBytesPerSec(-Infinity)).toBe("0 B/s");
	});

	it("returns '0 B/s' for zero", () => {
		expect(formatBytesPerSec(0)).toBe("0 B/s");
	});

	it("returns '0 B/s' for negative values", () => {
		expect(formatBytesPerSec(-100)).toBe("0 B/s");
	});

	it("formats bytes per second correctly", () => {
		expect(formatBytesPerSec(500)).toBe("500 B/s");
	});

	it("formats kilobytes per second correctly", () => {
		expect(formatBytesPerSec(1024)).toBe("1.0 KB/s");
		expect(formatBytesPerSec(1536)).toBe("1.5 KB/s");
	});

	it("formats megabytes per second correctly", () => {
		expect(formatBytesPerSec(1048576)).toBe("1.0 MB/s");
		expect(formatBytesPerSec(1572864)).toBe("1.5 MB/s");
	});

	it("formats gigabytes per second correctly", () => {
		expect(formatBytesPerSec(1073741824)).toBe("1.0 GB/s");
	});
});

describe("formatBytes", () => {
	it("returns '0 B' for non-finite values", () => {
		expect(formatBytes(NaN)).toBe("0 B");
		expect(formatBytes(Infinity)).toBe("0 B");
	});

	it("returns '0 B' for zero", () => {
		expect(formatBytes(0)).toBe("0 B");
	});

	it("returns '0 B' for negative values", () => {
		expect(formatBytes(-100)).toBe("0 B");
	});

	it("formats bytes correctly", () => {
		expect(formatBytes(500)).toBe("500 B");
	});

	it("formats kilobytes correctly", () => {
		expect(formatBytes(1024)).toBe("1.0 KB");
		expect(formatBytes(1536)).toBe("1.5 KB");
	});

	it("formats megabytes correctly", () => {
		expect(formatBytes(1048576)).toBe("1.0 MB");
	});

	it("formats gigabytes correctly", () => {
		expect(formatBytes(1073741824)).toBe("1.0 GB");
	});

	it("formats terabytes correctly", () => {
		expect(formatBytes(1099511627776)).toBe("1.0 TB");
	});

	it("caps at the largest unit when value is huge", () => {
		const huge = 10 * 1024 * 1024 * 1024 * 1024; // 10 TB worth of bytes
		const result = formatBytes(huge);
		expect(result).toContain("TB");
	});
});
