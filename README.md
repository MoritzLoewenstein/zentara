# Zentara: control with clarity

Zentara is a simple and intuitive dashboard for your applications and bookmarks. It is designed to be easy to use, understand, and edit, while looking good.
It does not seek to offer a lot of features, but rather to offer a few features that are well thought out and work well together. Self-hosted, open-source, and privacy-focused.

## features

There are essentially two types of elements in your dashboard: applications and bookmarks.
Applications consist of an icon (optional), a title, and a link, while bookmarks stay simple with just a title and a link. These two types of elements can be organized in groups, see for yourself:

![zentara dashboard](./docs/assets/home.png)

## edit mode

Use edit mode to add, edit or delete groups, applications and bookmarks. Use absolute HTTP or HTTPS links, including a port if needed. Save applies your draft. Cancel discards it. If a save fails, you can retry without re-entering your changes.

![zentara dashboard in edit mode](./docs/assets/home_editmode.png)

## settings

There is a minimal settings page with self-explanatory options.

![zentara settings](./docs/assets/home_settings.png)

## installation

Run one Zentara process per SQLite database. Each process starts its own background worker. For a public domain, terminate HTTPS at a reverse proxy and forward to Zentara on port 3000. Set `ORIGIN` to the exact external origin, including the scheme and any nonstandard port, without a trailing slash or path. Complete first-user registration before opening the site to others.

Activities and integration status use SvelteKit live queries. Let the proxy stream `text/event-stream` responses without buffering (for nginx, `proxy_buffering off;`). The worker notifies open views in the same process after committing changes.

### docker

Use the `-d` flag to run the container in the background.

```bash
docker run --name zentara -p 127.0.0.1:3000:3000 -v zentara_data:/app/data \
  -e ORIGIN="https://zentara.example.org" ghcr.io/moritzloewenstein/zentara:latest
# Listening on http://0.0.0.0:3000
```

### docker compose

Copy `docker-compose.yml` and set `ORIGIN` and `PORT` in your environment or `.env`. Compose keeps the database in a named volume. Reuse the same project name when upgrading. Use `-d` to run in the background.

```bash
ORIGIN=https://zentara.example.org PORT=3000 docker compose up
# Listening on http://0.0.0.0:3000
```

### building and running with node

Use the Node.js and pnpm versions declared in `package.json` (`engines.node` and
`devEngines.packageManager.version`). `.agents/setup` installs them and the locked dependencies.

```bash
export ORIGIN="https://zentara.example.org"
pnpm install --frozen-lockfile
pnpm prisma:generate
pnpm build
pnpm start:prod
# Listening on http://0.0.0.0:3000
```

For a source Docker build, run `docker compose build`. The base images are pinned in `Dockerfile`; keep their Node version in sync with `package.json`.

TypeScript stays on stable 6.x: TypeScript 7 is outside the supported peer ranges of
`svelte-check` and `typescript-eslint`. Prisma stays on stable 7.x because the registry's
`latest` tag currently points to an 8.x release candidate. No prerelease is required.

## optional activity imports

The dashboard works without provider credentials. To enable a provider, register its application, set the corresponding environment variables at runtime and restart Zentara. Keep client secrets private.

| Provider   | Variables                                        | Callback relative to `ORIGIN` |
| ---------- | ------------------------------------------------ | ----------------------------- |
| Strava     | `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`       | `/oauth/strava/callback`      |
| Polar Flow | `POLARFLOW_CLIENT_ID`, `POLARFLOW_CLIENT_SECRET` | `/oauth/polarflow/callback`   |

Strava also needs to reach `/api/webhook/strava` over HTTPS. Production polls Polar every five minutes. In Settings → integrations, connect your account and check history imports and automatic syncs separately. Open Activities to see the latest 50 entries. Scroll down to load more.

Polar history imports scan 90-day windows back to one day before account creation, no earlier than January 2013. If the profile lacks a usable creation date, Zentara starts at that January 2013 cutoff. Older migrated workouts may fall outside the range. The counter shows the current window and total windows, including empty ones. Scheduled updates check only the last seven days.

After each Polar sync, Zentara checks up to five training days for GPS routes, including older imports. Polar allows only one day per request with routes enabled. **Settings → integrations → GPS routes** shows how many activities have been checked, how many have routes and how many need another attempt. A workout returned without a usable track counts as checked. If Polar omits a workout, Zentara retries it automatically, spacing attempts a day apart after three misses. For older imports with only UTC timestamps, it also checks the adjacent local dates.

