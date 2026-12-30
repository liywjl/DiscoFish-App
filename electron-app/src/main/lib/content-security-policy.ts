type Directives = Map<string, string[]>;

function parseDirectives(policy: string): Directives {
	const directives = policy
		.split(";")
		.map((directive) => directive.trim().split(/\s+/))
		.filter(([name]) => name);
	return new Map(directives.map(([name, ...sources]) => [name, sources]));
}

function serializeDirectives(directives: Directives): string {
	return [...directives]
		.map(([name, sources]) => [name, ...sources].join(" "))
		.join("; ");
}

export function allowSources(
	policy: string,
	additions: Record<string, string[]>,
): string {
	const directives = parseDirectives(policy);
	for (const [name, sources] of Object.entries(additions)) {
		directives.set(name, [...(directives.get(name) ?? []), ...sources]);
	}
	return serializeDirectives(directives);
}
