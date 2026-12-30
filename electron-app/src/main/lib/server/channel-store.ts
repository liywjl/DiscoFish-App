import {
	getChannelColour,
	isChannelColour,
} from "../../../shared/channel-colours";
import type { ChannelInput } from "../../../shared/channel-input";
import { getChannelTheme } from "../../../shared/channel-themes";
import { ChannelMap } from "./channel-map";
import { isJsonRecord, type JsonRecord } from "./json-record";
import type { ChannelState } from "./state-types";

export const MAX_INPUT_NAME_LENGTH = 200;
const UNKNOWN_INPUT_NAME = "Unknown input";

export type ChannelListReading =
	| { channels: ChannelMap; problem?: undefined }
	| { problem: string };

export type ChannelDiff = {
	removed: ChannelState[];
	previousStreamIds: string[];
};

export type ChannelDiffEffects = {
	stopCaptureIfUnused(streamId: string): void;
	retireChannel(channel: ChannelState): void;
	pruneMixers(): void;
};

function isChannelRecordList(channels: unknown): channels is JsonRecord[] {
	return Array.isArray(channels) && channels.every(isJsonRecord);
}

function hasUnsupportedColour(channel: JsonRecord): boolean {
	return channel.color !== undefined && !isChannelColour(channel.color);
}

function hasUnsupportedTheme(channel: JsonRecord): boolean {
	return channel.theme != null && !getChannelTheme(channel.theme);
}

function hasUniqueChannelIds(channels: JsonRecord[]): boolean {
	const ids = channels.map((channel) => String(channel.id || ""));
	return !ids.includes("") && new Set(ids).size === ids.length;
}

function channelListProblem(channels: JsonRecord[]): string | null {
	if (channels.some(hasUnsupportedColour))
		return "Choose a supported channel colour.";
	if (channels.some(hasUnsupportedTheme))
		return "Choose a supported channel theme.";
	if (!hasUniqueChannelIds(channels))
		return "Each channel needs a unique, non-empty id.";
	return null;
}

function readStringList(value: unknown): string[] {
	return Array.isArray(value) ? value.map(String) : [];
}

function readMicrophone(value: unknown): ChannelInput["microphone"] {
	if (!isJsonRecord(value)) return undefined;
	if (typeof value.deviceUID !== "string" || !Number.isInteger(value.channel))
		return undefined;
	return { deviceUID: value.deviceUID, channel: Number(value.channel) };
}

function readDeviceCapture(value: unknown): ChannelInput["deviceCapture"] {
	if (!isJsonRecord(value)) return undefined;
	if (
		typeof value.deviceUID !== "string" ||
		!Number.isInteger(value.firstChannel)
	)
		return undefined;
	return {
		deviceUID: value.deviceUID,
		firstChannel: Number(value.firstChannel),
	};
}

function readInputDetail(input: JsonRecord): ChannelInput {
	return {
		streamId: String(input.streamId),
		microphone: readMicrophone(input.microphone),
		sourceId: typeof input.sourceId === "string" ? input.sourceId : undefined,
		deviceCapture: readDeviceCapture(input.deviceCapture),
		name: String(input.name ?? UNKNOWN_INPUT_NAME),
		pid: Number(input.pid) || 0,
		icon: typeof input.icon === "string" ? input.icon : undefined,
	};
}

function readInputDetails(
	inputDetails: unknown,
	streamIds: string[],
	existing: ChannelInput[] | undefined,
): ChannelInput[] | undefined {
	if (!Array.isArray(inputDetails)) return existing;
	return inputDetails
		.filter(
			(input): input is JsonRecord =>
				isJsonRecord(input) && streamIds.includes(String(input.streamId)),
		)
		.map(readInputDetail);
}

export function normalizeChannel(
	raw: JsonRecord,
	existing: ChannelState | undefined,
	position: number,
): ChannelState {
	const streamIds = readStringList(raw.streamIds);
	const theme = getChannelTheme(
		raw.theme === undefined ? existing?.theme : raw.theme,
	);
	const fallbackColour = getChannelColour(
		raw.color ?? existing?.color,
		position,
	);
	return {
		id: String(raw.id),
		name: String(raw.name || ""),
		theme: raw.theme === null ? null : theme?.id,
		color: theme?.ink ?? fallbackColour.value,
		inputs: readStringList(raw.inputs),
		streamIds,
		inputDetails: readInputDetails(
			raw.inputDetails,
			streamIds,
			existing?.inputDetails,
		),
		// Preserve existing clients if channel already exists
		clients: existing?.clients ?? new Set(),
	};
}

export function readChannelList(
	channels: unknown,
	current: ChannelMap,
): ChannelListReading {
	if (!isChannelRecordList(channels))
		return { problem: "Missing channels array" };
	const problem = channelListProblem(channels);
	if (problem) return { problem };
	const next = new ChannelMap();
	for (const raw of channels) {
		const channel = normalizeChannel(
			raw,
			current.get(String(raw.id)),
			next.size,
		);
		next.set(channel.id, channel);
	}
	return { channels: next };
}

export function diffChannels(
	previous: ChannelMap,
	next: ChannelMap,
): ChannelDiff {
	const diff: ChannelDiff = {
		removed: [],
		previousStreamIds: [],
	};
	const previousStreamIds = new Set<string>();
	for (const [channelId, channel] of previous) {
		for (const streamId of channel.streamIds) previousStreamIds.add(streamId);
		if (!next.has(channelId)) diff.removed.push(channel);
	}
	diff.previousStreamIds = [...previousStreamIds];
	return diff;
}

export function applyChannelDiff(
	diff: ChannelDiff,
	effects: ChannelDiffEffects,
) {
	for (const streamId of diff.previousStreamIds)
		effects.stopCaptureIfUnused(streamId);
	for (const channel of diff.removed) effects.retireChannel(channel);
	effects.pruneMixers();
}

function inputNames(channel: ChannelState): string[] {
	return channel.streamIds.map(
		(id) =>
			channel.inputDetails?.find((input) => input.streamId === id)?.name ??
			UNKNOWN_INPUT_NAME,
	);
}

export function addChannelInput(
	channels: ChannelMap,
	channel: ChannelState,
	streamId: string,
): boolean {
	if (channel.streamIds.includes(streamId)) return false;
	channel.streamIds.push(streamId);
	channels.markInputsChanged();
	return true;
}

export function removeChannelInput(
	channels: ChannelMap,
	channel: ChannelState,
	streamId: string,
) {
	channel.streamIds = channel.streamIds.filter((id) => id !== streamId);
	channels.markInputsChanged();
	channel.inputDetails = channel.inputDetails?.filter(
		(input) => input.streamId !== streamId,
	);
	channel.inputs = inputNames(channel);
}

export function rememberInput(channel: ChannelState, input: ChannelInput) {
	channel.inputDetails = [
		...(channel.inputDetails ?? []).filter(
			(item) => item.streamId !== input.streamId,
		),
		input,
	];
	channel.inputs = inputNames(channel);
}
