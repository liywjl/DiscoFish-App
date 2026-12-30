# Security

Please report vulnerabilities privately. Do not open a public issue.

## Reporting

Use [GitHub private vulnerability reporting](https://github.com/liywjl/DiscoFish-App/security/advisories/new).
If that is unavailable, email hello@discofishapp.com with "Security" in the subject.

Include the affected component and version, operating system, steps to reproduce
and the impact you observed. Use redacted examples rather than live credentials.
Please allow time for a fix before disclosing publicly.

## Scope

- Desktop host: the local HTTP/WebSocket server, host control API and
  authorization, peer-to-peer pairing and tunnels, the CLI/MCP controls and the
  update mechanism.
- Mobile app: the listener app, its loopback bridge and WebView.
- discofishapp.com: downloads and the update check.
