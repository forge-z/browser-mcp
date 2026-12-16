# Browserless MCP

A small Streamable HTTP MCP bridge for one private Chromium browser. The compose
file runs the official Browserless Chromium image; the bridge does not install a
browser. Its CDP connection stays on the compose network.

## Coolify (Tailscale only)

1. Create a **Docker Compose** resource using this repository and
   `docker-compose.yaml`. Do not assign a public Coolify domain or publish any
   Browserless ports.
2. In the resource environment, set distinct random values for `TOKEN`
   (Browserless) and `MCP_AUTH_TOKEN` (the MCP client). Optionally set
   `LOGIN_VAULT` below. Leave `CONCURRENT` at its default of `1` for one bridge.
3. Deploy. The bridge port is host-loopback only by default. On the Coolify
   host, use [Tailscale Serve](https://tailscale.com/kb/1242/tailscale-serve)
   to proxy to `http://127.0.0.1:8080` (for a free Serve port, e.g.
   `tailscale serve --bg --https=8443 http://127.0.0.1:8080`). Do not use
   Funnel. Restrict access to the intended clients in your tailnet policy. If
   the host port is occupied, set `MCP_PORT` and use that port in Serve.

## Login vault

Set `LOGIN_VAULT` to a single-line JSON object in the bridge's environment. Keys
are site names used in `fill_login`. Set it as a literal in Coolify so special
characters in passwords are preserved. Don't commit it.

```json
{"portal":{"domains":["login.example.com"],"username":"my-user","password":"my-password","totpSecret":"JBSWY3DPEHPK3PXP"}}
```

`domains` lists exact hostnames (include each subdomain separately). Use HTTPS
for real logins. Omit `totpSecret` for accounts without TOTP; when present, supply
the Base32 shared key for six-digit, 30-second SHA-1 TOTP.
`fill_login` takes `site`, CSS `usernameSelector`, CSS `passwordSelector`, and
optionally CSS `totpSelector`. It fills main-frame inputs only, checks the domain
before filling, and does not submit. Use `click` to submit when appropriate.

The other tools are `navigate`, `click`, `type`, `snapshot` (current URL and
visible text), and `screenshot` (PNG). Snapshots redact known vault values and
generated TOTP codes; screenshots are disabled after credentials may have been
filled, until Browserless reconnects with a fresh browser context. All authorized
clients share the same browser state. Treat the token and every client with it
as trusted, and don't use the bridge as a multi-tenant browser.

## Connect from Fio

Run `fio setup mcp` and register a Streamable HTTP server with the private Serve
URL ending in `/mcp` (for example, `https://your-host.your-tailnet.ts.net:8443/mcp`).
Set its `Authorization` header to `Bearer <MCP_AUTH_TOKEN>`. Add the URL's
hostname to Fio's `mcp_private_hosts` and make sure the Fio host is on the
tailnet with permission to reach it.

## Local checks

With Node.js 24 and Docker: `npm ci`, `npm test`, `npm run build`, and
`docker build .`. To run the stack locally, set the two tokens and run
`docker compose up --build`.
