# Work backup and restore

Established December 4, 2026. Backups preserve unfinished work; they are not release or pilot acceptance.

## Where work lives

- Public code and canonical documentation: [BlakeDanielson/prom-build](https://github.com/BlakeDanielson/prom-build).
- Private archive: [BlakeDanielson/schoolstub-work-backup](https://github.com/BlakeDanielson/schoolstub-work-backup). Contains dated working-copy documents, design sources, social drafts, legacy demo/media, business plans/prospect research, generated artifacts, project conversation text and a portable Git bundle. Access requires repository permission. Never change this archive to public.
- Unreleased parent texting: `codex/parent-texting`, commit `1ece6ac13065ad9c7e9dda8e54c1e176a1488d02`. Pushed for backup; not merged, migrated or enabled. Read its `docs/parent-texting-progress.md`.
- Rehearsal release evidence: `codex/backup-rehearsal-evidence-20261204`, commit `3c1fe3e6edab5f79d6247ffeeee8050666a56041`. Additional uncommitted physical-device notes are preserved in the private working-copy snapshots.

The December 4 archive retains separate copies of conflicting or stale documents instead of overwriting current main with an older checkout. Use the archive manifest to recover a particular version. Historical plans and conversation instructions are evidence, not renewed permission or proof a feature is live.

## Find the plans

Start with [delivery priorities](delivery-plan.md), [platform roadmap](platform-plan.md), [pilot acceptance](pilot-readiness.md), [decisions](decisions.md), [competitor coverage](myschooldance-research.md), and [parent texting plan](parent-texting-plan.md). The parent-texting plan describes its original planning baseline; the development branch's progress report supersedes implementation status.

Business, outreach, self-service and future sports discussions are also retained in the private conversation archive. They are not all reconciled into approved roadmap commitments. Archived working-copy documents may contradict later decisions; retain provenance.

## Every work session

1. Save meaningful work, planning decisions, draft assets and actual test evidence to files. Include status and remaining work.
2. Review files for secrets and private data. Keep public source/docs in prom-build; keep private business and conversation material in the private archive. Exclude credentials even from private Git.
3. Commit and push a feature or dated backup branch. Do not merge unfinished code merely to back it up. Never force-push or discard unrelated changes.
4. Inspect all relevant working copies, including untracked files and generated artifacts outside the checkout. Refresh the private source/checksum manifests for changed snapshots.
5. Compare the pushed commit with `git ls-remote origin refs/heads/BRANCH`. A local commit or a successful test alone is not backup evidence. Report excluded/unavailable items.

This is an agent completion requirement, not continuous filesystem synchronization. No recurring backup job was installed by this change. Files created after the last verified push remain local until the next backup.

## Restore

Clone both repositories with an authorized GitHub account. Read the private archive README and verify `checksums.sha256` before restoring. Public branches restore application code; the private bundle can independently restore local and fetched Git branch history. Overlay only the specific working-copy files needed, on a new branch, after comparing them with current main. Do not blindly overlay an older snapshot.

Reinstall dependencies using `bash scripts/development.sh setup`. Reconfigure secrets from the approved credential store; they are deliberately excluded. The archive does not restore hosted databases, provider accounts, Gmail drafts, browser sessions or active automations. Treat saved automation configuration as inert evidence; do not activate it on restore.

Conversation exports contain user/assistant text only; tool logs, internal reasoning, binary attachments and credential-like values are excluded. Original linked attachments that are available in the discovered project folders are copied separately. This is a backup of the discovered project scope, not a complete export of all ChatGPT history or external services.
