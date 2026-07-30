---
paths: ["app/migrations/**"]
---

# Migrations are immutable

A migration file is frozen once merged. Never edit, reorder, or delete a merged
migration. Any schema change — including fixing a mistake in a previous
migration — is a **new** migration file with the next sequence number.
