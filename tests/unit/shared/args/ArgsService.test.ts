import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ArgsService } from "@/shared/args/ArgsService";

describe("ArgsService", () => {
  const originalArgv = process.argv;
  const args = ArgsService.getInstance();

  const setArgs = (...flags: string[]) => {
    process.argv = ["node", "index.ts", ...flags];
  };

  beforeEach(() => setArgs());
  afterEach(() => {
    process.argv = originalArgv;
  });

  it("is a singleton", () => {
    expect(ArgsService.getInstance()).toBe(args);
  });

  describe("getFlagValue", () => {
    it("returns the value following the flag", () => {
      setArgs("-x", "foo");
      expect(args.getFlagValue("-x")).toBe("foo");
    });

    it("returns undefined for a missing flag", () => {
      expect(args.getFlagValue("-x")).toBeUndefined();
    });
  });

  describe("getSiteFlag", () => {
    it("defaults to amazon", () => {
      expect(args.getSiteFlag()).toBe("amazon");
    });

    it.each([["-s"], ["--site"]])("reads ceneo from %s", (flag) => {
      setArgs(flag, "ceneo");
      expect(args.getSiteFlag()).toBe("ceneo");
    });

    it("reads skapiec", () => {
      setArgs("-s", "skapiec");
      expect(args.getSiteFlag()).toBe("skapiec");
    });

    it("throws on an unknown site", () => {
      setArgs("-s", "allegro");
      expect(() => args.getSiteFlag()).toThrow("Unknown site: allegro");
    });
  });

  describe("getTypeFlag", () => {
    it("defaults to pdp", () => {
      expect(args.getTypeFlag()).toBe("pdp");
    });

    it.each([["-t"], ["--type"]])("reads plp from %s", (flag) => {
      setArgs(flag, "plp");
      expect(args.getTypeFlag()).toBe("plp");
    });

    it.each([["details"], ["search"]])("reads %s", (type) => {
      setArgs("-t", type);
      expect(args.getTypeFlag()).toBe(type);
    });

    it("throws on an unknown type", () => {
      setArgs("-t", "foo");
      expect(() => args.getTypeFlag()).toThrow("Unknown type: foo");
    });
  });
});
