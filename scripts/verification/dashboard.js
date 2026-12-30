const dialog = document.querySelector("#evidence-dialog");
const content = document.querySelector("#evidence-content");
for (const button of document.querySelectorAll("[data-inspect]")) {
	button.addEventListener("click", () => {
		const template = document.getElementById(
			`evidence-${button.dataset.inspect}`,
		);
		content.replaceChildren(template.content.cloneNode(true));
		for (const section of content.querySelectorAll("[data-case-evidence]")) {
			section.hidden =
				button.dataset.case !== undefined &&
				section.dataset.caseEvidence !== button.dataset.case;
		}
		dialog.showModal();
		content.scrollTop = 0;
	});
}
document
	.querySelector("#close-dialog")
	.addEventListener("click", () => dialog.close());
for (const button of document.querySelectorAll("[data-filter]")) {
	button.addEventListener("click", () => {
		for (const other of document.querySelectorAll("[data-filter]"))
			other.setAttribute("aria-pressed", String(other === button));
		let visible = 0;
		for (const finding of document.querySelectorAll("[data-severity]")) {
			finding.hidden =
				button.dataset.filter !== "all" &&
				finding.dataset.severity !== button.dataset.filter;
			if (!finding.hidden) visible++;
		}
		document.querySelector(".filter-empty").hidden =
			visible > 0 || button.dataset.filter === "all";
		const empty = document.querySelector(".findings > .empty");
		if (empty) empty.hidden = button.dataset.filter !== "all";
	});
}
for (const button of document.querySelectorAll("[data-scenario]")) {
	button.addEventListener("click", () => {
		for (const other of document.querySelectorAll("[data-scenario]"))
			other.setAttribute("aria-pressed", String(other === button));
		for (const detail of document.querySelectorAll("[data-scenario-detail]"))
			detail.hidden = detail.dataset.scenarioDetail !== button.dataset.scenario;
	});
}
document.querySelector("#check-search").addEventListener("input", (event) => {
	const query = event.target.value.trim().toLowerCase();
	let visible = 0;
	for (const row of document.querySelectorAll("[data-check]")) {
		row.hidden = !row.dataset.check.includes(query);
		if (!row.hidden) visible++;
	}
	document.querySelector("#search-empty").hidden = visible > 0;
});
