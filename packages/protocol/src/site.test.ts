import assert from "node:assert/strict";
import { it } from "node:test";
import { isSiteHostname, SITE_HOST, SITE_ORIGIN } from "./site.ts";

it("derives the site host from its origin", () => {
	assert.equal(SITE_ORIGIN, "https://discofishapp.com");
	assert.equal(SITE_HOST, "discofishapp.com");
});

it("trusts the site host and its subdomains only", () => {
	assert.equal(isSiteHostname("discofishapp.com"), true);
	assert.equal(isSiteHostname("www.discofishapp.com"), true);
	assert.equal(isSiteHostname("evildiscofishapp.com"), false);
	assert.equal(isSiteHostname("discofishapp.com.example.com"), false);
});
