import {
	createPageClock,
	type StreamCommand,
} from "./listener-stream-protocol";
import { createListenerStreamWorkerHost } from "./listener-stream-worker-host";

const host = createListenerStreamWorkerHost({
	post: (envelope, transfer) => self.postMessage(envelope, { transfer }),
	createClock: (pageTimeOrigin) => createPageClock(pageTimeOrigin, performance),
});

self.addEventListener("message", (event: MessageEvent<StreamCommand>) =>
	host.handle(event.data),
);
