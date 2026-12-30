const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");
const { stageRuntime } = require("./stage-runtime.cjs");

test("stages hoisted dependencies, nested versions and cycles without dev packages", () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-stage-test-"));
	const pkg = (dir, manifest) => {
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify(manifest));
		fs.writeFileSync(
			path.join(dir, "index.js"),
			`module.exports = ${JSON.stringify(manifest.version || manifest.name || "root")};`,
		);
	};
	try {
		const project = path.join(tmp, "workspace/app");
		const target = path.join(tmp, "output");
		const modules = path.join(tmp, "workspace/node_modules");
		pkg(project, {
			dependencies: { alpha: "*", beta: "*" },
			devDependencies: { dev: "*" },
		});
		pkg(path.join(modules, "alpha"), {
			name: "alpha",
			dependencies: { shared: "1" },
			optionalDependencies: { absent: "*" },
		});
		pkg(path.join(modules, "beta"), {
			name: "beta",
			dependencies: { shared: "2" },
		});
		pkg(path.join(modules, "shared"), {
			name: "shared",
			version: "1",
			dependencies: { alpha: "*" },
			peerDependencies: { "mobile-runtime": "*", "required-peer": "*" },
			peerDependenciesMeta: { "mobile-runtime": { optional: true } },
		});
		pkg(path.join(modules, "beta/node_modules/shared"), {
			name: "shared",
			version: "2",
		});
		pkg(path.join(modules, "dev"), { name: "dev" });
		pkg(path.join(modules, "mobile-runtime"), { name: "mobile-runtime" });
		pkg(path.join(modules, "required-peer"), { name: "required-peer" });
		fs.mkdirSync(path.join(target, "node_modules"), { recursive: true });
		fs.writeFileSync(path.join(target, "node_modules/alpha"), "stale link");
		for (const name of ["alpha", "beta"])
			fs.writeFileSync(
				path.join(modules, name, "index.js"),
				"module.exports = require('shared');",
			);
		stageRuntime(project, target);
		fs.rmSync(path.join(tmp, "workspace"), { recursive: true, force: true });
		const requireOutput = createRequire(path.join(target, "package.json"));
		assert.equal(requireOutput("alpha"), "1");
		assert.equal(requireOutput("beta"), "2");
		assert.equal(requireOutput("required-peer"), "required-peer");
		assert.throws(() => requireOutput.resolve("mobile-runtime"), {
			code: "MODULE_NOT_FOUND",
		});
		const read = (file) =>
			JSON.parse(fs.readFileSync(path.join(target, file), "utf8"));
		assert.equal(read("node_modules/shared/package.json").version, "1");
		assert.equal(
			read("node_modules/beta/node_modules/shared/package.json").version,
			"2",
		);
		assert.equal(fs.existsSync(path.join(target, "node_modules/dev")), false);
		assert.equal(
			fs.existsSync(path.join(target, "node_modules/absent")),
			false,
		);
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test("fails packaging when a required dependency is missing", () => {
	const tmp = fs.mkdtempSync(
		path.join(os.tmpdir(), "discofish-stage-missing-"),
	);
	try {
		fs.writeFileSync(
			path.join(tmp, "package.json"),
			JSON.stringify({ dependencies: { "missing-discofish-test-dep": "*" } }),
		);
		assert.throws(
			() => stageRuntime(tmp, path.join(tmp, "output")),
			/Missing production dependency/,
		);
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});

test("keeps a transitive dependency's own version beside a direct one", () => {
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-stage-test-"));
	const pkg = (dir, version, dependencies) => {
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(
			path.join(dir, "package.json"),
			JSON.stringify({ version, dependencies }),
		);
	};
	try {
		const project = path.join(tmp, "app");
		const modules = path.join(project, "node_modules");
		pkg(project, "0", { alpha: "*", shared: "1" });
		pkg(path.join(modules, "alpha"), "1", { shared: "2" });
		pkg(path.join(modules, "alpha/node_modules/shared"), "2");
		pkg(path.join(modules, "shared"), "1");

		const target = path.join(tmp, "output");
		stageRuntime(project, target);

		const fromApp = createRequire(path.join(target, "main.js"));
		const fromAlpha = createRequire(
			path.join(target, "node_modules/alpha/index.js"),
		);
		assert.equal(fromApp("shared/package.json").version, "1");
		assert.equal(fromAlpha("shared/package.json").version, "2");
	} finally {
		fs.rmSync(tmp, { recursive: true, force: true });
	}
});
