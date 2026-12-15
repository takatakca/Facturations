# Backup and restore evidence

## What the automated exercise checks

`npm run test:backup-restore` runs two independent recovery exercises against disposable PostgreSQL 16. Both require the exact local test target `facturations_test` on port 5432, disposable credentials and no application or migration connection settings. The only accepted hosts are `localhost` and `127.0.0.1`. The connection uses IPv4 loopback. URL options and fragments are rejected.

The command also refuses to run unless it is executing as the `test` job in this repository's `.github/workflows/ci.yml` on a GitHub Actions `push` or `pull_request` run (`GITHUB_ACTIONS=true`, `CI=true`, numeric `GITHUB_RUN_ID`, matching repository/workflow path/job/event). This execution-context guard is not a substitute for server identity verification. Do not fake these variables, run the command from an operator shell, or run it through an SSH/local port-forward; only the workflow's disposable PostgreSQL service is an approved target.

1. **Synthetic business data.** The ordinary CI database contains the schema and rows created during testing. The exercise reads it without creating or replacing tables. It compares columns, constraints, indexes, triggers, views, functions, sequences, row counts and table content digests after a full restore. Each table digest covers its sorted, fixed-width row hashes, including duplicates. Equal row counts alone cannot pass when a value changes.
2. **Migration registry and application access.** The ordinary test setup does not maintain an operator registry. The exercise builds a separate reference database using the locked migrator and records the metadata of a synthetic encrypted receipt through the application store. It checks the migration registry both before and after restore. It compares the restored schema and contents, then tests a new application role. The readiness probe must fail before grants. After the exercise applies the reviewed `ops/runtime-db-grants.sql` to the disposable recovery database, the full role preflight and readiness probe must pass. The application role must read the receipt metadata for the expected business only.

Both comparisons include public table RLS enable/force flags, relation options (including view `security_invoker`) and policy names, modes, commands, role names, USING and WITH CHECK expressions. Ordering of roles and options is normalized. The proof also includes policies defined while enforcement is off. Equality only checks that these settings survived the restore. It cannot establish whether the source settings were correct, verify ownership or ACLs, or certify production isolation. Only the digest is logged.

The source vault and restored vault use two separate private temporary directories. The drill retains the encrypted object in memory and removes the source directory before database recovery. It checks that a missing object, altered ciphertext and a keyring missing the original key are all rejected. With the original key retained alongside a new active key, the restored bytes must match the synthetic input exactly. Repeating the write must preserve the original key ID, ciphertext and database record. No user documents or configured vault keys are read.

The exercise creates unique databases for each new target. Cleanup applies only to resources the run successfully created. A collision fails without dropping the existing database. The source business test database is never replaced. The role has a fresh random name and credential. A failed restore must be investigated, never treated as evidence of a working backup.

## Archive handling

The CI command runs the pinned PostgreSQL 16 tools in containers. A custom-format dump goes through authenticated AES-256-GCM encryption and decryption in memory with a disposable key. Authentication finishes before any input reaches `pg_restore`. Restoration uses a single transaction and stops at the first error. The dump is limited to 128 MiB for this exercise. No dump is written to a host directory. The archive omits ownership and privileges, so permissions are deliberately provisioned and tested separately.

The command reports aggregate counts, a SHA-256 proof and the result of the registry and access checks. It never prints individual rows, database URLs, keys or driver errors. Unit tests also cover altered bytes, a wrong decryption key, unchanged row counts with altered data, insertion order, cleanup after failure and preservation of an existing target.

## Evidence still required in production

These exercises use synthetic data and ephemeral keys. They cannot certify the production volume, scheduled backups, key custody, off-host copies, retention, or an actual recovery time. Never point this command at a live system. Use the private hosting and operations environment for authorized recovery.

Before launch, record the responsible operator, recovery point and recovery time targets, backup version and date, protected storage location, retention policy and escalation contact. Confirm backup credentials are separate from application credentials. Verify encryption in transit and at rest, key availability, access logging and an independent copy. Keep all credentials, connection strings, documents, customer records and raw dumps out of tickets.

Restore an authorized copy into an isolated recovery environment with external delivery and payment actions disabled. Confirm the registry, effective runtime permissions, readiness, data integrity and recovery timing. Restore the receipt volume and keyring separately and reconcile the files with their database records. Record the results and remaining exceptions, including any unverified privacy and retention obligations.
