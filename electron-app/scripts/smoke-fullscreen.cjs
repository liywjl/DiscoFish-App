const path = require("node:path");

async function bounded(operation, label, timeout = 15_000) {
	let timer;
	try {
		return await Promise.race([
			Promise.resolve().then(operation),
			new Promise((_, reject) => {
				timer = setTimeout(
					() => reject(new Error(`${label} timed out after ${timeout}ms`)),
					timeout,
				);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

async function step(report, name, operation, timeout) {
	const entry = {
		name,
		startedAt: new Date().toISOString(),
		status: "running",
	};
	report.steps ??= [];
	report.steps.push(entry);
	try {
		const result = await bounded(operation, name, timeout);
		entry.status = "passed";
		return result;
	} catch (error) {
		entry.status = "failed";
		entry.error = error.message;
		throw error;
	} finally {
		entry.finishedAt = new Date().toISOString();
	}
}

async function traceFullscreen(page, report) {
	report.fullscreenTrace = [];
	await page.exposeFunction("recordFullscreenEvent", (event) => {
		report.fullscreenTrace.push(event);
		if (report.fullscreenTrace.length > 500) report.fullscreenTrace.shift();
	});
	await page.evaluate(() => {
		const snapshot = () => ({
			at: window.performance.now(),
			fullscreen: document.fullscreenElement?.tagName ?? null,
			dialog: !!document.querySelector('[role="dialog"]'),
			width: window.innerWidth,
			height: window.innerHeight,
		});
		const record = (type, error) => {
			void window
				.recordFullscreenEvent({ type, ...snapshot(), error })
				.catch(() => {});
		};
		for (const type of ["fullscreenchange", "fullscreenerror"]) {
			document.addEventListener(type, () => record(type));
		}
		window.addEventListener("resize", () => record("resize"));
		document.addEventListener("click", (event) => {
			const button = event.target.closest?.("button");
			if (button?.dataset.testid === "show-channel-colour")
				record("open-click");
			if (button?.getAttribute("aria-label") === "Exit theme display")
				record("close-click");
		});
		for (const [owner, method] of [
			[Element.prototype, "requestFullscreen"],
			[document, "exitFullscreen"],
		]) {
			const original = owner[method];
			if (!original) continue;
			owner[method] = function (...args) {
				record(`${method}:called`);
				try {
					const result = original.apply(this, args);
					void result.then(
						() => record(`${method}:resolved`),
						(error) => record(`${method}:rejected`, error.message),
					);
					return result;
				} catch (error) {
					record(`${method}:threw`, error.message);
					throw error;
				}
			};
		}
		let visible = !!document.querySelector('[role="dialog"]');
		new MutationObserver(() => {
			const next = !!document.querySelector('[role="dialog"]');
			if (next !== visible) {
				visible = next;
				record("dialog-change");
			}
		}).observe(document.body, { childList: true, subtree: true });
		record("initial");
	});
}

async function captureFailure(page, output, report, timeout = 3000) {
	if (!page) return;
	const attempts = await Promise.allSettled([
		bounded(
			() =>
				page.evaluate(() => ({
					text: document.body.innerText,
					fullscreen: document.fullscreenElement?.tagName ?? null,
					dialog: !!document.querySelector('[role="dialog"]'),
				})),
			"failure state",
			timeout,
		),
		bounded(
			() =>
				page.screenshot({
					path: path.join(output, "listener-failure.png"),
					timeout,
				}),
			"failure screenshot",
			timeout,
		),
	]);
	if (attempts[0].status === "fulfilled")
		report.failureState = attempts[0].value;
	report.diagnosticErrors = attempts
		.filter((result) => result.status === "rejected")
		.map((result) => result.reason.message);
}

module.exports = { step, traceFullscreen, captureFailure };
