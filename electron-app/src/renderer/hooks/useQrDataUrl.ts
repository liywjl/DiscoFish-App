import QRCode from "qrcode";
import { useEffect, useState } from "react";

export function useQrDataUrl(value: string, width = 220) {
	const [dataUrl, setDataUrl] = useState("");
	useEffect(() => {
		let cancelled = false;
		if (!value) {
			setDataUrl("");
			return;
		}
		QRCode.toDataURL(value, { width, margin: 1 })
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
