import { createServer } from "vite";
import { startDemoHost } from "./host.mjs";

const page = await createServer();
try {
	await startDemoHost();
} catch (error) {
	console.error(error.message);
	process.exit(1);
}
await page.listen();

page.printUrls();
console.log(`
  Pick a channel and press play. The music and the other guests are made up.
  Changes to electron-app/src/renderer appear in the page straight away.
  Press Ctrl+C to stop.
`);
