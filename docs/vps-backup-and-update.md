# VPS backup and update runbook

This runbook is for the Spaceship VPS reported as running PostgreSQL 16 in `link-platform-postgres-1`, with the project under `/opt/link-platform`. Verify these details on the server before using it. The local tenant JSON export is not a database backup.

## Before the maintenance window

1. Record the currently deployed Git revision (`git -C /opt/link-platform rev-parse HEAD`), the deployed Compose file, image versions, and the location of the production environment file. Preserve the existing image or a way to rebuild it from that revision. Protect the environment file and any required Caddy data separately; these may contain secrets.
2. Confirm the database used by the running app is the database that will be dumped. Print only non-secret host and database names:

   ```bash
   docker exec link-platform-app-1 node -e 'const u=new URL(process.env.DATABASE_URL); console.log("App database host:",u.hostname,"database:",decodeURIComponent(u.pathname.slice(1)))'
   docker exec link-platform-postgres-1 sh -c 'printf "Postgres database: %s\n" "$POSTGRES_DB"'
   ```

   Confirm that the app host points to the reported PostgreSQL service and that the database names agree. Stop and investigate any mismatch; do not paste credentials or environment files into chat.
3. Estimate available disk space for the dump and a separate restore, secure off-server storage, and the maintenance window. Test restore and rollback on an isolated copy before changing production. The prior local migration test does not prove that this procedure has been rehearsed on the live VPS.
4. Decide how to handle queued analytics and any changes after the backup. The worker processes Redis events and may deliver Discord webhooks. A PostgreSQL dump does not include events still in Redis, nor data written after the dump. Arrange a maintenance window and verify the queue is drained or separately preserved before the final backup. Do not connect staging to production Redis or webhooks.

## Create the final database backup

The commands below dump the container's `POSTGRES_DB`; use them only after confirming it is the app's database. Run from the VPS terminal, with permissions to access Docker:

```bash
cd /opt/link-platform
umask 077
mkdir -p backups
backup=$(mktemp /opt/link-platform/backups/link-platform-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX.dump)
if docker exec link-platform-postgres-1 sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup"; then
  if docker exec -i link-platform-postgres-1 pg_restore -l < "$backup" > /dev/null; then
    ls -lh "$backup"
    sha256sum "$backup"
    echo "Archive is readable: $backup"
  else
    echo "Archive verification failed; do not use this file for rollout." >&2
  fi
else
  echo "Backup failed; the file may be incomplete. Do not proceed." >&2
fi
```

An archive listing does not prove the backup can be restored. Transfer it securely, compare checksums, and restore it to a separate database to validate it. Store a protected off-server copy and keep the original unchanged. PostgreSQL roles and other databases are not included in this single-database dump; document and back up any separately required roles or services. Do not commit backups, credentials, or production data to Git.

## Coordinated application update

Use the [production deployment instructions](production-deploy.md#updating-to-multiple-domains-per-tenant) only after the fresh backup and a tested rollback plan are ready. The repository specifies stopping the app and worker, building the new images, running `prisma migrate deploy`, and bringing services back up after the migration succeeds. Confirm the actual deployed Compose configuration matches the repository first. Never run the account seed during an update.

After migration, verify sign-in, tenant access, existing public links and aliases, domain assignments, expiry dates, shared-domain isolation, admin operations, and worker behavior. Watch service and migration logs without exposing secrets or visitor data. Check Redis connectivity and queue processing after services return.

## Rollback boundary

Keep the pre-update backup and the previous application revision. The old version reads legacy single-domain columns, which are not updated by the new multi-domain assignment UI. Once new assignments are edited, starting the old app against the new database can give incorrect access.

A rollback to the old version requires stopping the app and worker, restoring the verified pre-update backup into an isolated database, validating it, and then coordinating a database cutover to the previous application revision. This restores data to the backup's point in time: changes made afterward must be reconciled or will be lost. Document and test the exact cutover and recovery commands for the actual VPS before the production update. Do not use destructive restore commands against the live volume as an improvised rollback.
