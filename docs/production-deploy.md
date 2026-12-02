# Production Deployment

This project is prepared for a single VPS using Docker Compose:

- Next.js app on port `3000` inside Docker
- PostgreSQL 16 in Docker
- Caddy on public ports `80` and `443`
- On-demand TLS for every allowed tenant domain
- Worker container for link auto-rotation, analytics flushing, and expired alias cleanup

## 1. VPS Requirements

Use Ubuntu 22.04+ or Debian 12+ with:

```bash
docker --version
docker compose version
```

Open firewall ports:

```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

## 2. Upload Project

From your local machine, upload the project to the VPS:

```bash
scp -r ./SAND user@YOUR_SERVER_IP:/opt/link-platform
```

Or clone/pull from Git on the VPS.

## 3. Production Environment

On the VPS:

```bash
cd /opt/link-platform
cp deploy/env.production.example .env.production
nano .env.production
```

Set:

- `APP_DOMAIN` and `NEXT_PUBLIC_APP_DOMAIN` to your platform domain, for example `yourplatform.com`
- `NEXTAUTH_URL` to `https://yourplatform.com`
- `PUBLIC_SERVER_IP` to the VPS public IP
- `INTERNAL_APP_ORIGIN` to `http://app:3000` for Docker Compose
- `CADDY_ADMIN_EMAIL` to your admin email
- strong secrets for `NEXTAUTH_SECRET`, `INTERNAL_API_SECRET`, and `POSTGRES_PASSWORD`
- real Upstash REST URL/token

Make sure `DATABASE_URL` uses the same Postgres username/password as the other Postgres values.

## 4. DNS

For the platform dashboard domain:

```text
yourplatform.com  A  YOUR_SERVER_IP
```

For each tenant root domain:

```text
rectfairways.com  A  YOUR_SERVER_IP
```

For each tenant subdomain:

```text
go.rectfairways.com  CNAME  yourplatform.com
```

Then add the domain in the Admin Domain Pool and click `Check DNS`.

## 5. Start Production

On the VPS:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

If you keep the env file somewhere else, set `APP_ENV_FILE` to that path before running Compose.

Seed the first accounts:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm app npm run db:seed
```

Check logs:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production logs -f app worker caddy
```

## 6. Verify

Open:

```text
https://yourplatform.com/admin/login
https://yourplatform.com/login
https://yourplatform.com/api/health
```

Then:

1. Add `rectfairways.com` in Domain Pool.
2. Click `Check DNS`.
3. Assign it to a tenant.
4. Create or regenerate a prefix.
5. Open `https://rectfairways.com/prefix/index.html`.

If Caddy accepts the domain and the app finds the link, the assigned preset `index.html` renders.

The `worker` service calls `/api/internal/worker` every minute using `INTERNAL_API_SECRET`. It rotates tenant links that are due, flushes queued analytics into PostgreSQL, sends queued form submissions to tenant Discord webhooks, and removes expired old-prefix aliases.

## Updating to multiple domains per tenant

The migration creates `TenantDomainAssignment` and copies each existing tenant's assigned domain and expiry. The original columns remain for recovery, but new assignment changes do not stay synchronized with them. **An older app cannot safely read multi-domain changes.** Do not roll back to the old app after editing assignments without first restoring the pre-upgrade database backup and reconciling any changes made since it was taken.

Before updating production, test the migration and rollback procedure on a restored copy of the database. Back up the production database and verify that the backup can be restored; do not run the seed script during an upgrade. Arrange a maintenance window and stop the app and worker before migration, so old and new versions cannot change assignments concurrently. For this repository's Compose deployment, after pulling the new code:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production stop app worker
docker compose -f docker-compose.prod.yml --env-file .env.production build app migrate worker
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm migrate
docker compose -f docker-compose.prod.yml --env-file .env.production up -d app worker caddy
```

Check the migration command's exit status and logs before starting the app. If it fails, leave the app and worker stopped and investigate; do not force-mark the migration as applied. After startup, check tenant access and existing public links, including aliases and shared domains. These commands do not perform a backup, and Git push alone does not deploy the VPS.

## Admin security and domain monitoring

The security migrations add database-backed login throttling and revocable administrator sessions. Admin sessions created before this update are invalidated and administrators must sign in again. New admin sessions expire after 12 hours. Existing authenticator users can generate recovery codes from the Security page after reauthenticating with their password and current authenticator code; replacing codes invalidates the old set.

The worker checks batches of domains at roughly six-hour intervals and records DNS state transitions as in-app alerts. The worker must be running for scheduled checks; manual checks are also saved. Alert delivery is in the admin console only, not email or Discord. TLS checks connect to the configured matching public platform IP and may report unavailable for CNAME-only configurations without a matching `PUBLIC_SERVER_IP` or `PUBLIC_SERVER_IPV6`. A DNS pass and a TLS pass are separate checks.

Domain health compares public DNS answers observed by the app container against `PUBLIC_SERVER_IP`, `PUBLIC_SERVER_IPV6`, and `PLATFORM_CNAME_TARGET`. Verify these are the actual intended targets for this server; a CDN or DNS proxy can return different IPs. Resolver failures are reported as incomplete checks rather than proof that a domain is down. A matching DNS result does not establish that a specific tenant link works: verify the domain status, the tenant's domain assignment and expiry, the link status and expiry, and the requested slug separately. Manual scans also check HTTPS when the target IP is verified. Scheduled checks require the worker to be running.

When all returned addresses are in Cloudflare's published proxy ranges, the console reports a Cloudflare proxy and tests its public HTTPS endpoint. This does not verify the origin configured in Cloudflare or prove that a particular tenant link works. The list of proxy ranges is a snapshot and must be updated if Cloudflare changes its published ranges.
