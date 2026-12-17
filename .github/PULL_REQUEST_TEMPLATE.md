<!-- qms: id=QMS-17 version=1.1 stand=2026-12-17 autor=CChristinidis freigabe=CChristinidis naechste-pruefung=2027-12-17 -->

<!-- PR title must read `type(scope): summary`, e.g. `fix(orders): round loyalty
     balance with a set`. Types: feat fix perf refactor docs test build ci chore revert.
     See CONTRIBUTING.md > Commit messages. -->

## What changed

<!-- What this PR does, and why — the why matters more than the what,
     the diff already shows the what. -->

## Related issue

<!-- Closes #123, or "None" -->

## How I tested this

<!-- Steps you actually ran. For apps/web UI changes, attach a screenshot
     or short clip — this project holds UI to a real visual bar
     (see DESIGN_SYSTEM.md), "trust me, it looks fine" isn't reviewable. -->

## Change impact

<!-- Required for a substantial change, leave as "n/a" for docs, tests or formatting.
     A substantial change is: a migration, a dependency/override change, anything on the
     shipping path (auth, money, :edge, release workflow), or a governed document.
     See docs/QMS-RISIKO-UND-AENDERUNGSMANAGEMENT.md, section 4. -->

- Migration: `none` | `additive` | `destructive` (name it)
- Rollback: `revert commit` | `previous image tag` | `none` (say why)
- Shipping path touched: `no` | `yes` — `pnpm-lock.yaml`, `pnpm-workspace.yaml` and
  `apps/**` rebuild `:edge` on merge (see `.github/workflows/docker-publish.yml`)
- Risk register: `n/a` | R-NN (the entries this change moves)

## Checklist

- [ ] PR title and every commit follow `type(scope): summary` (no WIP/fixup commits)
- [ ] One concern only, no unrelated formatting or lockfile changes
- [ ] `pnpm lint` passes
- [ ] `pnpm typecheck` passes
- [ ] `pnpm build` passes
- [ ] If this touches money/pricing, RBAC, or realtime: I re-read the
      relevant rule in `CONTRIBUTING.md` and this PR follows it
- [ ] If this closes a `ROADMAP.md` item, I checked it off (or noted the
      deviation) in the same PR
- [ ] Screenshots attached for any `apps/web` UI change
