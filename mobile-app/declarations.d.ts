// Ambient declarations for the untyped pieces of the Bare toolchain.

// bare-pack emits the worklet bundle as a module with a string default export.
declare module "*.bundle.mjs" {
	const source: string;
	export default source;
}

// Static images resolved by Metro into an asset reference.
declare module "*.png" {
	const asset: number;
	export default asset;
}

declare module "b4a" {
	const b4a: {
		toString(buf: Uint8Array, encoding?: string): string;
		from(input: string | Uint8Array, encoding?: string): Uint8Array;
	};
	export default b4a;
}
