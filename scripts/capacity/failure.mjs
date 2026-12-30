export function reportFailure(error) {
	if (process.send) process.send({ type: "failure", error: error.stack });
	console.error(error);
	process.exitCode = 1;
}
