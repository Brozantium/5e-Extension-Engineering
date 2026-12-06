# 5E Engineering Workbench

A D&D 5e character-building and homebrew content workbench designed for browser use and Owlbear Rodeo.

> **Current milestone: GM Table + Character landing pages and Race vertical slice (0.3.0).** The app now has a GM-role-gated DM Table dashboard, a character collection page with local import/backup, a Race library/editor, recursive choice handling, a deterministic effects resolver and an Owlbear extension shell. It is not yet a complete character sheet or complete 2014/2024 rules implementation.

## What is included

- Character collection page based on the supplied `charactertab.png` mockup, with character import and backup.
- Character Builder begins with a rules-edition step based on `charactermaker1.png`; the active ancestry selection follows as the second step.
- DM Table dashboard shown only when the Owlbear SDK reports the current room role as `GM`.
- Character Builder race step with 2014 / 2024 edition selector.
- Race JSON import and export.
- Homebrew Race Maker with traits, choice groups, and ability modifiers.
- Single, multiple and nested choice selection with validation.
- Ability-score choice support, including the `+2/+1` and `+1 to three abilities` pattern.
- Adapter for the legacy `trait.choice` structures used by the reference data.
- Derived race statistics and granted-content summaries.
- Browser-local character and content storage; character data is not automatically synchronized between players or devices.
- Owlbear Rodeo SDK detection and extension manifest.
- GitHub Actions typecheck, unit tests, build and Pages deployment workflow.

## Use the reference data

The project was designed against the structure and behavior observed in the supplied `FULL.zip` reference archive. The GM dashboard and the Character landing page are app-specific additions; they are not copied as existing pages from that archive. To import its race data:

1. Extract `FULL.zip`.
2. Locate `play5e.net/data/races.json`.
3. Open the app and choose **Import race data** or go to **Content Library → Import JSON**.
4. Select `races.json`.

Unknown legacy fields are retained during import, including original trait choice metadata and tables. Legacy trait choices are adapted into the new choice engine for player selection.

The full reference database is intentionally not committed to this public repository. Import the data into your own browser library. Use **Export library** to create a backup.

## Run locally

Requirements: Node.js 22 or newer.

```bash
npm install
npm run dev
```

Quality checks:

```bash
npm run typecheck
npm test
npm run build
```

## GitHub Pages

In the repository, open **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.

The workflow in `.github/workflows/pages.yml` checks TypeScript, runs Vitest, audits dependencies, builds the app, then deploys the `dist` directory. The repository Pages source must be set to **GitHub Actions** before the deploy job can publish.

After a successful deployment, the app and Owlbear manifest are hosted at:

- App: https://brozantium.github.io/5e-Extension-Engineering/
- Manifest: https://brozantium.github.io/5e-Extension-Engineering/manifest.json

## Install in Owlbear Rodeo

After Pages has deployed successfully:

1. Open your Owlbear Rodeo profile.
2. Choose **Add Extension**.
3. Paste the manifest URL above.
4. Enable the extension in the room.

The Owlbear adapter detects whether the extension is embedded, reads the current player's `GM` / `PLAYER` role and reacts to player changes. The DM Table navigation and dashboard are hidden from players. This is a client-side UI gate, not server-side protection for secret data. Room, player and token data synchronization is not implemented yet.

## Storage and privacy

GitHub Pages is static hosting, not a user database. Race records and saved character builds currently live in the browser's local storage. They are not automatically shared with other players, rooms or devices. Export backups before clearing browser data.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/FULL-ZIP-REFERENCE.md](docs/FULL-ZIP-REFERENCE.md).

The implementation keeps four responsibilities separate:

1. Content definitions and legacy data compatibility.
2. Choice resolution and validation.
3. Mechanical effects and derived character values.
4. Browser / Owlbear integration adapters.

## Planned next milestones

1. Complete race builder support: senses, creature type, movement types, subraces, choice tables and deeper option effects.
2. Class, subclass and background builders with progression and prerequisite handling.
3. Feats, spells, items, magic items and creature editors.
4. Full character creation flow, level-up flow and character sheet actions/resources.
5. Owlbear room / player / token linking and shared campaign state.
