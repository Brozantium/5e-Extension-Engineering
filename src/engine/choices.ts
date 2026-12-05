import type {
  ChoiceGroup,
  ChoiceOption,
  ChoiceSelections,
  MechanicalEffect,
} from "../domain/content";

export interface ChoiceValidationError {
  key: string;
  groupId: string;
  message: string;
}

export function choiceKey(path: string[], groupId: string): string {
  return [...path, groupId].filter(Boolean).join("::");
}

function selectedFor(
  selections: ChoiceSelections,
  path: string[],
  group: ChoiceGroup,
): string[] {
  return selections[choiceKey(path, group.id)] ?? [];
}

export function validateChoiceGroups(
  groups: ChoiceGroup[],
  selections: ChoiceSelections,
  path: string[] = [],
): ChoiceValidationError[] {
  const errors: ChoiceValidationError[] = [];

  for (const group of groups) {
    const key = choiceKey(path, group.id);
    const selected = selectedFor(selections, path, group);
    const allowed = new Set(group.options.map((option) => option.id));
    const unique = new Set(selected);
    const min = Math.max(0, Number.isFinite(group.selection?.min) ? group.selection.min : 0);
    const max = Math.max(min, Number.isFinite(group.selection?.max) ? group.selection.max : min);

    if (unique.size !== selected.length) {
      errors.push({ key, groupId: group.id, message: `${group.label}: a choice was selected more than once.` });
    }
    if (selected.some((id) => !allowed.has(id))) {
      errors.push({ key, groupId: group.id, message: `${group.label}: one or more selections are no longer available.` });
    }
    if (selected.length < min) {
      errors.push({ key, groupId: group.id, message: `${group.label}: choose at least ${min} option(s).` });
    }
    if (selected.length > max) {
      errors.push({ key, groupId: group.id, message: `${group.label}: choose no more than ${max} option(s).` });
    }
    if (group.selection?.type === "single" && selected.length > 1) {
      errors.push({ key, groupId: group.id, message: `${group.label}: only one option can be selected.` });
    }

    for (const option of group.options) {
      if (!selected.includes(option.id) || !option.choiceGroups?.length) continue;
      errors.push(
        ...validateChoiceGroups(option.choiceGroups, selections, [...path, group.id, option.id]),
      );
    }
  }

  return errors;
}

export function collectChoiceEffects(
  groups: ChoiceGroup[],
  selections: ChoiceSelections,
  path: string[] = [],
): MechanicalEffect[] {
  const effects: MechanicalEffect[] = [];

  for (const group of groups) {
    const selected = selectedFor(selections, path, group);
    for (const option of group.options) {
      if (!selected.includes(option.id)) continue;
      effects.push(...(option.effects ?? []));
      if (option.choiceGroups?.length) {
        effects.push(
          ...collectChoiceEffects(
            option.choiceGroups,
            selections,
            [...path, group.id, option.id],
          ),
        );
      }
    }
  }

  return effects;
}

export function findChoiceOption(
  groups: ChoiceGroup[],
  optionId: string,
): ChoiceOption | undefined {
  for (const group of groups) {
    const found = group.options.find((option) => option.id === optionId);
    if (found) return found;
    for (const option of group.options) {
      const nested = option.choiceGroups
        ? findChoiceOption(option.choiceGroups, optionId)
        : undefined;
      if (nested) return nested;
    }
  }
  return undefined;
}
