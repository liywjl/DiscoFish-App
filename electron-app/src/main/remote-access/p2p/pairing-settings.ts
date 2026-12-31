import crypto from "node:crypto";
import fs from "node:fs";
import { writeSettingsFile } from "../../../server/settings-file";

const SEED_BYTES = 32;
const SEED_HEX = /^[0-9a-f]{64}$/;

type SavedPairing = {
	seedHex: string;
	hostEnabled: boolean;
};

function createSeedHex(): string {
	return crypto.randomBytes(SEED_BYTES).toString("hex");
}

/**
 * The seed (not the derived secret key) is what's persisted; the same seed
 * always derives the same keypair, so the pairing code survives restarts
 * and friends don't need a new code every session.
 */
export class PairingSettings {
	private saved: SavedPairing | null | undefined;

	constructor(
		private readonly file: string,
		private readonly onSaveFailed: (message: string) => void,
	) {}

	get wasHosting(): boolean {
		return this.read()?.hostEnabled ?? false;
	}

	rememberHosting(hostEnabled: boolean) {
		this.save({ hostEnabled });
	}

	seed(): Buffer {
		const existing = this.read();
		if (existing && SEED_HEX.test(existing.seedHex))
			return Buffer.from(existing.seedHex, "hex");
		const seedHex = createSeedHex();
		this.save({ seedHex });
		return Buffer.from(seedHex, "hex");
	}

	// Revoked for this session even if the save fails, but the saved seed
	// still gives the old code at the next start, so say so.
	replaceSeed(): Buffer {
		const seedHex = createSeedHex();
		this.save(
			{ seedHex },
			"The new pairing code couldn't be saved, so the old code will work again after DiscoFish restarts. Reset again once the settings folder can be written",
		);
		return Buffer.from(seedHex, "hex");
	}

	private read(): SavedPairing | null {
		if (this.saved === undefined) this.saved = this.load();
		return this.saved;
	}

	// Failing this mustn't look like having no settings, which would change the
	// pairing code on every start for a file on a read-only mount.
	private tightenPermissions() {
		if (process.platform === "win32") return;
		try {
			fs.chmodSync(this.file, 0o600);
		} catch {}
	}

	private load(): SavedPairing | null {
		this.tightenPermissions();
		try {
			const saved = JSON.parse(fs.readFileSync(this.file, "utf8"));
			if (typeof saved.seedHex !== "string") return null;
			return {
				seedHex: saved.seedHex,
				hostEnabled: saved.hostEnabled === true,
			};
		} catch {
			return null;
		}
	}

	private save(
		update: Partial<SavedPairing>,
		failure = "Could not save P2P settings",
	) {
		const current = this.read() ?? {
			seedHex: createSeedHex(),
			hostEnabled: false,
		};
		// Kept even if saving fails: the next save must not invent a different seed
		// from the one behind the code on screen.
		this.saved = { ...current, ...update };
		try {
			writeSettingsFile(this.file, this.saved);
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			this.onSaveFailed(`${failure}: ${reason}`);
		}
	}
}
