export const SITE_ORIGIN = "https://discofishapp.com";
export const SITE_HOST = new URL(SITE_ORIGIN).hostname;

export function isSiteHostname(hostname: string): boolean {
	return hostname === SITE_HOST || hostname.endsWith(`.${SITE_HOST}`);
}
