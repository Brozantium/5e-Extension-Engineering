import {
  ABILITIES,
  type Ability,
  type DerivedStats,
  type MechanicalEffect,
  type RaceDefinition,
} from "../domain/content";

export function emptyDerivedStats(
  abilities: Record<Ability, number> = {
    str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10,
  },
  speed = 30,
): DerivedStats {
  return {
    abilities: { ...abilities },
    speed,
    armorClass: 10,
    hitPointMaximum: 0,
    initiativeBonus: 0,
    skills: [],
    savingThrows: [],
    proficiencies: [],
    defenses: [],
    bonuses: [],
    grantedContent: [],
    warnings: [],
  };
}

function addUnique(list: string[], value: string): void {
  if (value.trim() && !list.some((item) => item.toLowerCase() === value.toLowerCase())) {
    list.push(value);
  }
}

export function applyEffects(
  initial: DerivedStats,
  effects: MechanicalEffect[],
): DerivedStats {
  const result: DerivedStats = {
    ...initial,
    abilities: { ...initial.abilities },
    skills: [...initial.skills],
    savingThrows: [...initial.savingThrows],
    proficiencies: [...initial.proficiencies],
    defenses: [...initial.defenses],
    bonuses: [...initial.bonuses],
    grantedContent: [...initial.grantedContent],
    warnings: [...initial.warnings],
  };

  for (const effect of effects) {
    const target = effect.target?.trim();
    const amount = Number(effect.amount ?? effect.value ?? 0);

    switch (effect.type) {
      case "ability": {
        if (target && ABILITIES.includes(target as Ability) && Number.isFinite(amount)) {
          const key = target as Ability;
          result.abilities[key] += amount;
        } else {
          result.warnings.push(`Ignored invalid ability effect (${effect.id}).`);
        }
        break;
      }
      case "abilityScore": {
        if (target && ABILITIES.includes(target as Ability) && Number.isFinite(amount)) {
          result.abilities[target as Ability] = amount;
        } else {
          result.warnings.push(`Ignored invalid ability-score effect (${effect.id}).`);
        }
        break;
      }
      case "skill":
        if (target) addUnique(result.skills, target);
        break;
      case "save":
        if (target) addUnique(result.savingThrows, target);
        break;
      case "proficiency":
        if (target) addUnique(result.proficiencies, target);
        break;
      case "defense": {
        const label = effect.subtype ? `${effect.subtype}: ${target ?? "unspecified"}` : target;
        if (label) addUnique(result.defenses, label);
        break;
      }
      case "stat": {
        if (!target || !Number.isFinite(amount)) break;
        const operation = effect.operation ?? "add";
        if (target === "speed") {
          result.speed = operation === "set" ? amount : result.speed + amount;
        } else if (target === "ac") {
          result.armorClass = operation === "set" ? amount : result.armorClass + amount;
        } else if (target === "hpMax") {
          result.hitPointMaximum = operation === "set" ? amount : result.hitPointMaximum + amount;
        } else if (target === "initiative") {
          result.initiativeBonus = operation === "set" ? amount : result.initiativeBonus + amount;
        } else {
          result.warnings.push(`Unknown stat target "${target}" in effect ${effect.id}.`);
        }
        break;
      }
      case "bonus":
        if (target && Number.isFinite(amount)) {
          result.bonuses.push({ target, amount, note: effect.note });
        }
        break;
      case "feat":
      case "spell":
      case "action": {
        const value = String(effect.value ?? target ?? "").trim();
        if (value) result.grantedContent.push({ type: effect.type, value });
        break;
      }
      default:
        result.warnings.push(`Unsupported effect type in effect ${effect.id}.`);
    }
  }

  return result;
}

export function deriveRaceStats(
  race: RaceDefinition,
  effects: MechanicalEffect[],
  baseAbilities?: Record<Ability, number>,
): DerivedStats {
  const initial = emptyDerivedStats(baseAbilities, race.speed);
  const legacyEffects: MechanicalEffect[] = Object.entries(race.asi ?? {})
    .filter(([ability, amount]) => ABILITIES.includes(ability as Ability) && Number(amount) !== 0)
    .map(([ability, amount]) => ({
      id: `legacy-asi-${ability}`,
      type: "ability",
      target: ability,
      amount: Number(amount),
    }));
  return applyEffects(initial, [...legacyEffects, ...effects]);
}
