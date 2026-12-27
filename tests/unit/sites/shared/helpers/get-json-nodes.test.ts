import { describe, expect, it } from "vitest";
import { getJsonNodes } from "@/sites/shared/helpers/get-json-nodes";

const script = (json: string, type = "application/json") => `<script type="${type}">${json}</script>`;

describe("getJsonNodes", () => {
  it("collects the nested objects and arrays of the matching scripts", () => {
    const html = script('{"id":1,"items":[{"id":2}]}') + script('{"id":3}') + script('{"id":4}', "text/plain");

    expect(getJsonNodes(html, 'script[type="application/json"]')).toEqual([
      { id: 1, items: [{ id: 2 }] },
      [{ id: 2 }],
      { id: 2 },
      { id: 3 },
    ]);
  });

  it("skips invalid JSON", () => {
    expect(getJsonNodes(script("{") + script('{"id":1}'), "script")).toEqual([{ id: 1 }]);
  });
});
