# Architecture

## Product boundary

This repository contains the application and rules engine. It does not bundle the complete content database from `FULL.zip`. The uploaded archive is treated as a compatibility reference; users can import their own JSON records into the browser library.

## Layers

- **Content definitions** preserve Play5e-style records (race, background, feat, spell, item, class and related records).
- **Choice engine** resolves single, multiple, nested and conditional choice groups. Selections are stored separately from definitions.
- **Rules engine** turns selected options and effects into derived character values. It is deterministic and independent of the UI.
- **Character state** stores player selections and mutable values separately from source definitions.
- **Storage adapter** persists personal content and character drafts in the browser.
- **Owlbear adapter** detects the embedded extension runtime. Future room/token synchronization will sit behind this adapter rather than inside the rules engine.

## Compatibility strategy

The Race model keeps the fields observed in `play5e.net/data/races.json`: `id`, `name`, `sources`, `source`, `description`, `traits`, `subraces`, `asi`, `asiChoice`, `size`, `speed` and `languages`. Unknown properties are retained during JSON import so the editor does not silently erase edition-specific data.

The new `choiceGroups` and `effects` fields are additive, not replacements for legacy fields. The first release implements a focused Race vertical slice; other content categories will use the same shared primitives.

## Persistence

GitHub Pages is static hosting, not a user database. Personal library records and character drafts are saved to local storage in the current browser. JSON import/export is provided for portability. Shared campaign synchronization is a later feature and must use an explicit Owlbear metadata or backend adapter.

## Owlbear

The extension is loaded through `public/manifest.json`. The build finalizer converts icon and popover paths to absolute GitHub Pages URLs, because this is a project site hosted below the domain root. The SDK is isolated in `src/integrations/owlbear.ts`. Engine tests do not require Owlbear.

## Quality gates

Every build runs TypeScript checks and Vitest. Engine behavior is unit-tested without rendering the interface.
