# Releases

This guide defines the release workflow. Published versions, tested artifacts, commit SHAs and checksums are recorded in [GitHub Releases](https://github.com/rublaman/copilot-pace/releases).

## Published channels

- Stable: releases from `main`, with `preview: false` and Latest. See [the latest stable release](https://github.com/rublaman/copilot-pace/releases/latest) for the published version.
- Pilot: GitHub prereleases from `develop`, with `preview: true`, without Latest. See [GitHub Releases](https://github.com/rublaman/copilot-pace/releases) for published pilot versions.
- Stable 1.4.16 promotes pilot 1.4.15 and updates the development dependency `semver` to 7.8.6. The maintainer confirmed that the final stable VSIX works on 2026-12-16. The exact downloaded VSIX passed eight isolated VS Code 1.149.0 production smoke tests on Windows. Commit `7d5c267da8a6889a28049dbb59d570ad317dafbc`; VSIX SHA-256 `32070f45fd31c6cd522ab5f825340000e4ade4da4b87341595173cd3481f5fe5`. See the [GitHub release](https://github.com/rublaman/copilot-pace/releases/tag/v1.4.16) and [validation run](https://github.com/rublaman/copilot-pace/actions/runs/49770279935).
- Pilot 1.4.15 updates a development dependency and pins GitHub Actions. The maintainer confirmed the pilot works on 2026-12-16. The published VSIX passed isolated installation and smoke tests. Commit `58331dd4794fc7595115a2189564f2a765a31f72`; VSIX SHA-256 `8d0aa9f89b6c80718c44ff657ec8b0af8b31a920807889bf4e5ba7ac56f5cdff`. See the [GitHub prerelease](https://github.com/rublaman/copilot-pace/releases/tag/v1.4.15) and [validation run](https://github.com/rublaman/copilot-pace/actions/runs/47893586745).
- Stable 1.4.12 promotes hosted Enterprise quota routing from pilot 1.4.11 and the visual updates from pilot 1.4.10. The final VSIX passed CI and isolated VS Code 1.141.0 installation and upgrade checks on Windows. Commit `a05b3b5357a3a46ca81e4815614156a98fb0de7c`. VSIX SHA-256 `5acb884d13c393dce7cf7163bb17a45c7e7afbcda71677a97e53394a499166e7`. See the [GitHub release](https://github.com/rublaman/copilot-pace/releases/tag/v1.4.12) and [validation run](https://github.com/rublaman/copilot-pace/actions/runs/44764655095).
- Pilot 1.4.11 restricts Enterprise quota routing to hosted instances. The maintainer confirmed successful operation on macOS with GitHub.com and GitHub Enterprise accounts on 2026-11-20. Commit `ef49d21d3ebc688fef97d0c4ee223d03b410ef6e`. VSIX SHA-256 `25b0a88575b0ce6cf6ed8f1ff65090b99d39e775029d66a2207257aeab00d058`. See the [GitHub prerelease](https://github.com/rublaman/copilot-pace/releases/tag/v1.4.11) and [validation run](https://github.com/rublaman/copilot-pace/actions/runs/44735234030).
- Pilot 1.4.8 uses the higher-resolution extension icon. The maintainer confirmed it works with a real account in the target environment on 2026-11-15. Commit: `1bbf50236ae18cf9f1e98aebe0ec22ebe302569e`; VSIX SHA-256: `6448f787153fe0a7a7311cea3e2d70eb7232eef324b6168ba6cf93886bf92191`. See the [GitHub release](https://github.com/rublaman/copilot-pace/releases/tag/v1.4.8) and [validation run](https://github.com/rublaman/copilot-pace/actions/runs/43723103769).
- Stable 1.4.9 promotes the higher-resolution extension icon from pilot 1.4.8. The final VSIX passed CI validation and was installed in an isolated VS Code 1.141.0 profile; separate real-account testing of the final stable artifact was not reported. Commit: `20f140bc7e6ac9add6f1d338fa6d7bc8b9d6c111`; VSIX SHA-256: `d49b98c7afa2f97a521dd0797b3bec838335deab9d9fa4ef97d1b395a51535f4`. See the [GitHub release](https://github.com/rublaman/copilot-pace/releases/tag/v1.4.9) and [validation run](https://github.com/rublaman/copilot-pace/actions/runs/43726446713).
- Pilot 1.4.6 highlights the selected Every day or Mon–Fri calendar mode. The maintainer visually reviewed the attached VSIX and confirmed it looks correct on 2026-11-06; real-account and corporate-network validation remain pending. Commit: `a59f7a4100ead4a51b14df01e7ef9ccf1f55ba6f`; VSIX SHA-256: `f42f899bcff17120ae35244d27dccd65dd835f9262a858b72fee4622949e1dd7`. See the [GitHub release](https://github.com/rublaman/copilot-pace/releases/tag/v1.4.6) and [validation run](https://github.com/rublaman/copilot-pace/actions/runs/42229752829).
- Stable 1.4.7 promotes the selected day mode highlight from pilot 1.4.6. On 2026-11-08, the maintainer confirmed the button color works and has been tested; the final VSIX passed automated installation and inspection. Commit: `bcddd8cc3b81057fa3af68fb853ac051ae4dad42`; VSIX SHA-256: `a88641e55117f86c4f58b076934cb100e967a21ab593f619dc81ce0d44edb600`. See the [GitHub release](https://github.com/rublaman/copilot-pace/releases/tag/v1.4.7) and [validation run](https://github.com/rublaman/copilot-pace/actions/runs/42525792796).
- Pilot 1.4.4 corrects the changelog. The maintainer confirmed successful operation of the published VSIX with a real account on a corporate network on 2026-11-01.
- Stable 1.4.5 promotes pilot 1.4.4. The final stable VSIX passed automated installation and inspection; separate manual validation was not reported before GitHub publication.
- Pilot 1.4.2 includes the rendered-model snapshot used to make hover integration checks independent of later clock reads. Credit calculations, charts and the history format retain the 1.4.1 behavior. The maintainer confirmed that the prerelease works correctly on 2026-10-31; this does not establish real-account or corporate-network acceptance of the final stable package.
- The 1.4.3 stable candidate was later published as a historical GitHub prerelease. Its original VSIX retains `preview: false`; separate manual validation was not recorded.
- Stable 1.4.1 promotes the chart tooltips and small-column pointer targets from pilot 1.4.0, together with the intervening history recovery and retention fixes. The maintainer confirmed successful real-account operation of the published 1.4.0 VSIX on 2026-10-30. This confirms the pilot's account behavior, not a new corporate-network acceptance or real-account test of the 1.4.1 package; validate the final stable artifact separately.
- The maintainer confirmed real-account acceptance of the 1.3.x pilot, including daily billing and corporate policies, on 2026-10-22. This is maintainer-reported acceptance; synthetic tests do not establish it.
- Marketplace: stable 1.4.12 is available on the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=rubenblancomanzano.copilot-pace). The maintainer confirmed publication and successful operation of the earlier 1.3.6 release on 2026-10-26. Marketplace and GitHub publication remain separate steps.
- The 1.3.2 candidate was later published as a historical GitHub prerelease. Separate manual validation of its original VSIX was not recorded.

## Documentation records

Keep detailed validation records, working-tree artifact logs, internal security reviews, planning and capture notes in `.local/docs/`. This directory is ignored by Git and excluded from the VSIX. Keep shared development and release rules in the tracked contributor guides; record public release provenance with the corresponding GitHub Release.

## Branches and channels

Use `develop` for integration and pilots, and `main` for stable releases. Keep published tags and assets unchanged.

| Work | Branch / event | Result |
| --- | --- | --- |
| Regular changes | `feature/*`, `fix/*` or `chore/*` → PR to `develop`, squash by default | One coherent commit per PR, with CI and reviewed changes |
| Test builds | Push to `develop` | Tested production VSIX in Actions artifacts |
| Pilot / beta | Annotated `vX.Y.Z` on `develop`, `preview: true` | Draft GitHub prerelease with tested VSIX |
| Stable | PR `develop` → `main` with a merge commit; annotated tag, `preview: false` | Draft stable GitHub Release |
| Hotfix | `hotfix/*` from `main` → PR to `main` | New patch; synchronize `main` into `develop` |

After stable promotion or a hotfix, synchronize `main` → `develop` through a PR with a merge commit. Avoid squash/rebase for promotions between these permanent branches. A separate release branch is unnecessary until a candidate needs to be frozen while development continues.

All VSIX artifacts are production builds. Demos belong to the development host, including when a VSIX comes from `develop`.

### Merge policy

Use **Squash and merge** by default for regular PRs from `feature/*`, `fix/*` or `chore/*` into `develop`. One PR should produce one coherent commit describing the final change, rather than retaining each development adjustment in `develop`. Use the final PR title as the squash commit subject and summarize the resulting behavior and relevant validation in its body.

A merge commit is an exception when the PR contains independently useful commits whose history needs to be preserved. Explain the reason in the PR. After a squash merge, start follow-up work from the updated `develop` in a new branch.

Use **Create a merge commit** for `develop` → `main` promotions and `main` → `develop` synchronization. These permanent branches need their shared ancestry preserved; do not squash or rebase those PRs.

Keep both squash and merge commits available in GitHub so each flow can use its intended method. This policy is a contributor and agent convention; documenting it does not configure automatic enforcement or change repository settings.

### Branch cleanup

GitHub's [automatic head-branch deletion](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-the-automatic-deletion-of-branches) is enabled for this repository. It removes unprotected source branches after their PRs merge, including `feature/*`, `fix/*` and `chore/*` branches merged into `develop`. This is a repository-wide setting, not a filter for a particular target branch or naming prefix. Fork branch cleanup depends on the fork's settings and permissions.

- Keep `main` and `develop` protected against deletion, including for administrators. They remain available after promotion and synchronization PRs.
- Do not reuse a merged temporary branch. Start follow-up work from the updated target branch.
- Resolve dependent work before merging a temporary branch. If another PR still requires that branch, protect it from deletion before merging.
- A `hotfix/*` branch can be deleted after merging into `main`. Complete the required synchronization with a `main` → `develop` PR using a merge commit; it does not depend on retaining the hotfix branch.
- Review any future release or maintenance branch for retention before merging it; protect long-lived branches against deletion.

Remote deletion does not remove local branches. Run `git fetch --prune` to remove obsolete remote-tracking references. Delete local branches only after checking that their PRs merged and that they contain no additional work. After a squash merge, `git branch --merged` alone cannot establish whether a PR's changes were integrated because the squash commit has different ancestry.

### Version policy

Prepare versions through a PR using `npm version <version> --no-git-tag-version`. The manifest, both lockfile version fields, tag and packaged manifests must agree. Package filenames derive from the manifest.

Use annotated numeric tags: `vMAJOR.MINOR.PATCH`. Never move a distributed tag or overwrite assets; fixes require a new version. After `1.0.0`, use patch for compatible fixes, minor for compatible features and major for incompatible changes.

Three controls have different roles:

- Manifest `preview`: project declaration of pilot (`true`) or stable (`false`).
- GitHub prerelease: release visibility/channel metadata, set from `preview`.
- Marketplace prerelease: a separate publishing channel using `--pre-release` and numeric versions. It is not configured here; define its update sequence before adopting it. [VS Code publishing reference](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#prerelease-extensions).

Use GitHub prereleases for beta testing rather than `-beta` or `-rc` tags. Ordinary CI artifacts can test multiple commits at the same manifest version; identify them by SHA/run and use a clean profile. Published pilots need distinct versions.

## Automation

`ci.yml` runs on PRs, pushes to `main` and `develop`, and manual dispatch. It preserves the Node/VS Code matrices, runs `npm audit`, packages once, tests the installed VSIX and inspects its identity and contents. The artifact contains the VSIX, `SHA256SUMS.txt` and `build-info.json` with the commit and run URL.

`release.yml` runs on tag pushes matching `v*`. It:

1. Rejects malformed/lightweight tags, mismatched versions, a missing preview flag, incomplete changelog or unresolved license. The tagged commit must be reachable from `develop` for pilots or `main` for stable versions. Stable versions must be at least `1.0.0`.
2. Selects a successful push of `ci.yml` on the appropriate source branch for the exact tagged commit. It requires the original CI artifact to remain available; it does not rebuild or rerun the matrix. Candidate code receives no release-writing credentials.
3. Downloads that run's tested artifact in a separate job, checks its run URL, commit, version, preview flag, packaged manifest and checksum, and creates a draft with notes and assets. Existing releases cause failure; assets are never replaced.

Only the draft job has `contents: write`; it does not check out or execute candidate code. Release jobs also need `actions: read` to find and download the earlier CI artifact. Neither workflow publishes to Marketplace or publishes the GitHub draft automatically.

Tag pushes run the workflow from the tagged commit. A pilot can therefore run from `develop` without promotion to `main`; manual Actions dispatch requires the workflow on the default branch. Push tags with the maintainer's identity: events created using `GITHUB_TOKEN` generally do not start another workflow. [GitHub event reference](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows).

The CI and release workflows pin actions to full commit SHAs. When updating a pin, verify the SHA against the release tag in the upstream action repository and update the version comment.

## Create and review a candidate

1. Prepare version, preview flag, changelog and release notes in a PR. Run `npm ci`, `npm run check`, `npm run test:integration`, `npm run test:package` and `npm audit`. Review audit findings without automatic forced upgrades.
2. Merge to the intended branch and wait for CI on that SHA. For stable promotion, merge `develop` into `main` first. Use `gh run list --workflow ci.yml --branch <branch> --commit <sha>` to identify the run, then `gh run watch <run-id> --exit-status` to wait in a terminal. Review failures with `gh run view <run-id> --log-failed`.
3. With a clean checkout and authenticated `gh`, fetch branches/tags and tag the exact validated SHA. This example requires a prepared pilot version on `develop` without an existing tag:

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if (git status --porcelain) { throw 'Commit or preserve local changes first.' }
git fetch origin --tags
$releaseSha = (git rev-parse origin/develop).Trim()
if ((git rev-parse HEAD).Trim() -cne $releaseSha) { throw 'Check out the validated release commit first.' }
$releaseVersion = (Get-Content package.json -Raw | ConvertFrom-Json).version
$releaseTag = "v$releaseVersion"
if (git tag --list $releaseTag) { throw 'Version already tagged; prepare a new version.' }
gh run list --workflow ci.yml --branch develop --commit $releaseSha
# Review the successful run for this SHA before continuing.
git tag -a $releaseTag $releaseSha -m "Copilot Pace $releaseVersion pilot"
node scripts/release.mjs $releaseTag
git push origin "refs/tags/$releaseTag"
```

4. Wait for the tag workflow and review the draft. It reuses the artifact from successful branch CI for the exact tagged SHA. If no matching run or retained artifact exists, it fails; rerun and review branch CI for that SHA before retrying. Download the VSIX and verify `SHA256SUMS.txt`; retain the full SHA, tag, run URL and hash.
5. Test that downloaded artifact in the target environment and add the results to the notes. Publish the draft explicitly: pilot as prerelease without Latest; stable as a normal release with Latest. Retain the tested assets unchanged.

If automation is unavailable, download `copilot-pace-production-vsix` from the successful branch CI run for the exact candidate SHA. Verify its metadata/hash and create a draft with `gh release create --verify-tag --draft --latest=false --notes-file <notes.md>`, attaching the VSIX, checksum and build record. Add `--prerelease` for a pilot. Do not rebuild an untested replacement during upload.

## Real account acceptance

An explicitly labeled pilot may leave corporate validation pending. Stable publication requires acceptance in an authorized target environment and testing of the final packaged artifact. Keep account validation, automated checks and untested environments distinct:

1. Install the identified VSIX in a clean profile. Check connect, refresh, hover, details, light/dark themes and Every day / Mon–Fri.
2. Compare used credits, budget, percentage and renewal with Copilot for the intended account. Test proxy/certificate behavior without disabling TLS.
3. Check disconnect/reconnect, cancelled login and stale data after a failure. With multiple GitHub.com accounts, verify that the hover and panel identify the selected account, the Switch action changes the displayed quota without changing Copilot's own account, and previous data disappears when the account changes. Use fixtures for 429 and special quotas rather than provoking service limits.
4. Test an update from the preceding published VSIX in an isolated profile. Check settings and local-history retention, the installed extension identity and reconnection. Production must never enable demos.
5. Record version, SHA, hash, editor/OS, date and results in the release notes. Use anonymized screenshots without tokens, complete responses or account identifiers.

Synthetic tests cover processing and integration; the internal `copilot_internal/user` endpoint remains unsupported as a public contract.

## Marketplace and failed releases

The root README supplies the packaged Marketplace overview. [MARKETPLACE.md](MARKETPLACE.md) mirrors its content, banner, badges and [UI images](images/), with relative paths adjusted for `docs/`. Update both when changing the overview. Commit and push referenced assets before packaging a publication candidate so the rewritten image URLs resolve to that commit.

| Publisher field | Value |
| --- | --- |
| Publisher ID | `rubenblancomanzano` |
| Publisher name | Ruben Blanco Manzano |
| Extension ID | `rubenblancomanzano.copilot-pace` |
| Display name | Copilot Pace |

Edit the publisher profile through its [management page](https://marketplace.visualstudio.com/manage/publishers/rubenblancomanzano). The extension's short description, repository and issue links are configured in `package.json`.

Automated publishing and the Marketplace prerelease channel are unconfigured. Before adding automation, use restricted publishing permissions and check the current [secure publishing guidance](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#secure-automated-publishing-to-visual-studio-marketplace).

Publish the same VSIX from the reviewed GitHub Release, through the publisher portal or `vsce publish --azure-credential --packagePath <tested.vsix>` with configured credentials. Verify the listing and an install/update before recording success. Do not rebuild or use `--skip-duplicate` to hide an existing version.

If upload fails, check whether the destination received the asset before retrying. Retry only that tested file. Code or package changes after a remote tag require a new version/tag; after distribution, use a hotfix. Preserve the release history.

## Return to the previous stable version

Keep the [1.2.1 release](https://github.com/rublaman/copilot-pace/releases/tag/v1.2.1), its original VSIX and checksum available when promoting the 1.3.x pilot. Never move its tag or replace its assets.

If a regression requires a local rollback, close Pace panels, retain a copy of extension settings and local usage files, and install the original `copilot-pace-1.2.1.vsix` through **Extensions: Install from VSIX...** or `code --install-extension <path-to-vsix> --force`. Reload VS Code and verify the connection and quota. Version 1.2.1 does not display the 1.3.x usage history or status styles; keep those files and settings for a later upgrade. An isolated CLI retention check does not establish account or network acceptance of the downgrade.

If the maintainer decides to restore the GitHub download recommendation, run `gh release edit v1.2.1 --latest`. This changes the recommended download, not installations already using a newer version. Keep the newer release and its evidence intact; distribute a fix under a new version. Marketplace publication and update behavior must be handled separately if that channel is used.

Keep this guide current with workflow changes. [CONTRIBUTING.md](../CONTRIBUTING.md) owns development commands; [AGENTS.md](../AGENTS.md) owns shared agent rules. `.github/copilot-instructions.md` remains a local, ignored summary with no exclusive rules.
