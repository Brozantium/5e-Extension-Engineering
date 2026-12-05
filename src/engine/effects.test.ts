import { describe, expect, it } from "vitest";
import { applyEffects, emptyDerivedStats } from "./effects";

describe("effects engine", () => {
  it("applies ability, proficiency, defense and stat modifiers", () => {
    const result = applyEffects(emptyDerivedStats(), [
      { id: "str", type: "ability", target: "str", amount: 2 },
      { id: "stealth", type: "skill", target: "Stealth" },
      { id: "fire", type: "defense", subtype: "Resistance", target: "Fire" },
      { id: "speed", type: "stat", target: "speed", amount: 10 },
    ]);
    expect(result.abilities.str).toBe(12);
    expect(result.skills).toContain("Stealth");
    expect(result.defenses).toContain("Resistance: Fire");
    expect(result.speed).toBe(40);
  });

  it("supports set operations for derived stats", () => {
    const result = applyEffects(emptyDerivedStats(), [
      { id: "ac", type: "stat", target: "ac", amount: 15, operation: "set" },
    ]);
    expect(result.armorClass).toBe(15);
  });

  it("reports malformed effects instead of crashing", () => {
    const result = applyEffects(emptyDerivedStats(), [
      { id: "bad", type: "ability", target: "luck", amount: 2 },
      { id: "unknown", type: "stat", target: "luck", amount: 2 },
    ]);
    expect(result.warnings).toHaveLength(2);
  });
});
