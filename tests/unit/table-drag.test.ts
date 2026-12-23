import { describe, expect, it } from "vitest";
import { translateOf } from "../../app/components/template-studio/blocks/table-drag";

describe("translateOf", () => {
  it("reads both offsets", () => {
    expect(translateOf("translate(304px, -12.5px)")).toEqual([304, -12.5]);
  });

  it("reads the short form Firefox gives back when the second offset is 0", () => {
    expect(translateOf("translate(309px)")).toEqual([309, 0]);
    expect(translateOf("translate(-263.5px)")).toEqual([-263.5, 0]);
  });

  it("gives null without a translate", () => {
    expect(translateOf("")).toBeNull();
    expect(translateOf(undefined)).toBeNull();
    expect(translateOf("none")).toBeNull();
  });
});
