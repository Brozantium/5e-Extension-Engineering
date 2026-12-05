import {
  createId,
  slugify,
  type ChoiceGroup,
  type ChoiceOption,
  type RaceDefinition,
  type SavedCharacter,
} from "../domain/content";

const RACE_KEY = "fivee-engineering.races.v1";
const CHARACTER_KEY = "fivee-engineering.characters.v1";
const ABILITY_KEYS = new Set(["str", "dex", "con", "int", "wis", "cha"]);

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function loadRaces(): RaceDefinition[] {
  return readJson<RaceDefinition[]>(RACE_KEY, []);
}

export function saveRaces(races: RaceDefinition[]): void {
  localStorage.setItem(RACE_KEY, JSON.stringify(races));
}

export function loadCharacters(): SavedCharacter[] {
  return readJson<SavedCharacter[]>(CHARACTER_KEY, []);
}

export function saveCharacters(characters: SavedCharacter[]): void {
  localStorage.setItem(CHARACTER_KEY, JSON.stringify(characters));
}

function legacyChoiceGroup(
  trait: Record<string, unknown>,
  traitIndex: number,
): ChoiceGroup | null {
  const choice = trait.choice;
  if (!choice || typeof choice !== "object") return null;

  const rawChoice = choice as Record<string, unknown>;
  if (!Array.isArray(rawChoice.options) || rawChoice.options.length === 0) return null;

  const traitName = typeof trait.name === "string" ? trait.name : `Trait ${traitIndex + 1}`;
  const groupId = `legacy-choice-${traitIndex}-${slugify(traitName) || "trait"}`;

  const options: ChoiceOption[] = rawChoice.options.flatMap((rawOption, optionIndex) => {
    if (!rawOption || typeof rawOption !== "object") return [];
    const option = rawOption as Record<string, unknown>;
    const label = typeof option.label === "string" && option.label.trim()
      ? option.label.trim()
      : `Option ${optionIndex + 1}`;
    const fields =
      option.fields && typeof option.fields === "object"
        ? (option.fields as Record<string, unknown>)
        : {};
    const fieldSummary = Object.entries(fields)
      .map(([key, value]) => `${key}: ${String(value)}`)
      .join(" · ");
    const description = [
      typeof option.text === "string" ? option.text.trim() : "",
      fieldSummary,
    ].filter(Boolean).join("\n");

    const asi =
      option.asi && typeof option.asi === "object"
        ? (option.asi as Record<string, unknown>)
        : {};
    const effects = Object.entries(asi)
      .filter(([ability, amount]) => ABILITY_KEYS.has(ability) && Number.isFinite(Number(amount)))
      .map(([ability, amount]) => ({
        id: `legacy-${traitIndex}-${optionIndex}-${ability}`,
        type: "ability" as const,
        target: ability,
        amount: Number(amount),
      }));

    return [{
      id: `legacy-option-${traitIndex}-${optionIndex}-${slugify(label) || "option"}`,
      label,
      description,
      effects,
      metadata: fields,
    }];
  });

  if (options.length === 0) return null;

  const customLabel = typeof rawChoice.label === "string" ? rawChoice.label.trim() : "";
  return {
    id: groupId,
    label: customLabel || `Choose an option for ${traitName}`,
    selection: { type: "single", min: 1, max: 1 },
    options,
    legacy: true,
  };
}

function normalizeRace(input: Record<string, unknown>, index: number): RaceDefinition | null {
  if (typeof input.name !== "string" || !input.name.trim()) return null;
  const id =
    typeof input.id === "string" && input.id.trim()
      ? input.id
      : slugify(input.name) || `imported-race-${index + 1}`;
  const rawTraits = Array.isArray(input.traits)
    ? input.traits.filter((trait): trait is Record<string, unknown> =>
        Boolean(trait) && typeof trait === "object",
      )
    : [];
  const traits = rawTraits.map((trait, traitIndex) => {
    const existingGroups = Array.isArray(trait.choiceGroups)
      ? (trait.choiceGroups as ChoiceGroup[])
      : [];
    const legacyGroup = legacyChoiceGroup(trait, traitIndex);
    const choiceGroups = legacyGroup && !existingGroups.some((group) => group.id === legacyGroup.id)
      ? [...existingGroups, legacyGroup]
      : existingGroups;
    return { ...trait, choiceGroups };
  });
  const rawLanguages =
    input.languages && typeof input.languages === "object"
      ? (input.languages as Record<string, unknown>)
      : {};

  return {
    ...input,
    id,
    name: input.name.trim(),
    source: typeof input.source === "string" ? input.source : "Imported",
    sources: Array.isArray(input.sources)
      ? input.sources.filter((item): item is string => typeof item === "string")
      : [typeof input.source === "string" ? input.source : "Imported"],
    description: typeof input.description === "string" ? input.description : "",
    traits: traits as RaceDefinition["traits"],
    asi: (input.asi && typeof input.asi === "object" ? input.asi : {}) as RaceDefinition["asi"],
    asiChoice: input.asiChoice && typeof input.asiChoice === "object"
      ? input.asiChoice as RaceDefinition["asiChoice"]
      : null,
    size: (typeof input.size === "string" ? input.size : "Medium") as RaceDefinition["size"],
    speed: typeof input.speed === "number" ? input.speed : 30,
    languages: {
      ...rawLanguages,
      fixed: Array.isArray(rawLanguages.fixed)
        ? rawLanguages.fixed.filter((item): item is string => typeof item === "string")
        : [],
      choose: typeof rawLanguages.choose === "number" ? rawLanguages.choose : 0,
    },
    subraces: Array.isArray(input.subraces) ? input.subraces : [],
  } as RaceDefinition;
}

export function importRaceData(raw: unknown): {
  races: RaceDefinition[];
  rejected: number;
  message?: string;
} {
  const records =
    Array.isArray(raw)
      ? raw
      : raw && typeof raw === "object" && Array.isArray((raw as { races?: unknown }).races)
        ? (raw as { races: unknown[] }).races
        : null;

  if (!records) {
    return { races: [], rejected: 0, message: "Expected a JSON array of race records." };
  }

  const races = records
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((item, index) => normalizeRace(item, index))
    .filter((race): race is RaceDefinition => race !== null);

  return {
    races,
    rejected: records.length - races.length,
    message: races.length ? undefined : "No valid race records were found.",
  };
}

export function upsertRace(
  existing: RaceDefinition[],
  race: RaceDefinition,
): RaceDefinition[] {
  const next = [...existing];
  const index = next.findIndex((item) => item.id === race.id);
  if (index >= 0) next[index] = race;
  else next.push(race);
  return next;
}

export function makeRaceId(name: string): string {
  return slugify(name) || createId("race");
}
