# FULL.zip reference audit

The project uses `FULL.zip` as a compatibility reference, not as a runtime dependency.

## Observed data files

The archive contains separate JSON collections for classes, races, backgrounds, feats, spells, equipment, magic items and creatures, plus edition-specific data under `data/2024/`. The reference archive included 143 race records, 96 backgrounds, 110 feats, 509 spells, 227 items, 777 magic items, 334 monsters and 13 classes.

A sample Race record uses these fields:

- `id`, `name`, `sources`, `source`, `description`
- `traits`, `subraces`
- `asi`, `asiChoice`
- `size`, `speed`
- `languages` with `fixed` and `choose`

Traits can contain more than display name and text. The original data includes choice and table structures, so imported objects must be preserved rather than rebuilt from only visible form fields.

## Builder flow observed

The reference builder includes edition selection (2014/2024), game modifiers, class, race/species, conditional subclass, ability scores, background, proficiencies, conditional feats, feature choices, equipment, conditional spells and character details. It also supports level-up and editing an existing build.

The sheet surfaces Actions, Spells, Inventory, Features & Traits and Notes, with derived values and resource tracking.

## Existing Homebrew Editor observed

Categories include races, backgrounds, feats, spells, actions, items, magic items, creatures, classes and subclasses. Its shared effect vocabulary includes ability, ability score, skill, save, proficiency, defense, stat, action, bonus, feat and spell effects.

The reference Race editor exposes size, walking speed, languages, description, traits and effects, and converts fixed ability-score increases into ability effects when opening an item. It does not expose all original trait choice/table structures in its visible editor; some data can be lost on save. This project therefore preserves imported raw properties and adds structured choices without discarding legacy fields.

## Current implementation scope

The app adds a GM-only DM Table dashboard and a Character collection page inspired by the supplied `charactertab.png` mockup. These are app-specific navigation surfaces, not pages found in `FULL.zip`. The current functional rules slice remains a browser-based Race library/editor, recursive choice resolution, deterministic effect resolver, JSON import/export and an Owlbear role adapter. Only the Races category in Homebrew is fully implemented; the other Homebrew categories, encounter tracker, bestiary, full builder and complete character sheet are not yet active.
