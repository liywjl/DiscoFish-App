import { useEffect, useState } from "react";

async function drawQrCode(value: string, width: number) {
	const { default: QRCode } = await import("qrcode");
	return QRCode.toDataURL(value, { width, margin: 1 });
}

export function useQrDataUrl(value: string, width = 220) {
	const [dataUrl, setDataUrl] = useState("");
	useEffect(() => {
		let cancelled = false;
		if (!value) {
			setDataUrl("");
			return;
		}
		drawQrCode(value, width)
			.then((qr) => {
				if (!cancelled) setDataUrl(qr);
			})
			.catch(() => {
				if (!cancelled) setDataUrl("");
			});
		return () => {
			cancelled = true;
		};
	}, [value, width]);
	return dataUrl;
}
