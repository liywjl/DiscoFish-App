import logoUrl from "@resources/logo-small.webp";

type LogoMarkProps = {
	className?: string;
	alt?: string;
};

export function LogoMark({ className = "h-8 w-8", alt = "" }: LogoMarkProps) {
	return (
		<img
			src={logoUrl}
			alt={alt}
			className={`shrink-0 object-contain ${className}`}
		/>
	);
}
