import { parseDocument } from "htmlparser2";
import { findAll, text } from "@/sites/shared/helpers/html";

// Every object and array, at any depth, of the JSON in the matching scripts; invalid JSON is skipped
export const getJsonNodes = <T extends object>(html: string, selector: string) => {
  const nodes: T[] = [];
  const collect = (value: unknown) => {
    if (typeof value !== "object" || value === null) return;

    nodes.push(value as T);
    Object.values(value).forEach(collect);
  };

  for (const script of findAll(selector, parseDocument(html))) {
    try {
      collect(JSON.parse(text(script) ?? ""));
    } catch {
      continue;
    }
  }

  return nodes;
};
