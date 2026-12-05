import { describe, expect, it } from "vitest";
import { importRaceData } from "./local-library";

describe("race import compatibility", () => {
  it("preserves legacy race fields and adapts trait choices", () => {
    const result = importRaceData([{
      id: "dragonborn",
      name: "Dragonborn",
      source: "PHB",
      asi: {},
      asiChoice: { count: 3, amount: 1, flexible: "split-or-even" },
      tables: [{ name: "Legacy table" }],
      traits: [{
        name: "Draconic Ancestry",
        text: "Choose your draconic ancestor.",
        choice: {
          label: "Dragon",
          options: [{
            label: "Red",
            fields: { "Damage Type": "Fire" },
            text: "",
          }],
        },
        tables: [{ headers: ["Dragon", "Damage Type"], rows: [["Red", "Fire"]] }],
      }],
      size: "Medium",
      speed: 30,
      languages: { fixed: ["Common", "Draconic"], choose: 0 },
      subraces: [],
    }]);

    expect(result.rejected).toBe(0);
    const race = result.races[0]!;
    const trait = race.traits[0]!;
    const group = trait.choiceGroups?.[0]!;
    const option = group.options[0]!;

    expect(race.asiChoice).toEqual({ count: 3, amount: 1, flexible: "split-or-even" });
    expect(trait.choice).toBeDefined();
    expect(trait.tables).toHaveLength(1);
    expect(group.label).toBe("Dragon");
    expect(option.label).toBe("Red");
    expect(option.description).toContain("Damage Type: Fire");
  });

  it("converts legacy option ASI fields into mechanical effects", () => {
    const result = importRaceData([{
      name: "Aereni Elf",
      traits: [{
        name: "Ability Score Increase",
        text: "Choose Intelligence or Wisdom.",
        choice: {
          label: "Ability score",
          options: [
            { label: "Intelligence", fields: {}, text: "Your Intelligence score increases by 1.", asi: { dex: 2, int: 1 } },
            { label: "Wisdom", fields: {}, text: "Your Wisdom score increases by 1.", asi: { dex: 2, wis: 1 } },
          ],
        },
      }],
    }]);
    const options = result.races[0]!.traits[0]!.choiceGroups![0]!.options;

    expect(options[0]!.effects).toEqual([
      { id: "legacy-0-0-dex", type: "ability", target: "dex", amount: 2 },
      { id: "legacy-0-0-int", type: "ability", target: "int", amount: 1 },
    ]);
    expect(options[1]!.effects?.map((effect) => effect.target)).toEqual(["dex", "wis"]);
  });

  it("rejects malformed race records without discarding valid ones", () => {
    const result = importRaceData([{ name: "Valid Race" }, { name: "" }, null]);
    expect(result.races).toHaveLength(1);
    expect(result.rejected).toBe(2);
  });
});
