export type Edition = "2014" | "2024";
export type Ability = "str" | "dex" | "con" | "int" | "wis" | "cha";
export type Size = "Tiny" | "Small" | "Medium" | "Large" | "Huge";

export interface MechanicalEffect {
  id: string;
  type:
    | "ability"
    | "abilityScore"
    | "skill"
    | "save"
    | "proficiency"
    | "defense"
    | "stat"
    | "bonus"
    | "feat"
    | "spell"
    | "action";
  target?: string;
  amount?: number;
  value?: string | number | boolean;
  subtype?: string;
  operation?: "add" | "set" | "grant" | "remove";
  note?: string;
  [key: string]: unknown;
}

export interface ChoiceSelectionRule {
  type: "single" | "multiple";
  min: number;
  max: number;
}

export interface ChoiceOption {
  id: string;
  label: string;
  description?: string;
  effects?: MechanicalEffect[];
  choiceGroups?: ChoiceGroup[];
  [key: string]: unknown;
}

export interface ChoiceGroup {
  id: string;
  label: string;
  selection: ChoiceSelectionRule;
  options: ChoiceOption[];
  filter?: {
    contentType?: string;
    level?: number;
    classes?: string[];
    tags?: string[];
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export type ChoiceSelections = Record<string, string[]>;

export interface RaceTrait {
  name: string;
  text: string;
  choiceGroups?: ChoiceGroup[];
  effects?: MechanicalEffect[];
  // Retain legacy structures such as choice and tables when imported.
  [key: string]: unknown;
}

export interface AbilityScoreChoice {
  count: number;
  amount: number;
  flexible?: string;
  [key: string]: unknown;
}

export interface RaceDefinition {
  id: string;
  name: string;
  source: string;
  sources: string[];
  description: string;
  traits: RaceTrait[];
  asi: Partial<Record<Ability, number>>;
  asiChoice: AbilityScoreChoice | null;
  size: Size;
  speed: number;
  languages: {
    fixed: string[];
    choose: number;
    [key: string]: unknown;
  };
  subraces: unknown[];
  effects?: MechanicalEffect[];
  edition?: Edition | "both";
  [key: string]: unknown;
}

export interface DerivedStats {
  abilities: Record<Ability, number>;
  speed: number;
  armorClass: number;
  hitPointMaximum: number;
  initiativeBonus: number;
  skills: string[];
  savingThrows: string[];
  proficiencies: string[];
  defenses: string[];
  bonuses: Array<{ target: string; amount: number; note?: string }>;
  grantedContent: Array<{ type: "feat" | "spell" | "action"; value: string }>;
  warnings: string[];
}

export interface SavedCharacter {
  id: string;
  name: string;
  edition: Edition;
  raceId: string;
  selections: ChoiceSelections;
  createdAt: string;
}

export const ABILITIES: Ability[] = ["str", "dex", "con", "int", "wis", "cha"];

export function createId(prefix = "id"): string {
  const suffix =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  return `${prefix}-${suffix}`;
}

export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function createBlankRace(): RaceDefinition {
  return {
    id: createId("race"),
    name: "",
    source: "Homebrew",
    sources: ["Homebrew"],
    description: "",
    traits: [],
    asi: {},
    asiChoice: null,
    size: "Medium",
    speed: 30,
    languages: { fixed: ["Common"], choose: 0 },
    subraces: [],
    effects: [],
    edition: "both",
  };
}
