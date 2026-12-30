import os from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getLocalIP } from "./network";

type Interfaces = Record<string, string[]>;

function stubInterfaces(interfaces: Interfaces) {
	const described = Object.fromEntries(
		Object.entries(interfaces).map(([name, addresses]) => [
			name,
			addresses.map((address) => ({
				address,
				family: address.includes(":") ? "IPv6" : "IPv4",
				internal: address === "127.0.0.1" || address === "::1",
			})),
		]),
	);
	vi.spyOn(os, "networkInterfaces").mockReturnValue(
		described as unknown as ReturnType<typeof os.networkInterfaces>,
	);
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("getLocalIP", () => {
	it.each([
		"ZeroTier One [8056c2e21c000001]",
		"NordLynx",
		"nordlynx",
		"ProtonVPN",
		"proton0",
		"Mullvad",
		"OpenVPN TAP-Windows6",
		"OpenVPN Wintun",
		"Surfshark WireGuard",
		"cscotun0",
		"gpd0",
		"CloudflareWARP",
		"ppp0",
		"ipsec0",
		"moz0",
		"feth2233",
		"nebula1",
	])("prefers Wi-Fi over the VPN adapter %s", (vpnAdapter) => {
		stubInterfaces({
			[vpnAdapter]: ["10.8.0.2"],
			"Wi-Fi": ["192.168.1.20"],
		});

		expect(getLocalIP()).toBe("192.168.1.20");
	});

	it.each<[string, Interfaces, string]>([
		[
			"Linux with Docker listed first",
			{ lo: ["127.0.0.1"], docker0: ["172.17.0.1"], eth0: ["192.168.1.20"] },
			"192.168.1.20",
		],
		[
			"Linux with a libvirt bridge listed first",
			{ virbr0: ["192.168.122.1"], wlp2s0: ["10.0.0.5"] },
			"10.0.0.5",
		],
		[
			"Windows with WSL's virtual switch listed first",
			{
				"vEthernet (WSL)": ["172.29.16.1"],
				"Wi-Fi": ["192.168.0.12"],
			},
			"192.168.0.12",
		],
		[
			"Windows with VirtualBox and VMware adapters listed first",
			{
				"VirtualBox Host-Only Network": ["192.168.56.1"],
				"VMware Network Adapter VMnet8": ["192.168.150.1"],
				Ethernet: ["192.168.1.40"],
			},
			"192.168.1.40",
		],
		[
			"macOS with a VPN tunnel and an internet sharing bridge listed first",
			{ utun3: ["10.8.0.2"], bridge100: ["192.168.2.1"], en0: ["192.168.1.9"] },
			"192.168.1.9",
		],
		[
			"Linux with an Incus bridge listed before a USB Ethernet adapter",
			{ incusbr0: ["10.73.141.1"], enx00e04c680001: ["192.168.1.50"] },
			"192.168.1.50",
		],
		[
			"Linux with Multipass bridges listed first",
			{
				mpqemubr0: ["10.236.4.1"],
				mpbr0: ["10.98.200.1"],
				wlp0s20f3: ["192.168.1.50"],
			},
			"192.168.1.50",
		],
		[
			"Linux with Waydroid's bridge listed first",
			{ waydroid0: ["192.168.240.1"], wlan0: ["192.168.1.50"] },
			"192.168.1.50",
		],
		[
			"macOS with Parallels adapters listed before a dock's Ethernet",
			{ vnic0: ["10.211.55.2"], vnic1: ["10.37.129.2"], en7: ["192.168.1.50"] },
			"192.168.1.50",
		],
		[
			"Linux with MicroK8s's Calico tunnel listed first",
			{ "vxlan.calico": ["10.1.254.64"], wlp0s20f3: ["192.168.1.50"] },
			"192.168.1.50",
		],
		[
			"Linux with Kubernetes service and Cilium addresses listed first",
			{
				"kube-ipvs0": ["10.96.0.1", "10.96.0.10"],
				cilium_host: ["10.0.0.155"],
				weave: ["10.32.0.1"],
				eth0: ["192.168.1.50"],
			},
			"192.168.1.50",
		],
		[
			"a mesh VPN listed before Wi-Fi",
			{ tailscale0: ["100.104.0.8"], wlan0: ["192.168.1.198"] },
			"192.168.1.198",
		],
		[
			"a self-assigned address listed before a real one",
			{ en1: ["169.254.10.2"], en0: ["192.168.1.9"] },
			"192.168.1.9",
		],
		[
			"a public address on a real adapter ahead of a virtual one",
			{ docker0: ["172.17.0.1"], eth0: ["203.0.113.5"] },
			"203.0.113.5",
		],
		[
			"only a VPN, since it may be how listeners reach this machine",
			{ lo: ["127.0.0.1"], tailscale0: ["100.104.0.8"] },
			"100.104.0.8",
		],
		["nothing but loopback", { lo: ["127.0.0.1", "::1"] }, "localhost"],
	])("picks the address listeners can reach: %s", (_, interfaces, expected) => {
		stubInterfaces(interfaces);

		expect(getLocalIP()).toBe(expected);
	});
});
