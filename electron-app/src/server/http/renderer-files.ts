import path from "node:path";
import compression from "compression";
import express from "express";

export function rendererRouter(directory: string) {
	const router = express.Router();
	router.use(compression());
	// Vite filenames contain content hashes; HTML must still revalidate.
	router.use(
		"/assets",
		express.static(path.join(directory, "assets"), {
			maxAge: "1y",
			immutable: true,
		}),
	);
	router.use(express.static(directory));
	router.get("*", (req, res, next) => {
		if (req.path.startsWith("/api")) return next();
		res.sendFile(path.join(directory, "index.html"));
	});
	return router;
}