Single-exercise sessions with GPS show a simplified route. Paired activities use Strava's route when available and Polar's otherwise. The browser requests street tiles for visible routes from `tiles.ynv.rs`, which receives the approximate map area.

Disconnecting stops future syncs but keeps imported activities and route data. To remove local copies, use **delete activities** for that provider. This does not delete the original workouts. Disconnect first if you also want to stop new imports.

## backup and restore

In Settings → admin, download the SQLite backup. It includes **all users**, private routes, account data and provider credentials. Keep it in encrypted storage outside the server. Take a fresh backup before upgrading. Never copy just the live `db.sqlite` file: recent writes may still be in its WAL file.

1. Stop Zentara. Keep the original data directory or volume intact. Restore into an empty directory or new volume, never alongside existing `-wal` or `-shm` files.
2. Copy the download as `db.sqlite` into the new data directory. For standalone Docker, the commands below use a new named volume and a backup named `backup.sqlite` in the current directory. For Compose, mount the new volume at `/app/data` instead of the previous one. For Node, point `DATABASE_URL` at the new file using `file:/absolute/path/db.sqlite`.
3. Start the same version with the same `ORIGIN` and provider configuration. Startup runs migrations. Verify sign-in, saved links, settings and activity counts. If setup appears unexpectedly or data is missing, stop the new instance and switch back to the untouched original volume and version.

```bash
docker volume create zentara_restore
docker run --rm -v zentara_restore:/restore -v "$PWD/backup.sqlite:/backup.sqlite:ro" \
  node:26.14.0-bookworm-slim sh -c 'test -z "$(ls -A /restore)" && cp /backup.sqlite /restore/db.sqlite'
# Start the container as above with -v zentara_restore:/app/data and a new container name.
```

## security

When I went looking for a sleek server dashboard, missing login systems in other dashboards were a big reason for starting Zentara. I am not a security expert, but I tried to follow best practices and keep the code as simple as possible. If you find a vulnerability, please report it to me as soon as possible. Here are some of the security features of Zentara:

- **first user**: When you start Zentara for the first time, you will be asked to create a user. This user will be the only user with admin rights, and the only user who can create invite links for new users on the same instance (each user has their own dashboard). There is currently no way to create a new admin user, or promote an invited user to admin.
- **password hashing**: Zentara uses the argon2 algorithm to hash passwords. This is a widely used and secure algorithm.
- **session expiry**: You are signed out after 24 hours of inactivity or 14 days since sign-in, whichever comes first.
- **recovery codes**: Zentara offers the possibility to use recovery codes. These codes can be used to set a new password when you have lost your access. They can only be used once. Recovery codes can be regenerated at any time, but only if you have access (re-authentication). You can check how many recovery codes you have left at any time.
- **invite links**: Zentara offers the possibility to generate invite links for new users. New users will have their own dashboard, they can not watch your dashboard! You can see the open invites at any time. Invite links will expire after 14 days and can only be used once to create an account with the email that they were created for.

## architecture

Zentara uses SvelteKit, Prisma and SQLite. The root page shows the account screens or dashboard. `+error.svelte` handles actual errors. Account forms use page actions. Dashboard saves and binary backups use HTTP endpoints. Activity reads and provider controls use SvelteKit remote functions. A single worker processes queued imports in the same process.

## contributions

Zentara's core intent is to stay simple and focused. If you have an idea for a new feature, please open an issue first to discuss it. If you want to contribute a bugfix, please fork the repository and open a pull request. I will review it as soon as possible (which might not be very soon, but I will try my best). The underlying philosophy can be seen in the following decisions i made:

- Zentara only uses SQLite as a database. This is a simple and lightweight database that is easy to use and understand. It is not as powerful as other databases, but it is more than enough for Zentara.
- Zentara does not send emails. For user management, Zentara uses invite links and recovery codes. This is a simple and secure way to avoid emails. If you create an invite link, you will have to send it to the new user yourself. If you lose your password, you can use a recovery code to set a new one.
- Zentara does not offer user defined styles. The design is simple and clear, and I intend to keep it that way. If you want to change the design, you will have to fork the repository and change the code yourself.
- Zentara does not offer much beyond a simple greeting and the dashboard. If you want to add more features, you will have to fork the repository and change the code yourself.
- The core dashboard needs only the public `ORIGIN` and persistent storage. Fitness integrations are optional.
