# AFTER database backup and restore

## What is persisted

Production uses Supabase Postgres as the source of truth for project documents, graph snapshots, encrypted GitHub tokens, OAuth states, webhook deduplication, analysis job records, and distributed worker leases.

The analysis queue is Supabase Queues / PGMQ. The public `after_analysis_jobs` table stores the durable job payload and state. PGMQ's internal extension schema is not part of the Supabase CLI logical dump; after a restore, the worker can recreate missing queue messages from queued project/job records.

## Supabase Free plan and off-site backups

Supabase documents that daily managed backups are automatic on Pro, Team, and Enterprise. Free projects should export their data regularly and maintain an off-site copy. See the [Supabase backup guide](https://supabase.com/docs/guides/platform/backups).

The repository includes a scheduled GitHub Actions workflow at `.github/workflows/supabase-backup.yml`. It creates three Supabase CLI exports (roles, schema, and data), packages them with a manifest and SHA-256 checksum, then uploads the archive to a private S3 bucket with server-side AES-256 encryption.

**The workflow is not active until the following GitHub repository Actions secrets are configured:**

| Secret | Purpose |
| --- | --- |
| `AFTER_SUPABASE_DB_URL` | Supabase database connection string from Dashboard → Connect (session pooler is the usual choice) |
| `AFTER_BACKUP_AWS_ACCESS_KEY_ID` | IAM access key restricted to the backup bucket/prefix |
| `AFTER_BACKUP_AWS_SECRET_ACCESS_KEY` | Matching IAM secret |
| `AFTER_BACKUP_AWS_REGION` | Region containing the S3 bucket |
| `AFTER_BACKUP_S3_BUCKET` | Private bucket name |

The job runs daily at 06:15 UTC and can also be started manually from GitHub Actions. Until these secrets and the bucket are configured, **no off-site backup is being produced**.

### S3 bucket hardening

Create the bucket in an AWS account controlled by the project owner. Keep S3 Block Public Access enabled, turn on bucket versioning, and configure a lifecycle rule for a retention period appropriate to the project (for example, 30–90 days). Restrict the IAM principal to the backup prefix and the minimum required upload/read permissions. The workflow never deletes prior backup objects.

The archive includes private application data and encrypted GitHub token ciphertext. Keep the bucket private. Preserve `GITHUB_TOKEN_ENCRYPTION_KEY` separately in a secrets manager: the encrypted GitHub token records cannot be decrypted without that key. Never put the key in the backup archive or repository.

## What's included and what's not

The Supabase CLI is used rather than raw `pg_dump` because its dump command filters Supabase-managed and extension-owned schemas.

Included:
- AFTER's `public` tables, functions, indexes, RLS settings, and application data.
- Project JSON documents, graph snapshots, queued job payloads, encrypted GitHub token records, OAuth state, and deletion tombstones.
- Database roles emitted by `supabase db dump --role-only`.

Not included in this logical export:
- Supabase-managed Auth schema and user identities.
- Supabase Storage object bytes.
- PGMQ's internal queue tables. Queued jobs are reconstructed from AFTER's public job/project records when the worker restarts.
- Supabase project settings, Auth provider settings, Edge Function secrets, and other platform configuration.

The `delete-account` Edge Function source is versioned at `supabase/functions/delete-account/index.ts`. Deploy it again to a replacement project with the Supabase CLI after configuring that project's secrets.

A replacement Supabase project must recreate or otherwise restore its Auth identities before restoring AFTER rows with `owner_id` foreign keys. The logical dump is not a substitute for a full managed Supabase Auth backup. Storage objects, if the application starts using Storage, need a separate object-level backup.

## Restore procedure

1. Create a recovery Supabase project on the same major PostgreSQL version (the current project uses PostgreSQL 17).
2. Configure its Auth provider and project settings. Recreate/restore the Auth users first so existing UUID foreign keys remain valid.
3. Install the required extension and queue by applying the checked-in migrations. Do not run a destructive linked database reset against production.
4. Download and verify the archive from S3:
   ```sh
   sha256sum -c after-postgres-*.tar.gz.sha256
   tar -xzf after-postgres-*.tar.gz
   ```
5. Review the generated SQL files and restore into the recovery database using the connection string for that project:
   ```sh
   psql --set ON_ERROR_STOP=1 --dbname "$RESTORE_DB_URL" --file roles.sql
   psql --set ON_ERROR_STOP=1 --dbname "$RESTORE_DB_URL" --file schema.sql
   psql --set ON_ERROR_STOP=1 --dbname "$RESTORE_DB_URL" --file data.sql
   ```
6. Deploy `delete-account`, configure the server-only `SUPABASE_SERVICE_ROLE_KEY` and the original `GITHUB_TOKEN_ENCRYPTION_KEY`, then start AFTER. The queue worker will recreate messages for queued jobs whose PGMQ message is absent.
7. Verify the counts of `after_projects`, `after_graph_snapshots`, and `after_analysis_jobs`, then test sign-in, repository access, graph loading, and a queued analysis job before switching traffic.

Always rehearse this procedure in an isolated recovery project. Do not test restore commands against the production database.

## Required application runtime secret

The AFTER server also requires `SUPABASE_SERVICE_ROLE_KEY` in its private runtime environment. This is separate from the publishable key used by the browser. Do not prefix it with `VITE_`. Production startup intentionally refuses to use ephemeral JSON files as the primary database when this secret is missing.
