# CLAUDE.md

Claude Code: read `AGENTS.md` first and treat it as the authoritative project guide. It contains the repository layout, verification commands, the complete API inventory, D1 schema notes, design and security invariants, curation rules, the deployment checklist and known quirks.

Quick reminders:

- `worker.js` is a single bundled ES module; `node --check worker.js` must pass after every edit.
- Never commit `wrangler.toml`, `.dev.vars`, `.env*`, `*secrets*.json`, account IDs, database UUIDs, live hostnames or tokens, and never print secrets in output or commit messages.
- Keep every route behind session or ingest auth, keep the CSP intact, and keep light mode as the default.
