const defaults = {
	clients: 300,
	duration: 60,
	codec: "opus",
	transport: "local",
	scenario: "steady",
	report: null,
};
const numericOptions = ["clients", "duration"];
export const channelIds = ["single-a", "single-b", "mixed"];

const rules = [
	[
		({ clients }) =>
			Number.isInteger(clients) && clients >= 1 && clients <= 16384,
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
	return options;
}

export function parseCapacityOptions(args) {
	const options = convertTypes(readFlags(args));
	const broken = rules.find(([isValid]) => !isValid(options));
	if (broken) throw new Error(broken[1]);
	return options;
}
