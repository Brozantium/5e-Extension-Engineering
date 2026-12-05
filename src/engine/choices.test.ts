import { describe, expect, it } from "vitest";
import { choiceKey, collectChoiceEffects, validateChoiceGroups } from "./choices";
import type { ChoiceGroup, ChoiceSelections } from "../domain/content";

const groups: ChoiceGroup[] = [{
  id: "heritage",
  label: "Choose a heritage",
  selection: { type: "single", min: 1, max: 1 },
  options: [
    {
      id: "ember",
      label: "Ember",
      effects: [{ id: "fire-res", type: "defense", subtype: "resistance", target: "fire" }],
      choiceGroups: [{
        id: "cantrip",
        label: "Choose a cantrip",
        selection: { type: "single", min: 1, max: 1 },
        options: [{ id: "spark", label: "Spark", effects: [{ id: "spark-spell", type: "spell", value: "Spark" }] }],
      }],
    },
    { id: "tide", label: "Tide" },
  ],
}];

describe("choice engine", () => {
  it("builds stable keys for nested groups", () => {
    expect(choiceKey(["trait-a", "heritage", "ember"], "cantrip")).toBe(
      "trait-a::heritage::ember::cantrip",
    );
  });

  it("requires the configured number of selections", () => {
    const errors = validateChoiceGroups(groups, {});
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toContain("Choose a heritage");
  });

  it("validates selected nested options recursively", () => {
    const selections: ChoiceSelections = {
      heritage: ["ember"],
      "heritage::ember::cantrip": [],
    };
    const errors = validateChoiceGroups(groups, selections);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toContain("Choose a cantrip");
  });

  it("collects effects from selected and nested options", () => {
    const selections: ChoiceSelections = {
      heritage: ["ember"],
      "heritage::ember::cantrip": ["spark"],
    };
    const effects = collectChoiceEffects(groups, selections);
    expect(effects.map((effect) => effect.id)).toEqual(["fire-res", "spark-spell"]);
  });

  it("rejects duplicate and unknown selections", () => {
    const errors = validateChoiceGroups(groups, { heritage: ["ember", "ember", "unknown"] });
    expect(errors.some((error) => error.message.includes("more than once"))).toBe(true);
    expect(errors.some((error) => error.message.includes("no longer available"))).toBe(true);
  });
});
