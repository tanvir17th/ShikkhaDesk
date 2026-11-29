import { test } from "node:test";
import assert from "node:assert/strict";
import { contrastPairs, contrastRatio, dark, light, deriveTenantAccent, brand } from "../src/index.ts";

for (const [mode, tokens] of [["light", light], ["dark", dark]] as const) {
  test(`${mode}: every semantic pairing meets its WCAG minimum`, () => {
    for (const { fg, bg, min, use } of contrastPairs) {
      const ratio = contrastRatio(tokens[fg], tokens[bg]);
      assert.ok(ratio >= min, `${mode} ${use}: ${fg} on ${bg} = ${ratio.toFixed(2)} < ${min}`);
    }
  });
}

test("logo colours keep their documented anchors", () => {
  assert.equal(brand[700], "#005A9C");
  assert.equal(brand[400], "#54A8F5");
  assert.ok(contrastRatio(brand[400], "#FFFFFF") < 3, "Sky must never be used as text on white");
});

const samples = ["#54A8F5", "#E0A800", "#1B7F4C", "#8B1E3F", "#FF6B00", "#7C3AED", "#000000", "#FFFFFF"];
for (const input of samples) {
  test(`tenant accent ${input} is forced to AA in both modes`, () => {
    const r = deriveTenantAccent(input);
    assert.ok(contrastRatio(r.light["primary-foreground"], r.light.primary) >= 4.5);
    assert.ok(contrastRatio(r.light.primary, light.background) >= 4.5);
    assert.ok(contrastRatio(r.light["secondary-foreground"], r.light.secondary) >= 4.5);
    assert.ok(contrastRatio(r.dark.primary, dark.card) >= 4.5);
    assert.ok(contrastRatio(r.dark["primary-foreground"], r.dark.primary) >= 4.5);
    assert.ok(contrastRatio(r.dark["secondary-foreground"], r.dark.secondary) >= 4.5);
  });
}

test("ShikkhaDesk navy needs no light-mode adjustment", () => {
  const r = deriveTenantAccent("#005A9C");
  assert.equal(r.light.primary, "#005A9C");
});
