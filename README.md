# Browserless MCP

A small Streamable HTTP MCP bridge for one private Chromium browser. The compose
file runs the official Browserless Chromium image; the bridge does not install a
browser. Its CDP connection stays on the compose network.

## Coolify (Tailscale only)

1. Create an application from this repository with the **Docker Compose** build
   pack and `docker-compose.yaml`. Leave **Raw Compose Deployment** off so Coolify
   processes generated variables. Do not assign a public Coolify domain or
   publish any Browserless ports.
2. Coolify generates and stores two separate 64-character secrets under the
   application's **Environment Variables**: `SERVICE_PASSWORD_64_BROWSERLESS`
   (shared internally by both services) and `SERVICE_PASSWORD_64_MCP` (the
   Bearer token for Fio). Keep them available at runtime; they aren't needed
   for the image build. Optionally set `LOGIN_VAULT` below. Leave `CONCURRENT`
   at its default of `1` for one bridge.
3. Under **Domains**, add your existing private tailnet hostname to the
   `browser-mcp` service, for example `https://browser-mcp.example.com:8080`.
   In [Coolify's domain setting](https://coolify.io/docs/knowledge-base/docker/compose),
   `:8080` tells the proxy which **container** port to use. Clients connect
   over HTTPS on 443; neither service publishes a host port.
4. Deploy only with proxy ingress for this hostname restricted to your tailnet.
   Use a tailnet-only proxy or enforce that restriction at your ingress if
   the proxy also serves public apps. Private DNS alone does not block public
   requests. Verify the domain is unreachable from outside the tailnet.

## Login vault

Set `LOGIN_VAULT` to a JSON object or its base64-encoded form. Keys are site
names used in `fill_login`. In Coolify, enable **Is Literal** and prefer base64
to avoid quoting or interpolation issues when passwords contain special
characters. Encode your UTF-8 JSON file as one line:

```sh
base64 < /path/to/login-vault.json | tr -d '\r\n'
```

Paste the result as the value of `LOGIN_VAULT`. Base64 is not encryption:
protect both forms and don't commit either. A single pair of surrounding
quotes is accepted. Startup errors identify invalid JSON, invalid decoded
base64 JSON, or a schema problem (for example, `entry #1.domains[0]` requires
a hostname, not a URL). They never print the configuration or its values.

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

Run `fio setup mcp` and register a Streamable HTTP server with the private
Coolify URL ending in `/mcp` (for example, `https://browser-mcp.example.com/mcp`,
without the `:8080` suffix from Coolify's domain setting).
Set its `Authorization` header to `Bearer <value of SERVICE_PASSWORD_64_MCP>`
using the value in Coolify's **Environment Variables**. Add the URL's hostname to
Fio's `mcp_private_hosts` and make sure the Fio host is on the tailnet with
permission to reach it.

## Local checks

With Node.js 24 and Docker: `npm ci`, `npm test`, `npm run build`, and
`docker build .`. To run the stack outside Coolify, export
`SERVICE_PASSWORD_64_BROWSERLESS` and `SERVICE_PASSWORD_64_MCP` (or set them in an
untracked `.env` file) using distinct random values, e.g. run `openssl rand -hex 32`
once for each. To reach the bridge from your machine, publish a loopback port
explicitly for that local run:

```sh
docker compose run --build --rm -p 127.0.0.1:18080:8080 browser-mcp
```

Connect to `http://127.0.0.1:18080/mcp`. Compose can build without these
variables, but the bridge refuses to start without both tokens.
