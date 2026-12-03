# Tailnet deployment

The workbench is published to the tailnet at
`https://boydscomp.tail20a090.ts.net:8443` (tailnet only). The published copy is the
**built app**, not the Vite dev server.

## Shape

- `raven-workbench.service` (a `systemd --user` unit) runs `scripts/serve-dist.mjs` on
  `127.0.0.1:4173`, supervised with `Restart=always`.
- `tailscale serve --https=8443` proxies the MagicDNS URL to that port.
- `npm run dev` stays on 5173 and is **not** published. The service never holds 5173.
- `GET /health` reports the build hash, start time, uptime, and whether the default pack
  folder (`~/Downloads/baldur`, overridable with `RAVEN_PACK_DIR`) holds the four expected
  CSV files. That is a filename check (`pack.checked: "filenames"`); the app still validates
  the headers on import. `status` and `ready` are ok/true only when the build is servable and
  those CSVs are present; HTTP 200 means the server itself is up. It does not serve pack
  bytes. The pack still loads through the browser's folder picker.

The mapping is stored by tailscaled and the unit is enabled with `Linger=yes` for this
account, so both are configured to come back after a reboot. That specific reboot has not
been exercised in this pass. Check with `loginctl show-user "$USER" -p Linger` (expect
`Linger=yes`).

The other mappings on this node (443 → 3011, 8600 → 8601, 11434) are not touched by this
deployment.

## Install or reinstall the unit

From the repo:

```sh
install -Dm644 deploy/raven-workbench.service ~/.config/systemd/user/raven-workbench.service
systemctl --user daemon-reload
systemctl --user enable --now raven-workbench
```

`%h` in the unit expands to this account's home, so the same file works for a checkout at
`~/raven-workbench`. If the checkout moves, update `WorkingDirectory` and `ExecStart`.

## Deploy a new build

Run this from the repo: `npm` reads `package.json` from the current directory, not from
where the service lives.

```sh
cd ~/raven-workbench
npm run build && systemctl --user restart raven-workbench
curl -sS https://boydscomp.tail20a090.ts.net:8443/health
```

The build hash is a SHA-256 of `dist/index.html`, read at service start, so a restart is
part of the deploy. The hash changes when the HTML (and therefore the hashed asset names)
changes. A rebuild without a restart serves the new files from disk but leaves the reported
hash stale; restart to make `/health` match what is being served.

## Status and logs

```sh
systemctl --user status raven-workbench --no-pager
journalctl --user -u raven-workbench -n 50 --no-pager
ss -ltnp | grep 4173
tailscale serve status
curl -sS http://127.0.0.1:4173/health
```

`Restart=always` is verified: killing the server process makes systemd start it again
within a couple of seconds, and `/health` comes back. The unit also allows five restarts in
a minute before it stops trying.

## If the tailnet URL returns 502

Check in this order; each step separates a different failure:

1. `systemctl --user is-active raven-workbench` — is the service up?
2. `journalctl --user -u raven-workbench -n 50 --no-pager` — what did it say when it last
   exited? The server prints its build hash and its paths on startup.
3. `curl -sS http://127.0.0.1:4173/health` — does the loopback server answer?
4. `ss -ltnp | grep 4173` — is anything listening? A busy port is a startup failure.
5. `tailscale serve status` — does 8443 still point at 4173? If the mapping is gone:
   `tailscale serve --bg --https=8443 http://127.0.0.1:4173`.
6. `tailscale status | grep boydscomp` — is the node itself online?

If the service hit its start limit (five restarts in a minute):

```sh
systemctl --user reset-failed raven-workbench
systemctl --user start raven-workbench
```

A missing `dist/index.html` does not crash the server: `/health` returns 503 with
`"status": "degraded"`, and every app route returns 503 until `npm run build` runs. Restart
after building.

## Stop or revoke

```sh
systemctl --user disable --now raven-workbench   # stop the server; 8443 then returns 502
tailscale serve --https=8443 off                 # take the URL offline too
```

Run both to take the URL offline: stopping only the service leaves 8443 pointing at a dead
port and returns 502. `tailscale serve reset` removes every mapping on the node, including
443, 8600 and 11434; do not use it for this.

## Certificate

Tailscale issues and renews the Let's Encrypt certificate for
`boydscomp.tail20a090.ts.net`; the URL is served with a valid certificate while the 8443
mapping exists. If HTTPS fails, check `tailscale serve status` and
`tailscale cert boydscomp.tail20a090.ts.net`; do not add a local certificate.

## Security notes

- The listener is `127.0.0.1:4173`; only tailscaled can reach it. Do not bind `0.0.0.0`.
- The mapping is tailnet-only. Funnel is off; keep it off.
- Scope 8443 to your own devices with a Tailscale ACL if the tailnet ever grows beyond
  your machines.
- The server serves `dist/` and `/health` only. It refuses raw and encoded traversal,
  refuses symlinks that leave `dist/`, and serves no reference data or directory listing.
- `/health` exposes a build hash, uptime, and the names of missing pack files. It does not
  expose the pack path or any record.

## Why not the dev server

The dev server exposes Vite's module graph and HMR socket, holds 5173, and dies with the
terminal. The published copy is a static build behind a supervised process; development
and publication no longer share a port.

`npm run preview` also defaults to 4173 and exits with "Port 4173 is already in use" while
the service holds it. Use `npm run preview -- --port 4174`; that preview is not the
published URL.
