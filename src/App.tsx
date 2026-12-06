import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import {
  ABILITIES,
  createBlankRace,
  createId,
  slugify,
  type Ability,
  type ChoiceGroup,
  type ChoiceOption,
  type ChoiceSelections,
  type Edition,
  type MechanicalEffect,
  type RaceDefinition,
  type RaceTrait,
  type SavedCharacter,
} from "./domain/content";
import {
  choiceKey,
  collectChoiceEffects,
  validateChoiceGroups,
} from "./engine/choices";
import { deriveRaceStats } from "./engine/effects";
import {
  importRaceData,
  loadCharacters,
  loadRaces,
  makeRaceId,
  saveCharacters,
  saveRaces,
  upsertRace,
} from "./storage/local-library";
import { subscribeOwlbear, type OwlbearStatus } from "./integrations/owlbear";

type Page = "dm" | "builder" | "homebrew" | "character";

const abilityLabels: Record<Ability, string> = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
};

function traitPath(trait: RaceTrait, index: number): string {
  const legacyId = typeof trait.id === "string" ? trait.id : "";
  return legacyId || `trait-${index}-${slugify(trait.name) || "feature"}`;
}

function asiChoiceKeys(race: RaceDefinition) {
  const base = `race-asi:${race.id}`;
  return {
    spread: base,
    mode: `${base}:mode`,
    primary: `${base}:primary`,
    secondary: `${base}:secondary`,
  };
}

function selectedAsiChoiceEffects(
  race: RaceDefinition,
  selections: ChoiceSelections,
) {
  const choice = race.asiChoice;
  if (!choice) return [];
  const keys = asiChoiceKeys(race);
  const amount = Number(choice.amount ?? 1);

  if (choice.flexible === "split-or-even" && selections[keys.mode]?.[0] === "split") {
    const primary = selections[keys.primary]?.[0];
    const secondary = selections[keys.secondary]?.[0];
    if (!primary || !secondary || primary === secondary) return [];
    return [
      { id: `asi-choice-${race.id}-primary`, type: "ability" as const, target: primary, amount: 2 },
      { id: `asi-choice-${race.id}-secondary`, type: "ability" as const, target: secondary, amount: 1 },
    ];
  }

  return (selections[keys.spread] ?? []).map((ability) => ({
    id: `asi-choice-${race.id}-${ability}`,
    type: "ability" as const,
    target: ability,
    amount,
  }));
}

function validateAsiChoice(race: RaceDefinition, selections: ChoiceSelections): string[] {
  const choice = race.asiChoice;
  if (!choice) return [];
  const keys = asiChoiceKeys(race);
  const count = Math.max(1, Number(choice.count) || 1);

  if (choice.flexible === "split-or-even" && selections[keys.mode]?.[0] === "split") {
    const primary = selections[keys.primary]?.[0];
    const secondary = selections[keys.secondary]?.[0];
    const errors: string[] = [];
    if (!primary || !secondary) errors.push("Choose two different abilities for the +2/+1 increase.");
    else if (primary === secondary) errors.push("The +2 and +1 increases must apply to different abilities.");
    return errors;
  }

  const selected = selections[keys.spread] ?? [];
  if (new Set(selected).size !== count) {
    return [`Choose ${count} different abilities for the ability score increase.`];
  }
  return [];
}

function allRaceEffects(race: RaceDefinition, selections: ChoiceSelections) {
  return [
    ...selectedAsiChoiceEffects(race, selections),
    ...(race.effects ?? []),
    ...race.traits.flatMap((trait, index) => [
      ...(trait.effects ?? []),
      ...collectChoiceEffects(
        trait.choiceGroups ?? [],
        selections,
        [traitPath(trait, index)],
      ),
    ]),
  ];
}

function allChoiceErrors(race: RaceDefinition, selections: ChoiceSelections) {
  const asiErrors = validateAsiChoice(race, selections).map((message) => ({
    key: `asi:${race.id}`,
    groupId: "ability-score-choice",
    message,
  }));
  const traitErrors = race.traits.flatMap((trait, index) =>
    validateChoiceGroups(
      trait.choiceGroups ?? [],
      selections,
      [traitPath(trait, index)],
    ),
  );
  return [...asiErrors, ...traitErrors];
}

