const defaults = {
	clients: 300,
	channels: 3,
	inputs: 0,
	"source-mode": "independent",
	"idle-channels": 0,
	"idle-listeners": 0,
	admission: 0,
	duration: 60,
	codec: "opus",
	transport: "local",
	scenario: "steady",
	report: null,
};
const numericOptions = [
	"clients",
	"channels",
	"inputs",
	"idle-listeners",
	"idle-channels",
	"duration",
];
const legacyChannelIds = ["single-a", "single-b", "mixed"];

const isIntegerBetween = (value, min, max) =>
	Number.isInteger(value) && value >= min && value <= max;
const usesLegacyFixture = (options) =>
	options.inputs === 0 && options.channels === 3;
const hasValidChannelLayout = (options) =>
	isIntegerBetween(options.channels, 1, 256) &&
	isIntegerBetween(options.inputs, 0, 16) &&
	(options.inputs > 0 || usesLegacyFixture(options));

const rules = [
	[
		(options) => isIntegerBetween(options["idle-listeners"], 0, 16384),
		"Use 0–16384 idle listeners",
	],
	[
		(options) => !options["idle-listeners"] || options.transport === "local",
		"Idle listener probes use the local transport",
	],
	[
		(options) => ["independent", "shared"].includes(options["source-mode"]),
		"Use independent or shared sources",
	],
	[
		(options) => isIntegerBetween(options["idle-channels"], 0, 256),
		"Use 0–256 idle channels",
	],
	[
		(options) => ["unlimited", 0, 600].includes(options.admission),
		"Admission override must be 0, 600 or unlimited",
	],
	[
		hasValidChannelLayout,
		"Use 1–256 channels and 1–16 inputs per channel, or the default three-channel fixture",
	],
	[
		(options) => isIntegerBetween(options.clients, 1, 16384),
		"Use 1–16384 clients",
	],
	[
		(options) => Number.isFinite(options.duration) && options.duration >= 10,
		"Duration must be at least 10 seconds",
	],
	[
		(options) => ["opus", "pcm"].includes(options.codec),
		"Codec must be opus or pcm",
	],
	[
		(options) => ["steady", "disruption"].includes(options.scenario),
		"Scenario must be steady or disruption",
	],
	[
		(options) => ["local", "p2p", "iroh"].includes(options.transport),
		"Transport must be local, p2p or iroh",
	],
];

function readFlags(args) {
	const flags = {};
	for (let index = 0; index < args.length; index += 2) {
		const name = args[index].replace(/^--/, "");
		const value = args[index + 1];
		if (!(name in defaults) || value === undefined)
			throw new Error(`Unknown or missing option: ${args[index]}`);
		flags[name] = value;
	}
	return flags;
}

function convertTypes(flags) {
	const options = { ...defaults, ...flags };
	for (const name of numericOptions) options[name] = Number(options[name]);
	if (options.admission !== "unlimited")
		options.admission = Number(options.admission);
	return options;
}

export function parseCapacityOptions(args) {
	const options = convertTypes(readFlags(args));
	const broken = rules.find(([isValid]) => !isValid(options));
	if (broken) throw new Error(broken[1]);
	return options;
}

export function channelIdsFor(options) {
	if (!options.inputs) return legacyChannelIds;
	return Array.from(
		{ length: options.channels },
		(_, index) => `channel-${index + 1}`,
	);
}

export function hostFixture(options) {
	return {
		channelIds: channelIdsFor(options),
		inputs: options.inputs,
		sourceMode: options["source-mode"],
		idleChannels: options["idle-channels"],
		admission: options.admission,
	};
}
