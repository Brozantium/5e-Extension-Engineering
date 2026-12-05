import {
  createId,
  slugify,
  type RaceDefinition,
  type SavedCharacter,
} from "../domain/content";

const RACE_KEY = "fivee-engineering.races.v1";
const CHARACTER_KEY = "fivee-engineering.characters.v1";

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

function normalizeRace(input: Record<string, unknown>, index: number): RaceDefinition | null {
  if (typeof input.name !== "string" || !input.name.trim()) return null;
  const id =
    typeof input.id === "string" && input.id.trim()
      ? input.id
      : slugify(input.name) || `imported-race-${index + 1}`;
  const traits = Array.isArray(input.traits)
    ? input.traits.filter((trait): trait is Record<string, unknown> =>
        Boolean(trait) && typeof trait === "object",
      )
    : [];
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
    asiChoice: input.asiChoice ?? null,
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