function LegacyTraitTables({ value }: { value: unknown }) {
  if (!Array.isArray(value)) return null;
  const tables = value.filter(
    (item): item is Record<string, unknown> => Boolean(item) && typeof item === "object",
  );
  if (!tables.length) return null;

  return (
    <div className="legacy-table-stack">
      {tables.map((table, tableIndex) => {
        const title = Array.isArray(table.headers)
          ? table.headers.map((item) => String(item)).join(" · ")
          : `Reference table ${tableIndex + 1}`;
        const rows = Array.isArray(table.rows)
          ? table.rows.filter((row): row is unknown[] => Array.isArray(row))
          : [];
        return (
          <div className="legacy-table" key={tableIndex}>
            <div className="legacy-table-title">{title}</div>
            <table>
              <tbody>
                {rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {row.map((cell, cellIndex) => rowIndex === 0
                      ? <th key={cellIndex}>{String(cell ?? "")}</th>
                      : <td key={cellIndex}>{String(cell ?? "")}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function createOption(label: string): ChoiceOption {
  return { id: createId("option"), label, description: "", effects: [] };
}

function ChoiceGroupField({
  group,
  path,
  selections,
  onChange,
}: {
  group: ChoiceGroup;
  path: string[];
  selections: ChoiceSelections;
  onChange: (key: string, selected: string[]) => void;
}) {
  const key = choiceKey(path, group.id);
  const selected = selections[key] ?? [];
  const multiple = group.selection.type === "multiple";

  const toggle = (optionId: string, checked: boolean) => {
    const next = multiple
      ? checked
        ? [...selected, optionId]
        : selected.filter((id) => id !== optionId)
      : checked
        ? [optionId]
        : [];
    onChange(key, next);
  };

  return (
    <section className="choice-group">
      <div className="choice-group-heading">
        <div>
          <span className="eyebrow">CHOICE</span>
          <h4>{group.label}</h4>
        </div>
        <span className="choice-rule">
          {group.selection.min === group.selection.max
            ? `Choose ${group.selection.min}`
            : `${group.selection.min}–${group.selection.max} choices`}
        </span>
      </div>
      <div className="choice-options">
        {group.options.map((option) => {
          const checked = selected.includes(option.id);
          return (
            <div className={`choice-option ${checked ? "is-selected" : ""}`} key={option.id}>
              <label className="choice-option-label">
                <input
                  type={multiple ? "checkbox" : "radio"}
                  name={key}
                  checked={checked}
                  onChange={(event) => toggle(option.id, event.target.checked)}
                />
                <span className="choice-mark" />
                <span className="choice-copy">
                  <strong>{option.label}</strong>
                  {option.description && <small>{option.description}</small>}
                </span>
                {option.effects?.length ? <span className="effect-tag">+{option.effects.length} effect</span> : null}
              </label>
              {checked && option.choiceGroups?.map((nested) => (
                <div className="nested-choice" key={nested.id}>
                  <ChoiceGroupField
                    group={nested}
                    path={[...path, group.id, option.id]}
                    selections={selections}
                    onChange={onChange}
                  />
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function App() {
  const [page, setPage] = useState<Page>("character");
  const [builderStep, setBuilderStep] = useState<"rules" | "race">("rules");
  const [rulesChoice, setRulesChoice] = useState<Edition | null>(null);
  const [races, setRaces] = useState<RaceDefinition[]>(() => loadRaces());
  const [characters, setCharacters] = useState<SavedCharacter[]>(() => loadCharacters());
  const [selectedRaceId, setSelectedRaceId] = useState("");
  const [activeCharacterId, setActiveCharacterId] = useState<string | null>(null);
  const [draft, setDraft] = useState<RaceDefinition>(() => createBlankRace());
  const [edition, setEdition] = useState<Edition>("2014");
  const [characterName, setCharacterName] = useState("New Adventurer");
  const [selections, setSelections] = useState<ChoiceSelections>({});
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(false);
  const [raceEditorOpen, setRaceEditorOpen] = useState(false);
  const [homebrewCategory, setHomebrewCategory] = useState("Races");
  const [showCharacterInfo, setShowCharacterInfo] = useState(false);
  const [owlbear, setOwlbear] = useState<OwlbearStatus>({ available: false, ready: false, role: null });
  const importInput = useRef<HTMLInputElement>(null);
  const characterImportInput = useRef<HTMLInputElement>(null);

  useEffect(() => saveRaces(races), [races]);
  useEffect(() => saveCharacters(characters), [characters]);
  useEffect(() => subscribeOwlbear(setOwlbear), []);
  useEffect(() => {
    if (!owlbear.ready) return;
    setPage((current) => {
      if (owlbear.role === "GM" && current === "character") return "dm";
      if (owlbear.role !== "GM" && current === "dm") return "character";
      return current;
    });
  }, [owlbear.ready, owlbear.role]);

  const selectedRace = races.find((race) => race.id === selectedRaceId) ?? null;
  const filteredRaces = useMemo(
    () => races.filter((race) => race.name.toLowerCase().includes(search.toLowerCase())),
    [races, search],
  );
  const choiceErrors = selectedRace ? allChoiceErrors(selectedRace, selections) : [];
  const derived = useMemo(
    () => selectedRace
      ? deriveRaceStats(selectedRace, allRaceEffects(selectedRace, selections))
      : null,
    [selectedRace, selections],
  );

  function startNewRace() {
    setDraft(createBlankRace());
    setEditing(false);
    setNotice("");
    setHomebrewCategory("Races");
    setPage("homebrew");
    setRaceEditorOpen(true);
  }

  function editRace(race: RaceDefinition) {
    setDraft(structuredClone(race));
    setEditing(true);
    setNotice("");
    setHomebrewCategory("Races");
    setPage("homebrew");
    setRaceEditorOpen(true);
  }

  function saveDraft() {
    if (!draft.name.trim()) {
      setNotice("Race name is required before saving.");
      return;
    }
    const source = draft.source.trim() || "Homebrew";
    const saved: RaceDefinition = {
      ...draft,
      id: draft.id || makeRaceId(draft.name),
      name: draft.name.trim(),
      source,
      sources: Array.from(new Set([...(draft.sources ?? []), source])),
      traits: draft.traits.filter((trait) => trait.name.trim()),
      languages: {
        ...draft.languages,
        fixed: draft.languages.fixed.filter((language) => language.trim()),
        choose: Math.max(0, Number(draft.languages.choose) || 0),
      },
      effects: draft.effects ?? [],
    };
    setRaces((current) => upsertRace(current, saved));
    setSelectedRaceId(saved.id);
    setSelections({});
    setNotice(`Saved ${saved.name} to this browser's library.`);
    setPage("homebrew");
    setRaceEditorOpen(false);
  }

  function updateDraft<K extends keyof RaceDefinition>(key: K, value: RaceDefinition[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function updateTrait(index: number, patch: Partial<RaceTrait>) {
    setDraft((current) => ({
      ...current,
      traits: current.traits.map((trait, traitIndex) =>
        traitIndex === index ? { ...trait, ...patch } : trait,
      ),
    }));
  }

  function addTrait() {
    setDraft((current) => ({
      ...current,
      traits: [...current.traits, { name: "", text: "", choiceGroups: [], effects: [] }],
    }));
  }

  function removeTrait(index: number) {
    setDraft((current) => ({
      ...current,
      traits: current.traits.filter((_, traitIndex) => traitIndex !== index),
    }));
  }

  function addChoiceGroup(traitIndex: number) {
    const group: ChoiceGroup = {
      id: createId("choice"),
      label: "Choose a feature",
      selection: { type: "single", min: 1, max: 1 },
      options: [createOption("Option A"), createOption("Option B")],
    };
    const trait = draft.traits[traitIndex];
    updateTrait(traitIndex, { choiceGroups: [...(trait.choiceGroups ?? []), group] });
  }

  function updateChoiceGroup(traitIndex: number, groupIndex: number, patch: Partial<ChoiceGroup>) {
    const trait = draft.traits[traitIndex];
    const groups = [...(trait.choiceGroups ?? [])];
    groups[groupIndex] = { ...groups[groupIndex], ...patch };
    updateTrait(traitIndex, { choiceGroups: groups });
  }

  function addChoiceOption(traitIndex: number, groupIndex: number) {
    const trait = draft.traits[traitIndex];
    const groups = [...(trait.choiceGroups ?? [])];
    const group = groups[groupIndex];
    groups[groupIndex] = { ...group, options: [...group.options, createOption(`Option ${group.options.length + 1}`)] };
    updateTrait(traitIndex, { choiceGroups: groups });
  }

  function updateChoiceOption(
    traitIndex: number,
    groupIndex: number,
    optionIndex: number,
    patch: Partial<ChoiceOption>,
  ) {
    const trait = draft.traits[traitIndex];
    const groups = [...(trait.choiceGroups ?? [])];
    const group = groups[groupIndex];
    const options = [...group.options];
    options[optionIndex] = { ...options[optionIndex], ...patch };
    groups[groupIndex] = { ...group, options };
    updateTrait(traitIndex, { choiceGroups: groups });
  }

  function removeChoiceGroup(traitIndex: number, groupIndex: number) {
    const trait = draft.traits[traitIndex];
    updateTrait(traitIndex, {
      choiceGroups: (trait.choiceGroups ?? []).filter((_, index) => index !== groupIndex),
    });
  }

  function addRaceEffect(type: MechanicalEffect["type"]) {
    const effect: MechanicalEffect = { id: createId("effect"), type };
    if (type === "ability") {
      effect.target = "str";
      effect.amount = 1;
    } else if (type === "abilityScore") {
      effect.target = "str";
      effect.amount = 10;
      effect.operation = "set";
    } else if (type === "skill" || type === "save" || type === "proficiency") {
      effect.target = type === "skill" ? "Perception" : type === "save" ? "Wisdom" : "Simple weapons";
    } else if (type === "defense") {
      effect.target = "fire";
      effect.subtype = "Resistance";
    } else if (type === "stat") {
      effect.target = "speed";
      effect.amount = 5;
    } else if (type === "bonus") {
      effect.target = "initiative";
      effect.amount = 1;
    } else {
      effect.value = "";
    }
    updateDraft("effects", [...(draft.effects ?? []), effect]);
  }

  function updateRaceEffect(effectId: string, patch: Partial<MechanicalEffect>) {
    updateDraft("effects", (draft.effects ?? []).map((effect) =>
      effect.id === effectId ? { ...effect, ...patch } : effect,
    ));
  }

  function removeRaceEffect(effectId: string) {
    updateDraft("effects", (draft.effects ?? []).filter((effect) => effect.id !== effectId));
  }

  function handleChoiceChange(key: string, selected: string[]) {
    setSelections((current) => ({ ...current, [key]: selected }));
  }

  function startNewCharacter() {
    setActiveCharacterId(null);
    setCharacterName("New Adventurer");
    setEdition("2014");
    setRulesChoice(null);
    setBuilderStep("rules");
    setSelectedRaceId("");
    setSelections({});
    setNotice("");
    setPage("builder");
  }

  function openSavedCharacter(character: SavedCharacter) {
    setActiveCharacterId(character.id);
    setCharacterName(character.name);
    setEdition(character.edition);
    setRulesChoice(character.edition);
    setBuilderStep("race");
    setSelectedRaceId(character.raceId);
    setSelections(character.selections ?? {});
    setNotice("");
    setPage("builder");
  }

  function backupCharacters() {
    downloadJson("5e-characters-backup.json", {
      format: "5e-engineering/characters",
      version: 1,
      exportedAt: new Date().toISOString(),
      characters,
    });
  }

  function deleteCharacter(characterId: string) {
    setCharacters((current) => current.filter((character) => character.id !== characterId));
    if (activeCharacterId === characterId) setActiveCharacterId(null);
    setNotice("Character removed from this browser.");
  }

  function saveCharacter() {
    if (!selectedRace || choiceErrors.length) return;
    const saved: SavedCharacter = {
      id: activeCharacterId ?? createId("character"),
      name: characterName.trim() || "Unnamed Adventurer",
      edition,
      raceId: selectedRace.id,
      selections,
      createdAt: new Date().toISOString(),
    };
    setCharacters((current) => [saved, ...current.filter((character) => character.id !== saved.id)]);
    setActiveCharacterId(saved.id);
    setNotice(`Saved character build: ${saved.name}.`);
    setPage("character");
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const result = importRaceData(parsed);
      if (!result.races.length) {
        setNotice(result.message ?? "No race records could be imported.");
        return;
      }
      setRaces((current) => result.races.reduce(upsertRace, current));
      setSelectedRaceId(result.races[0]?.id ?? "");
      setSelections({});
      setNotice(
        `Imported ${result.races.length} race record(s). ${result.rejected} invalid record(s) skipped.`,
      );
      setHomebrewCategory("Races");
      setPage("homebrew");
    } catch {
      setNotice("The selected file is not valid JSON.");
    } finally {
      event.target.value = "";
    }
  }

  async function handleCharacterImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const container = parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : null;
      const rows = Array.isArray(parsed)
        ? parsed
        : Array.isArray(container?.characters)
          ? container.characters
          : container && typeof container.name === "string"
            ? [container]
            : [];
      const imported: SavedCharacter[] = rows.flatMap((row, index) => {
        if (!row || typeof row !== "object" || Array.isArray(row)) return [];
        const item = row as Record<string, unknown>;
        const candidateEdition = item.edition;
        const rawSelections = item.selections;
        if (
          typeof item.name !== "string" ||
          typeof item.raceId !== "string" ||
          (candidateEdition !== "2014" && candidateEdition !== "2024") ||
          !rawSelections ||
          typeof rawSelections !== "object" ||
          Array.isArray(rawSelections)
        ) return [];
        return [{
          id: typeof item.id === "string" && item.id.trim()
            ? item.id
            : createId(`imported-character-${index + 1}`),
          name: item.name.trim() || "Unnamed Adventurer",
          edition: candidateEdition,
          raceId: item.raceId,
          selections: rawSelections as ChoiceSelections,
          createdAt: typeof item.createdAt === "string"
            ? item.createdAt
            : new Date().toISOString(),
        }];
      });
      if (!imported.length) {
        setNotice("No valid character records were found in that JSON file.");
        return;
      }
      setCharacters((current) => {
        const merged = new Map(current.map((character) => [character.id, character]));
        imported.forEach((character) => merged.set(character.id, character));
        return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      });
      setNotice(`Imported ${imported.length} character record(s). Existing records with matching IDs were updated.`);
      setPage("character");
    } catch {
      setNotice("The selected file is not valid character JSON.");
    } finally {
      event.target.value = "";
    }
  }

  return (
    <div className="app-shell">
      <main className="main-area">
        <header className="topbar">
          <div className="app-brand">
            <span className="brand-mark">5E</span>
            <span><strong>5E Engineering</strong><small>TABLETOP WORKSPACE</small></span>
          </div>
          <nav className="app-primary-nav" aria-label="Workspace">
            {owlbear.role === "GM" && (
              <button className={page === "dm" ? "primary-nav-button active" : "primary-nav-button"} onClick={() => setPage("dm")}>DM Table</button>
            )}
            <button className={page === "homebrew" ? "primary-nav-button active" : "primary-nav-button"} onClick={() => { setPage("homebrew"); setHomebrewCategory("Races"); }}>Homebrew</button>
            <button className={page === "character" || page === "builder" ? "primary-nav-button active" : "primary-nav-button"} onClick={() => setPage("character")}>Character</button>
          </nav>
          <div className="topbar-actions">
            <span className="sync-status"><i /> {owlbear.ready ? `${owlbear.role ?? "Owlbear"} session` : "Saved on this device"}</span>
            {page === "builder" && builderStep === "race" && (
              <span className="edition-chip">RULESET {edition}</span>
            )}
          </div>
        </header>

        <div className="page-content">
          {notice && (
            <div className="notice" role="status">
              <span>{notice}</span>
              <button onClick={() => setNotice("")} aria-label="Dismiss notice">×</button>
            </div>
          )}

          {page === "dm" && (
            <section className="page-section dm-page">
              {owlbear.role === "GM" ? (
                <>
                  <div className="page-heading">
                    <div>
                      <div className="eyebrow">GAME MASTER WORKSPACE / OWLBEAR ROOM</div>
                      <h1>DM Table</h1>
                      <p>Your table overview and quick access to the tools you use to prepare and run a session.</p>
                    </div>
                    <div className="heading-actions">
                      <span className="edition-chip">GM ACCESS</span>
                    </div>
                  </div>

                  <section className="dm-welcome-panel">
                    <div className="dm-welcome-copy">
                      <span className="eyebrow">THE TABLE IS YOURS</span>
                      <h2>Welcome, Game Master</h2>
                      <p>This workspace is visible only when Owlbear identifies your room role as GM. Player accounts are sent to the Character area.</p>
                    </div>
                    <div className="dm-room-status">
                      <span className="dm-status-mark">✦</span>
                      <strong>Owlbear room</strong>
                      <span><i /> Connected as GM</span>
                    </div>
                  </section>

                  <div className="dm-summary-grid">
                    <article className="dm-summary-card">
                      <span>CHARACTERS</span>
                      <strong>{characters.length}</strong>
                      <small>Saved in this browser</small>
                    </article>
                    <article className="dm-summary-card">
                      <span>HOMEBREW RACES</span>
                      <strong>{races.length}</strong>
                      <small>Local content library</small>
                    </article>
                    <article className="dm-summary-card">
                      <span>RULES EDITION</span>
                      <strong>{edition}</strong>
                      <small>Selected builder ruleset</small>
                    </article>
                  </div>

                  <section className="dm-tools-panel">
                    <div className="dm-panel-heading">
                      <div>
                        <span className="eyebrow">TABLE TOOLS</span>
                        <h2>Game Master tools</h2>
                      </div>
                      <span className="dm-panel-note">Roadmap</span>
                    </div>
                    <div className="dm-tool-grid">
                      <article className="dm-tool-card">
                        <span className="dm-tool-icon">⚔</span>
                        <div><h3>Encounter & Initiative</h3><p>Encounter setup, initiative order and turn tracking.</p></div>
                        <span className="dm-tool-status">Planned</span>
                      </article>
                      <article className="dm-tool-card">
                        <span className="dm-tool-icon">♜</span>
                        <div><h3>Bestiary</h3><p>Search creatures and manage monsters for your table.</p></div>
                        <span className="dm-tool-status">Planned</span>
                      </article>
                      <article className="dm-tool-card">
                        <span className="dm-tool-icon">✎</span>
                        <div><h3>Session journal</h3><p>Keep session notes, clues and campaign reminders.</p></div>
                        <span className="dm-tool-status">Planned</span>
                      </article>
                      <article className="dm-tool-card">
                        <span className="dm-tool-icon">▤</span>
                        <div><h3>Table content</h3><p>Prepare custom rules and material for your players.</p></div>
                        <span className="dm-tool-status dm-tool-ready">Open Homebrew</span>
                        <button className="dm-tool-open" onClick={() => setPage("homebrew")}>Open</button>
                      </article>
                    </div>
                  </section>

                  <div className="dm-quick-actions">
                    <button className="button button-secondary" onClick={() => setPage("character")}>View characters</button>
                    <button className="button button-brown" onClick={() => { setPage("homebrew"); setHomebrewCategory("Races"); }}>Create homebrew content</button>
                  </div>
                </>
              ) : (
                <div className="dm-locked-panel">
                  <span className="dm-lock-icon">♙</span>
                  <h2>GM access required</h2>
                  <p>
                    DM Table can only be opened inside an Owlbear Rodeo room by a Game Master.
                    {owlbear.available && owlbear.ready
                      ? " Your current room role is Player."
                      : " Open this extension from an Owlbear room to verify your role."}
                  </p>
                  <button className="button button-secondary" onClick={() => setPage("character")}>Go to Character</button>
                </div>
              )}
            </section>
          )}

          {page === "builder" && (
            <section className="page-section builder-wizard">
              {builderStep === "rules" ? (
                <div className="rules-step">
                  <div className="rules-step-marker"><span>1</span> Rules</div>
                  <section className="rules-intro-panel">
                    <h1>Which rules are you playing?</h1>
                    <p>
                      Pick the edition your table uses. The builder, the sheet and item prices all follow it.
                      You can change it until you finish building; after that it’s fixed.
                    </p>
                  </section>

                  <div className="rules-edition-grid" role="group" aria-label="Choose rules edition">
                    <button
                      type="button"
                      className={rulesChoice === "2024" ? "rules-edition-card selected" : "rules-edition-card"}
                      aria-pressed={rulesChoice === "2024"}
                      onClick={() => { setRulesChoice("2024"); setEdition("2024"); }}
                    >
                      <span className="rules-edition-title">5.5e — 2024 rules</span>
                      <span className="rules-edition-description">
                        The 2024 Player’s Handbook and the books built on it. Your background sets your
                        ability score increases and gives you an Origin feat, every class picks its subclass
                        at 3rd level, and martial characters get Weapon Mastery.
                      </span>
                      <span className="rules-edition-selected">{rulesChoice === "2024" ? "✓ Selected" : "Select 2024 rules"}</span>
                    </button>

                    <button
                      type="button"
                      className={rulesChoice === "2014" ? "rules-edition-card selected" : "rules-edition-card"}
                      aria-pressed={rulesChoice === "2014"}
                      onClick={() => { setRulesChoice("2014"); setEdition("2014"); }}
                    >
                      <span className="rules-edition-title">5e — 2014 rules</span>
                      <span className="rules-edition-description">
                        The original fifth edition: the 2014 Player’s Handbook plus Xanathar’s, Tasha’s,
                        Monsters of the Multiverse and the setting books. Your race sets your ability
                        score increases.
                      </span>
                      <span className="rules-edition-selected">{rulesChoice === "2014" ? "✓ Selected" : "Select 2014 rules"}</span>
                    </button>
                  </div>

                  <div className="rules-step-footer">
                    <button className="button button-outline" onClick={() => setPage("character")}>← Back</button>
                    <span className="rules-step-hint">
                      {rulesChoice ? (rulesChoice === "2024" ? "5.5e — 2024" : "5e — 2014") + " selected" : "Finish this step to continue"}
                    </span>
                    <button
                      className="button button-brown"
                      disabled={!rulesChoice}
                      onClick={() => { if (rulesChoice) { setEdition(rulesChoice); setBuilderStep("race"); } }}
                    >
                      Next →
                    </button>
                  </div>
                </div>
              ) : (
                <>
              <div className="builder-progress">
                <button className="builder-progress-step completed" onClick={() => setBuilderStep("rules")}><span>1</span> Rules</button>
                <span className="builder-progress-line" />
                <span className="builder-progress-step current"><span>2</span> Ancestry</span>
                <span className="builder-progress-note">More creation steps will be added to this flow.</span>
              </div>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">PLAYER WORKSPACE / CHARACTER CREATION</div>
                  <h1>Character Builder</h1>
                  <p>Build a character from structured content. Choices are checked by the rules engine before saving.</p>
                </div>
                <div className="heading-actions">
                  <span className="edition-chip">RULESET {edition}</span>
                  <button className="button button-secondary" onClick={() => setBuilderStep("rules")}>← Rules</button>
                  <button className="button button-secondary" onClick={() => importInput.current?.click()}>Import race data</button>
                </div>
              </div>
              <div className="builder-grid">
                <section className="panel race-panel">
                  <div className="panel-heading">
                    <div><span className="eyebrow">STEP 02 / ANCESTRY</span><h2>Choose a race</h2></div>
                    <span className="count-pill">{races.length} available</span>
                  </div>
                  <input
                    className="search-input"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search races..."
                    aria-label="Search races"
                  />
                  {filteredRaces.length ? (
                    <div className="race-list">
                      {filteredRaces.map((race) => (
                        <button
                          key={race.id}
                          className={selectedRaceId === race.id ? "race-list-item selected" : "race-list-item"}
                          onClick={() => { setSelectedRaceId(race.id); setSelections({}); }}
                        >
                          <span className="race-initial">{race.name.slice(0, 1).toUpperCase()}</span>
                          <span className="race-list-copy"><strong>{race.name}</strong><small>{race.source || "Unspecified source"}</small></span>
                          <span className="row-chevron">›</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="empty-state compact">
                      <div className="empty-icon">⌕</div>
                      <strong>No race data yet</strong>
                      <p>Import the race JSON from your reference archive or create a homebrew race.</p>
                      <button className="button button-primary" onClick={() => importInput.current?.click()}>Import races.json</button>
                      <button className="text-button" onClick={startNewRace}>Create a homebrew race</button>
                    </div>
                  )}
                </section>

                <section className="panel detail-panel">
                  {selectedRace ? (
                    <>
                      <div className="race-detail-heading">
                        <div>
                          <span className="eyebrow">ANCESTRY PROFILE</span>
                          <h2>{selectedRace.name}</h2>
                          <p>{selectedRace.source || "Source not specified"}</p>
                        </div>
                        <button className="icon-button" onClick={() => editRace(selectedRace)} title="Edit this race">✎</button>
                      </div>
                      <div className="stat-tags">
                        <span>{selectedRace.size}</span>
                        <span>{selectedRace.speed} ft. speed</span>
                        {selectedRace.languages.fixed.length > 0 && <span>{selectedRace.languages.fixed.join(" · ")}</span>}
                        {selectedRace.languages.choose > 0 && <span>+{selectedRace.languages.choose} language choice(s)</span>}
                        {selectedRace.edition && <span>{selectedRace.edition === "both" ? "2014 + 2024" : selectedRace.edition}</span>}
                      </div>
                      {selectedRace.description && <p className="race-description">{selectedRace.description}</p>}
                      {selectedRace.asiChoice && (() => {
                        const keys = asiChoiceKeys(selectedRace);
                        const choice = selectedRace.asiChoice;
                        const mode = selections[keys.mode]?.[0] ?? "spread";
                        const selected = selections[keys.spread] ?? [];
                        const count = Math.max(1, Number(choice.count) || 1);
                        const amount = Number(choice.amount ?? 1);
                        const splitMode = choice.flexible === "split-or-even";
                        return (
                          <section className="asi-choice-card">
                            <div className="choice-group-heading">
                              <div><span className="eyebrow">ABILITY SCORE INCREASE</span><h4>Choose your ability increases</h4></div>
                              <span className="choice-rule">{splitMode ? "+2 / +1 or +1 × 3" : `+${amount} to ${count}`}</span>
                            </div>
                            {splitMode && (
                              <div className="asi-mode-toggle">
                                <label><input type="radio" name={keys.mode} checked={mode === "spread"} onChange={() => setSelections((current) => ({ ...current, [keys.mode]: ["spread"], [keys.primary]: [], [keys.secondary]: [] }))} /> +1 to three different abilities</label>
                                <label><input type="radio" name={keys.mode} checked={mode === "split"} onChange={() => setSelections((current) => ({ ...current, [keys.mode]: ["split"], [keys.spread]: [] }))} /> +2 to one ability and +1 to another</label>
                              </div>
                            )}
                            {splitMode && mode === "split" ? (
                              <div className="asi-split-fields">
                                <label className="field"><span>ABILITY THAT GAINS +2</span><select value={selections[keys.primary]?.[0] ?? ""} onChange={(event) => handleChoiceChange(keys.primary, event.target.value ? [event.target.value] : [])}><option value="">Choose ability...</option>{ABILITIES.map((ability) => <option key={ability} value={ability}>{abilityLabels[ability]}</option>)}</select></label>
                                <label className="field"><span>ABILITY THAT GAINS +1</span><select value={selections[keys.secondary]?.[0] ?? ""} onChange={(event) => handleChoiceChange(keys.secondary, event.target.value ? [event.target.value] : [])}><option value="">Choose a different ability...</option>{ABILITIES.filter((ability) => ability !== selections[keys.primary]?.[0]).map((ability) => <option key={ability} value={ability}>{abilityLabels[ability]}</option>)}</select></label>
                              </div>
                            ) : (
                              <div className="asi-ability-grid">
                                {ABILITIES.map((ability) => {
                                  const checked = selected.includes(ability);
                                  return <label className={checked ? "asi-ability checked" : "asi-ability"} key={ability}>
                                    <input type="checkbox" checked={checked} disabled={!checked && selected.length >= count} onChange={(event) => handleChoiceChange(keys.spread, event.target.checked ? [...selected, ability] : selected.filter((item) => item !== ability))} />
                                    <span>{ability.toUpperCase()}</span><strong>{abilityLabels[ability]}</strong><small>+{amount}</small>
                                  </label>;
                                })}
                              </div>
                            )}
                          </section>
                        );
                      })()}
                      <div className="divider-label"><span>RACIAL TRAITS</span></div>
                      <div className="trait-stack">
                        {selectedRace.traits.map((trait, index) => {
                          const groups = trait.choiceGroups ?? [];
                          const key = traitPath(trait, index);
                          return (
                            <article className="trait-card" key={key}>
                              <div className="trait-card-heading">
                                <h3>{trait.name || `Trait ${index + 1}`}</h3>
                                {groups.length > 0 && <span className="choice-count">{groups.length} choice group(s)</span>}
                              </div>
                              {trait.text && <p>{trait.text}</p>}
                              <LegacyTraitTables value={trait.tables} />
                              {groups.map((group) => (
                                <ChoiceGroupField
                                  key={group.id}
                                  group={group}
                                  path={[key]}
                                  selections={selections}
                                  onChange={handleChoiceChange}
                                />
                              ))}
                            </article>
                          );
                        })}
                        {!selectedRace.traits.length && <p className="muted-copy">No traits defined for this record.</p>}
                      </div>
                      <div className="divider-label"><span>DERIVED FROM SELECTIONS</span></div>
                      <div className="derived-grid">
                        {ABILITIES.map((ability) => (
                          <div className="derived-stat" key={ability}>
                            <span>{ability.toUpperCase()}</span>
                            <strong>{derived?.abilities[ability] ?? 10}</strong>
                          </div>
                        ))}
                        <div className="derived-stat">
                          <span>SPEED</span><strong>{derived?.speed ?? selectedRace.speed}<small> ft.</small></strong>
                        </div>
                      </div>
                      {derived && (derived.defenses.length > 0 || derived.skills.length > 0 || derived.grantedContent.length > 0) && (
                        <div className="grant-summary">
                          {[...derived.defenses, ...derived.skills.map((skill) => `Skill: ${skill}`), ...derived.grantedContent.map((item) => `${item.type}: ${item.value}`)].map((item) => <span key={item}>{item}</span>)}
                        </div>
                      )}
                      {choiceErrors.length > 0 && (
                        <div className="validation-box">
                          <strong>Choice validation</strong>
                          {choiceErrors.map((error) => <p key={error.key}>{error.message}</p>)}
                        </div>
                      )}
                      <div className="builder-footer">
                        <label className="character-name-field">
                          <span>CHARACTER NAME</span>
                          <input value={characterName} onChange={(event) => setCharacterName(event.target.value)} />
                        </label>
                        <button className="button button-primary" disabled={choiceErrors.length > 0} onClick={saveCharacter}>Save character build <span>→</span></button>
                      </div>
                    </>
                  ) : (
                    <div className="empty-state detail-empty">
                      <div className="empty-icon">◈</div>
                      <h2>Start with your content library</h2>
                      <p>Import <code>play5e.net/data/races.json</code> from the extracted FULL.zip archive, or create your own race definition.</p>
                      <div className="empty-actions">
                        <button className="button button-primary" onClick={() => importInput.current?.click()}>Import race JSON</button>
                        <button className="button button-secondary" onClick={startNewRace}>Create race</button>
                      </div>
                    </div>
                  )}
                </section>
              </div>
              <div className="saved-strip">
                <div><span className="eyebrow">RECENT BUILDS</span><strong>{characters.length} saved character(s)</strong></div>
                <div className="saved-list">
                  {characters.slice(0, 4).map((character) => (
                    <span className="saved-chip" key={character.id}>{character.name}<small>{character.edition}</small></span>
                  ))}
                  {!characters.length && <span className="muted-copy">Your saved character builds will appear here.</span>}
                </div>
              </div>
                  </>
              )}
            </section>
          )}

          {page === "homebrew" && (
            <section className="page-section homebrew-page">
              <header className="homebrew-heading">
                <div>
                  <h1>Homebrew</h1>
                  <p>Anything you make here shows up in the builder and on your sheet next to the official content (creatures in the DM Table Corner), and is saved on this device.</p>
                </div>
                <div className="homebrew-actions">
                  <button className="button button-outline" onClick={() => downloadJson("homebrew-library.json", { races })}>Export file</button>
                  <button className="button button-outline" onClick={() => importInput.current?.click()}>Import file</button>
                  <button className="button button-outline" onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(JSON.stringify({ races }, null, 2));
                      setNotice("Homebrew JSON copied to clipboard.");
                    } catch {
                      setNotice("Clipboard access was blocked. Use Export file instead.");
                    }
                  }}>Copy as JSON</button>
                  <button className="button button-outline" onClick={async () => {
                    try {
                      const raw = await navigator.clipboard.readText();
                      const parsed: unknown = JSON.parse(raw);
                      const result = importRaceData(parsed);
                      if (!result.races.length) {
                        setNotice(result.message ?? "Clipboard did not contain valid race data.");
                        return;
                      }
                      setRaces((current) => result.races.reduce(upsertRace, current));
                      setNotice("Pasted " + result.races.length + " race record(s) from JSON.");
                    } catch {
                      setNotice("Clipboard permission was denied or the clipboard does not contain valid JSON.");
                    }
                  }}>Paste JSON</button>
                </div>
              </header>

              <nav className="homebrew-categories" aria-label="Homebrew categories">
                {["Races", "Backgrounds", "Feats", "Spells", "Actions", "Weapons & gear", "Magic items", "Creatures", "Classes", "Subclasses"].map((category) => (
                  <button
                    key={category}
                    className={homebrewCategory === category ? "category-chip active" : "category-chip"}
                    onClick={() => setHomebrewCategory(category)}
                  >{category}</button>
                ))}
              </nav>

              <section className="homebrew-list-panel">
                <header className="homebrew-list-header">
                  <div>
                    <h2>{homebrewCategory}</h2>
                    <p>{homebrewCategory === "Races"
                      ? "Size, speed, languages, traits, and effects like ability score changes or proficiencies."
                      : "Create and manage your homebrew " + homebrewCategory.toLowerCase() + " content."}</p>
                  </div>
                  {homebrewCategory === "Races" && (
                    <button className="button button-brown" onClick={startNewRace}>＋ New race</button>
                  )}
                </header>

                {homebrewCategory === "Races" ? (
                  races.length ? (
                    <div className="homebrew-entry-list">
                      {races.map((race) => (
                        <article className="homebrew-entry" key={race.id}>
                          <div className="homebrew-entry-copy">
                            <strong>{race.name}</strong>
                            <small>{race.source || "Homebrew"} · {race.size} · {race.speed} ft. · {race.traits.length} trait(s)</small>
                          </div>
                          <div className="homebrew-entry-actions">
                            <button className="text-button" onClick={() => editRace(race)}>Edit</button>
                            <button className="text-button danger-text" onClick={() => {
                              setRaces((current) => current.filter((item) => item.id !== race.id));
                              if (selectedRaceId === race.id) setSelectedRaceId("");
                            }}>Delete</button>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <div className="homebrew-empty">Nothing yet.</div>
                  )
                ) : (
                  <div className="homebrew-empty">
                    This category is not implemented yet. The next content editors will reuse the same choice and rules engines.
                  </div>
                )}
              </section>

              {raceEditorOpen && (
                <div className="race-modal-backdrop" onMouseDown={(event) => {
                  if (event.target === event.currentTarget) setRaceEditorOpen(false);
                }}>
                  <section className="race-editor-modal" role="dialog" aria-modal="true" aria-labelledby="race-modal-title">
                    <header className="race-modal-header">
                      <h2 id="race-modal-title">{editing ? "Edit " + (draft.name || "race") : "New race"}</h2>
                      <button className="modal-close" aria-label="Close editor" onClick={() => setRaceEditorOpen(false)}>×</button>
                    </header>
                    <div className="race-modal-scroll">
                      <div className="editor-main">
                                        <section className="panel editor-panel">
                                          <div className="panel-heading"><div><span className="eyebrow">01 / CORE DEFINITION</span><h2>Race identity</h2></div><span className="step-number">01</span></div>
                                          <div className="form-grid two">
                                            <label className="field"><span>RACE NAME <b>*</b></span><input value={draft.name} onChange={(event) => updateDraft("name", event.target.value)} placeholder="e.g. Clockwork Kin" /></label>
                                            <label className="field"><span>SOURCE</span><input value={draft.source} onChange={(event) => updateDraft("source", event.target.value)} placeholder="Homebrew" /></label>
                                          </div>
                                          <label className="field"><span>RULES EDITION</span><select value={draft.edition ?? "both"} onChange={(event) => updateDraft("edition", event.target.value as RaceDefinition["edition"])}><option value="both">Both editions</option><option value="2014">2014</option><option value="2024">2024</option></select></label>
                                          <div className="form-grid two">
                                            <label className="field"><span>SIZE</span><select value={draft.size} onChange={(event) => updateDraft("size", event.target.value as RaceDefinition["size"])}>{["Tiny", "Small", "Medium", "Large", "Huge"].map((size) => <option key={size}>{size}</option>)}</select></label>
                                            <label className="field"><span>WALKING SPEED (FT.)</span><input type="number" min="0" max="120" step="5" value={draft.speed} onChange={(event) => updateDraft("speed", Math.max(0, Number(event.target.value) || 0))} /></label>
                                          </div>
                                          <div className="form-grid two">
                                            <label className="field"><span>LANGUAGES IT KNOWS</span><input value={draft.languages.fixed.join(", ")} onChange={(event) => updateDraft("languages", { ...draft.languages, fixed: event.target.value.split(",").map((value) => value.trim()).filter(Boolean) })} placeholder="Common" /></label>
                                            <label className="field"><span>EXTRA LANGUAGES TO CHOOSE</span><input type="number" min="0" max="10" value={draft.languages.choose} onChange={(event) => updateDraft("languages", { ...draft.languages, choose: Math.max(0, Number(event.target.value) || 0) })} /></label>
                                          </div>
                                          <label className="field"><span>DESCRIPTION</span><textarea rows={4} value={draft.description} onChange={(event) => updateDraft("description", event.target.value)} placeholder="Describe this ancestry and its place in the world..." /></label>
                                        </section>
                      
                                        <section className="panel editor-panel">
                                          <div className="panel-heading">
                                            <div><span className="eyebrow">02 / FEATURES & TRAITS</span><h2>Traits</h2><p className="panel-subtitle">Shown in the builder and on the sheet’s Features tab. Add optional player choices and effects.</p></div>
                                            <button className="button button-secondary small" onClick={addTrait}>＋ Add a trait</button>
                                          </div>
                                          {draft.traits.map((trait, traitIndex) => (
                                            <article className="trait-editor" key={traitPath(trait, traitIndex)}>
                                              <div className="trait-editor-top">
                                                <span className="trait-index">TRAIT {String(traitIndex + 1).padStart(2, "0")}</span>
                                                <button className="remove-button" onClick={() => removeTrait(traitIndex)}>Remove</button>
                                              </div>
                                              <label className="field"><span>TRAIT NAME</span><input value={trait.name} onChange={(event) => updateTrait(traitIndex, { name: event.target.value })} placeholder="e.g. Arcane Adaptation" /></label>
                                              <label className="field"><span>DESCRIPTION / RULE TEXT</span><textarea rows={3} value={trait.text} onChange={(event) => updateTrait(traitIndex, { text: event.target.value })} placeholder="Describe what the trait does..." /></label>
                                              <div className="choice-editor-heading">
                                                <div><strong>Player choices</strong><small>Define how many options can be selected.</small></div>
                                                <button className="text-button" onClick={() => addChoiceGroup(traitIndex)}>＋ Add choice group</button>
                                              </div>
                                              {(trait.choiceGroups ?? []).map((group, groupIndex) => (
                                                <div className="choice-editor" key={group.id}>
                                                  <div className="choice-editor-header">
                                                    <label className="field grow"><span>CHOICE GROUP LABEL</span><input value={group.label} onChange={(event) => updateChoiceGroup(traitIndex, groupIndex, { label: event.target.value })} /></label>
                                                    <button className="remove-button" onClick={() => removeChoiceGroup(traitIndex, groupIndex)}>Remove group</button>
                                                  </div>
                                                  <div className="form-grid three compact-grid">
                                                    <label className="field"><span>SELECTION TYPE</span><select value={group.selection.type} onChange={(event) => updateChoiceGroup(traitIndex, groupIndex, { selection: { ...group.selection, type: event.target.value as "single" | "multiple", max: event.target.value === "single" ? 1 : Math.max(1, group.selection.max) } })}><option value="single">Single</option><option value="multiple">Multiple</option></select></label>
                                                    <label className="field"><span>MINIMUM</span><input type="number" min="0" max={group.options.length} value={group.selection.min} onChange={(event) => updateChoiceGroup(traitIndex, groupIndex, { selection: { ...group.selection, min: Math.max(0, Number(event.target.value) || 0), max: Math.max(Number(event.target.value) || 0, group.selection.max) } })} /></label>
                                                    <label className="field"><span>MAXIMUM</span><input type="number" min="0" max={group.options.length} value={group.selection.max} onChange={(event) => updateChoiceGroup(traitIndex, groupIndex, { selection: { ...group.selection, max: Math.max(group.selection.min, Number(event.target.value) || 0) } })} /></label>
                                                  </div>
                                                  <div className="option-editor-list">
                                                    {group.options.map((option, optionIndex) => {
                                                      const abilityEffect = option.effects?.find((effect) => effect.type === "ability");
                                                      return (
                                                        <div className="option-editor" key={option.id}>
                                                          <div className="option-title"><span>OPTION {optionIndex + 1}</span><input value={option.label} onChange={(event) => updateChoiceOption(traitIndex, groupIndex, optionIndex, { label: event.target.value })} placeholder="Option name" /></div>
                                                          <input className="option-description" value={option.description ?? ""} onChange={(event) => updateChoiceOption(traitIndex, groupIndex, optionIndex, { description: event.target.value })} placeholder="Optional explanation shown to the player" />
                                                          <div className="option-effect-row">
                                                            <span>GRANTED ABILITY EFFECT</span>
                                                            <select value={String(abilityEffect?.target ?? "")} onChange={(event) => {
                                                              const effects = (option.effects ?? []).filter((effect) => effect.type !== "ability");
                                                              if (event.target.value) effects.push({ id: abilityEffect?.id ?? createId("effect"), type: "ability", target: event.target.value, amount: abilityEffect?.amount ?? 1 });
                                                              updateChoiceOption(traitIndex, groupIndex, optionIndex, { effects });
                                                            }}>
                                                              <option value="">No ability modifier</option>
                                                              {ABILITIES.map((ability) => <option key={ability} value={ability}>{abilityLabels[ability]}</option>)}
                                                            </select>
                                                            <input aria-label="Ability modifier amount" type="number" value={Number(abilityEffect?.amount ?? 1)} disabled={!abilityEffect} onChange={(event) => {
                                                              const effects = [...(option.effects ?? [])].map((effect) => effect.id === abilityEffect?.id ? { ...effect, amount: Number(event.target.value) || 0 } : effect);
                                                              updateChoiceOption(traitIndex, groupIndex, optionIndex, { effects });
                                                            }} />
                                                          </div>
                                                        </div>
                                                      );
                                                    })}
                                                  </div>
                                                  <button className="text-button add-option" onClick={() => addChoiceOption(traitIndex, groupIndex)}>＋ Add option</button>
                                                </div>
                                              ))}
                                              {!(trait.choiceGroups ?? []).length && <p className="muted-copy no-choice-copy">No choice group attached to this trait.</p>}
                                            </article>
                                          ))}
                                          {!draft.traits.length && <div className="inline-empty">No traits added. Add a trait to define what this race can do.</div>}
                                        </section>
                      
                                        <section className="panel editor-panel">
                                          <div className="panel-heading"><div><span className="eyebrow">03 / MECHANICAL RULES</span><h2>Effects</h2><p className="panel-subtitle">Applied automatically to the character: ability scores, skills, proficiencies, defenses and more.</p></div>
                                            <select className="effect-add-select" aria-label="Add an effect" defaultValue="" onChange={(event) => { if (event.target.value) addRaceEffect(event.target.value as MechanicalEffect["type"]); event.currentTarget.value = ""; }}>
                                              <option value="">＋ Add an effect...</option>
                                              <option value="ability">Ability modifier</option>
                                              <option value="abilityScore">Set ability score</option>
                                              <option value="skill">Skill proficiency</option>
                                              <option value="save">Saving throw</option>
                                              <option value="proficiency">Proficiency or language</option>
                                              <option value="defense">Resistance / immunity</option>
                                              <option value="stat">AC, speed, initiative or HP</option>
                                              <option value="bonus">Roll bonus</option>
                                              <option value="feat">Grant a feat</option>
                                              <option value="spell">Grant a spell</option>
                                              <option value="action">Grant an action</option>
                                            </select>
                                          </div>
                                          <div className="asi-editor-block">
                                            <div className="choice-editor-heading">
                                              <div><strong>Ability score choice</strong><small>Offer a player a structured ability increase instead of a fixed modifier.</small></div>
                                              {!draft.asiChoice && <button className="text-button" onClick={() => updateDraft("asiChoice", { count: 3, amount: 1, flexible: "split-or-even" })}>＋ Add ASI choice</button>}
                                            </div>
                                            {draft.asiChoice && (
                                              <>
                                                <div className="form-grid three compact-grid">
                                                  <label className="field"><span>HOW MANY ABILITIES</span><input type="number" min="1" max="6" value={draft.asiChoice.count} disabled={draft.asiChoice.flexible === "split-or-even"} onChange={(event) => updateDraft("asiChoice", { ...draft.asiChoice!, count: Math.max(1, Math.min(6, Number(event.target.value) || 1)) })} /></label>
                                                  <label className="field"><span>INCREASE PER ABILITY</span><input type="number" min="1" max="3" value={draft.asiChoice.amount} disabled={draft.asiChoice.flexible === "split-or-even"} onChange={(event) => updateDraft("asiChoice", { ...draft.asiChoice!, amount: Math.max(1, Math.min(3, Number(event.target.value) || 1)) })} /></label>
                                                  <label className="field"><span>CHOICE FORMAT</span><select value={draft.asiChoice.flexible === "split-or-even" ? "split-or-even" : "fixed"} onChange={(event) => updateDraft("asiChoice", event.target.value === "split-or-even" ? { count: 3, amount: 1, flexible: "split-or-even" } : { count: 2, amount: 1 })}><option value="fixed">Choose N different abilities</option><option value="split-or-even">+2/+1 or +1 to three</option></select></label>
                                                </div>
                                                <div className="asi-editor-actions"><span className="muted-copy">{draft.asiChoice.flexible === "split-or-even" ? "Player chooses either +2/+1 or +1 to three different abilities." : `Player chooses ${draft.asiChoice.count} different abilities, each gaining +${draft.asiChoice.amount}.`}</span><button className="remove-button" onClick={() => updateDraft("asiChoice", null)}>Remove ASI choice</button></div>
                                              </>
                                            )}
                                          </div>
                                          {(draft.effects ?? []).map((effect) => {
                                            const grantsContent = effect.type === "feat" || effect.type === "spell" || effect.type === "action";
                                            const hasAmount = effect.type === "ability" || effect.type === "abilityScore" || effect.type === "stat" || effect.type === "bonus";
                                            return (
                                              <div className="effect-editor-row" key={effect.id}>
                                                <select aria-label="Effect type" value={effect.type} onChange={(event) => updateRaceEffect(effect.id, { type: event.target.value as MechanicalEffect["type"] })}>
                                                  <option value="ability">Ability modifier</option>
                                                  <option value="abilityScore">Set ability score</option>
                                                  <option value="skill">Skill</option>
                                                  <option value="save">Saving throw</option>
                                                  <option value="proficiency">Proficiency</option>
                                                  <option value="defense">Defense</option>
                                                  <option value="stat">Stat</option>
                                                  <option value="bonus">Bonus</option>
                                                  <option value="feat">Feat</option>
                                                  <option value="spell">Spell</option>
                                                  <option value="action">Action</option>
                                                </select>
                                                {grantsContent ? (
                                                  <input aria-label="Granted content" value={String(effect.value ?? "")} placeholder="Content name" onChange={(event) => updateRaceEffect(effect.id, { value: event.target.value })} />
                                                ) : (
                                                  <input aria-label="Effect target" value={effect.target ?? ""} placeholder="Target" onChange={(event) => updateRaceEffect(effect.id, { target: event.target.value })} />
                                                )}
                                                {hasAmount && <input aria-label="Effect amount" type="number" value={Number(effect.amount ?? 0)} onChange={(event) => updateRaceEffect(effect.id, { amount: Number(event.target.value) || 0 })} />}
                                                {effect.type === "defense" && (
                                                  <select aria-label="Defense type" value={effect.subtype ?? "Resistance"} onChange={(event) => updateRaceEffect(effect.id, { subtype: event.target.value })}>
                                                    <option>Resistance</option><option>Immunity</option><option>Vulnerability</option><option>Condition Immunity</option>
                                                  </select>
                                                )}
                                                <button className="remove-button" onClick={() => removeRaceEffect(effect.id)}>Remove</button>
                                              </div>
                                            );
                                          })}
                                          {!(draft.effects ?? []).length && <p className="muted-copy no-choice-copy">No effects yet.</p>}
                                          <p className="preserve-note">Imported fields not displayed in this editor (such as legacy choice tables and subrace metadata) are retained when saving.</p>
                                        </section>
                                      </div>
                    </div>
                    <footer className="race-modal-footer">
                      <button className="button button-outline" onClick={() => setRaceEditorOpen(false)}>Cancel</button>
                      <button className="button button-brown" onClick={saveDraft}>Save</button>
                    </footer>
                  </section>
                </div>
              )}
            </section>
          )}

          {page === "character" && (
            <section className="page-section character-page">
              <div className="character-page-heading">
                <h1>Your characters</h1>
                <div className="character-toolbar">
                  <button className="button button-secondary" onClick={() => characterImportInput.current?.click()}>Import</button>
                  <button className="button button-secondary" onClick={backupCharacters} disabled={!characters.length}>Back up all</button>
                  <button className="button button-brown" onClick={startNewCharacter}>+ New character</button>
                  <button className="button button-outline" onClick={() => setNotice("Account sign-in and cloud sync are not available yet. Use Back up all to move characters between devices.")}>Sign in</button>
                </div>
              </div>

              {characters.length ? (
                <div className="character-grid">
                  {characters.map((character) => {
                    const race = races.find((item) => item.id === character.raceId);
                    const savedDate = new Date(character.createdAt);
                    return (
                      <article className="character-card" key={character.id}>
                        <div className="character-card-emblem">{character.name.slice(0, 1).toUpperCase()}</div>
                        <div className="character-card-copy">
                          <h2>{character.name}</h2>
                          <p>{race?.name ?? "Race data unavailable"} · {character.edition} rules</p>
                          <small>Saved {Number.isNaN(savedDate.getTime()) ? "recently" : savedDate.toLocaleDateString()}</small>
                        </div>
                        <div className="character-card-actions">
                          <button className="button button-brown small" onClick={() => openSavedCharacter(character)}>Continue</button>
                          <button className="text-button" onClick={() => downloadJson(`5e-character-${slugify(character.name) || "character"}.json`, character)}>Export</button>
                          <button className="text-button danger-text" onClick={() => deleteCharacter(character.id)}>Delete</button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <section className="character-empty-panel">
                  <svg className="character-compass" viewBox="0 0 100 100" role="img" aria-label="Compass rose">
                    <circle cx="50" cy="50" r="37" fill="none" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2.5 3" />
                    <circle cx="50" cy="50" r="25" fill="none" stroke="currentColor" strokeWidth="1.1" />
                    <path d="M50 4 56 44 96 50 56 56 50 96 44 56 4 50 44 44Z" fill="none" stroke="currentColor" strokeWidth="1.7" />
                    <path d="M50 18 54 50 50 82 46 50Z M18 50 50 46 82 50 50 54Z" fill="currentColor" opacity=".25" />
                    <path d="M50 4 50 96 M4 50 96 50 M22 22 78 78 M78 22 22 78" stroke="currentColor" strokeWidth=".8" />
                    <circle cx="50" cy="50" r="4" fill="none" stroke="currentColor" strokeWidth="1.4" />
                  </svg>
                  <h2>No characters yet</h2>
                  <button className="button button-brown" onClick={startNewCharacter}>Build a character</button>
                </section>
              )}

              <div className="character-info-link-wrap">
                <button className="character-info-link" onClick={() => setShowCharacterInfo((value) => !value)}>
                  {showCharacterInfo ? "Hide builder information" : "What this builder does"}
                </button>
              </div>
              {showCharacterInfo && (
                <div className="character-info-panel">
                  <strong>Character creation workspace</strong>
                  <p>
                    This version saves character names, rules edition, selected race and race-choice selections.
                    The builder is still being expanded; class progression, equipment, spells and the complete character sheet are not active yet.
                  </p>
                  <p>Characters and backups are stored in this browser. Sign-in and cloud sync are not active.</p>
                </div>
              )}
            </section>
          )}


        </div>
      </main>
      <input ref={importInput} className="visually-hidden" type="file" accept=".json,application/json" onChange={handleImport} />
      <input ref={characterImportInput} className="visually-hidden" type="file" accept=".json,application/json" onChange={handleCharacterImport} />
    </div>
  );
}

export default App;
