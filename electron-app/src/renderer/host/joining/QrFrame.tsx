export function QrFrame({
	dataUrl,
	alt,
	testId,
}: {
	dataUrl: string;
	alt: string;
	testId: string;
}) {
	return (
		<div
			className="bg-white rounded-lg w-full max-w-[8.5rem] mx-auto aspect-square overflow-hidden p-1.5"
			data-testid={testId}
		>
			{dataUrl ? (
				<img src={dataUrl} className="w-full h-full object-contain" alt={alt} />
			) : (
				<div className="w-full h-full bg-black/5" />
			)}
		</div>
	);
}
