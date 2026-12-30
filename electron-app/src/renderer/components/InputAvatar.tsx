import type { ReactNode } from "react";

interface InputAvatarProps {
	name: string;
	icon?: string;
	className: string;
	imageClassName?: string;
	alt?: string;
	fallback?: ReactNode;
}

export function InputAvatar({
	name,
	icon,
	className,
	imageClassName = "h-full w-full object-contain",
	alt = name,
	fallback,
}: InputAvatarProps) {
	return (
		<span className={className}>
			{icon ? (
				<img
					src={`data:image/png;base64,${icon}`}
					alt={alt}
					className={imageClassName}
				/>
			) : (
				(fallback ?? (
					<span className="text-xs font-medium text-on-surface-variant">
						{name.charAt(0).toUpperCase()}
					</span>
				))
			)}
		</span>
	);
}
