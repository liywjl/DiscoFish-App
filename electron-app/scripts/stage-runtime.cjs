// Materialize the installed production graph, including workspace-hoisted
// packages. Vite leaves several runtime requires external to its main bundle.
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");

function readManifest(directory) {
	return JSON.parse(
		fs.readFileSync(path.join(directory, "package.json"), "utf8"),
	);
}

function isOptional(manifest, name) {
	return (
		name in (manifest.optionalDependencies || {}) ||
		Boolean(manifest.peerDependenciesMeta?.[name]?.optional)
	);
}

function runtimeDependencies(manifest, isRoot) {
	const deps = { ...manifest.dependencies, ...manifest.optionalDependencies };
	if (isRoot) return deps;
	// Installed peer dependencies can also be required at runtime.
	for (const [name, version] of Object.entries(
		manifest.peerDependencies || {},
	)) {
		// Optional peers may be hoisted from the mobile workspace (Bare).
		if (!isOptional(manifest, name) && !(name in deps)) deps[name] = version;
	}
	return deps;
}

function resolvePackage(source, name) {
	const search =
		createRequire(path.join(source, "package.json")).resolve.paths(name) || [];
	return search
		.map((dir) => path.join(dir, name))
		.find((dir) => fs.existsSync(path.join(dir, "package.json")));
}

function resolveRuntimePackage(manifest, source, name) {
	const resolved = resolvePackage(source, name);
	if (resolved || isOptional(manifest, name)) return resolved;
	throw new Error(
		`Missing production dependency ${name} required by ${source}`,
	);
}

function isStaged(scopes, name, resolved) {
	const nearest = [...scopes].reverse().find((scope) => scope.has(name));
	return nearest?.get(name) === resolved;
}

function copyPackage(resolved, output) {
	fs.rmSync(output, { recursive: true, force: true });
	fs.cpSync(resolved, output, {
		recursive: true,
		dereference: true,
		filter: (entry) =>
			entry === resolved ||
			!["node_modules", ".git"].includes(path.basename(entry)),
	});
}

function stageRuntime(project, target) {
	const root = new Map();

	function stageDependency(
		name,
		{ manifest, source, destination, scopes, local },
	) {
		const resolved = resolveRuntimePackage(manifest, source, name);
		if (!resolved || isStaged([...scopes, local], name, resolved)) return null;
		const hoist = !root.has(name);
		const output = path.join(
			hoist ? target : destination,
			"node_modules",
			name,
		);
		(hoist ? root : local).set(name, resolved);
		copyPackage(resolved, output);
		return { resolved, output, scopes: hoist ? [root] : [...scopes, local] };
	}

	function walk(source, destination, scopes, isRoot = false) {
		const manifest = readManifest(source);
		const local = new Map();
		const context = { manifest, source, destination, scopes, local };
		// Copy a package's own dependencies before descending. A hoisted transitive
		// version would otherwise take a root path that a direct dependency of the
		// project then overwrites, leaving the transitive user on the wrong version.
		const staged = Object.keys(runtimeDependencies(manifest, isRoot))
			.map((name) => stageDependency(name, context))
			.filter(Boolean);
		for (const dependency of staged) {
			walk(dependency.resolved, dependency.output, dependency.scopes);
		}
	}
	walk(project, target, [root], true);
}
module.exports = { stageRuntime };
