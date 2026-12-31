import os from "node:os";

// The first adapter the OS lists is often not the network listeners are on:
// Docker, WSL, hypervisors and VPNs commonly come first, and a QR code pointing
// at one of them just fails to connect on every phone.
const VIRTUAL_INTERFACE =
	/^(docker|br-|bridge|veth|virbr|vmnet|vboxnet|vethernet|utun|tun|tap|wg|tailscale|zt|lxc|lxd|incusbr|mpqemubr|mpbr|waydroid|vnic|podman|cni|flannel|vxlan|kube-ipvs|cilium|weave|cscotun|gpd|ppp|ipsec|moz|cloudflarewarp|feth|nebula)|virtualbox|vmware|hyper-v|wsl|vpn|zerotier|nordlynx|proton|mullvad|wintun|wireguard/i;
const PRIVATE_ADDRESS = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
const LINK_LOCAL_ADDRESS = /^169\.254\./;

function reachabilityRank(interfaceName: string, address: string): number {
	if (LINK_LOCAL_ADDRESS.test(address)) return 3;
	if (VIRTUAL_INTERFACE.test(interfaceName)) return 2;
	return PRIVATE_ADDRESS.test(address) ? 0 : 1;
}

export function getLocalIP() {
	const interfaces = os.networkInterfaces();
	let best = "localhost";
	let bestRank = Number.POSITIVE_INFINITY;
	for (const name of Object.keys(interfaces)) {
		for (const iface of interfaces[name] || []) {
			if (iface.family !== "IPv4" || iface.internal) continue;
			const rank = reachabilityRank(name, iface.address);
			if (rank < bestRank) {
				best = iface.address;
				bestRank = rank;
			}
		}
	}
	return best;
}
