import type { AnyNode, Document, Element } from "domhandler";
import { parseDocument } from "htmlparser2";
import { detach, find, findAll } from "@/shared/utils/html";

export const MAX_DETAILS_LENGTH = 4000;

type SectionKind = "text" | "facts";

// Section ids differ between Amazon domains and the desktop and mobile pages; each page has some of them
const SECTIONS: [string, string, SectionKind][] = [
  ["productTitle", "Tytuł", "text"],
  ["title", "Tytuł", "text"],
  ["bylineInfo", "Marka", "text"],
  ["productOverview_feature_div", "Przegląd", "facts"],
  ["productFactsDesktopExpander", "Przegląd", "facts"],
  ["feature-bullets", "Cechy", "facts"],
  ["detailBullets_feature_div", "Szczegóły", "facts"],
  ["prodDetails", "Szczegóły", "facts"],
  ["attribute_item_details_content", "Szczegóły", "facts"],
  ["attribute_features_and_specs_content", "Specyfikacja", "facts"],
  ["attribute_measurements_content", "Wymiary", "facts"],
  ["attribute_style_content", "Styl", "facts"],
  ["productDescription", "Opis", "text"],
];

// Lines that carry no product facts beyond the title
const SUMMARY_LABELS = new Set(["Tytuł", "Marka", "Cechy"]);

// Rows about the listing, not the product
const SKIPPED_FACTS = new Set(["ASIN", "Oceny klientów", "Ranking najlepiej sprzedających się produktów"]);

const SKIPPED_TAGS = new Set(["script", "style"]);

// The product facts of an Amazon product page as labelled lines
export class AmazonDetailsParser {
  getDetails(html: string) {
    const document = parseDocument(html);
    const lines = SECTIONS.flatMap(([id, label, kind]) => this.getSectionLine(document, id, label, kind));

    // #title wraps #productTitle on some pages, so both give the same line
    return this.join([...new Set(lines)]);
  }

  // The twister answer: JSON parts separated by "&&&", the HTML of each feature in Value.content
  getTwisterDetails(response: string) {
    const features = this.getTwisterFeatures(response);
    const facts = parseDocument(features.productFactsDesktop_feature_div ?? "");
    const specification = parseDocument(features.voyagerNorthstarATFData_feature_div ?? "");
    const bullets = parseDocument(features.detailBullets_feature_div ?? "");

    return this.join([
      ...this.getSectionLine(facts, "productFactsDesktopExpander", "Przegląd", "facts"),
      ...this.getLine(specification, "Specyfikacja", "facts"),
      ...this.getLine(bullets, "Szczegóły", "facts"),
    ]);
  }

  hasFacts(details: string) {
    return details.split("\n").some((line) => line && !SUMMARY_LABELS.has(line.slice(0, line.indexOf(":"))));
  }

  isProductPage(html: string) {
    return /id=["'](productTitle|title)["']/.test(html);
  }

  private getTwisterFeatures(response: string) {
    const features: Record<string, string> = {};
    for (const part of response.split("&&&")) {
      try {
        Object.assign(features, JSON.parse(part)?.Value?.content);
      } catch {
        continue;
      }
    }
    return features;
  }

  private getSectionLine(document: Document, id: string, label: string, kind: SectionKind) {
    const section = find(`#${id}`, document);
    return section ? this.getLine(section, label, kind) : [];
  }

  private getLine(section: AnyNode, label: string, kind: SectionKind) {
    const text = kind === "facts" ? this.getFacts(section) || this.getText(section) : this.getText(section);
    const value = label === "Marka" ? text.replace(/^Marka:\s*/, "") : text;
    return value ? [`${label}: ${value}`] : [];
  }

  // Table rows as "name: value", else the top-level list items; repeated facts once
  private getFacts(section: AnyNode) {
    const rows = findAll("tr", section).flatMap((row) => this.getRow(row));
    const facts = rows.length ? rows : this.getItems(section);
    const kept = facts.filter((fact) => !SKIPPED_FACTS.has(fact.slice(0, fact.indexOf(":"))));

    return [...new Set(kept)].join("; ");
  }

  private getRow(row: Element) {
    const cells = row.children.filter((cell): cell is Element => "name" in cell && /^t[hd]$/.test(cell.name));
    if (cells.length !== 2) return [];

    const [name, value] = cells.map((cell) => this.getText(cell));
    return name && value ? [`${name}: ${value}`] : [];
  }

  private getItems(section: AnyNode) {
    const nested = new Set(findAll("li li", section));

    return findAll("li", section)
      .filter((item) => !nested.has(item))
      .map((item) => this.getText(item).replace(/^(.+?) : /, "$1: "))
      .filter(Boolean);
  }

  private join(lines: string[]) {
    return detach(lines.join("\n").slice(0, MAX_DETAILS_LENGTH)) ?? "";
  }

  private getText(section: AnyNode) {
    return this.getWords(section).join(" ").replace(/[‎‏]/g, "").replace(/\s+/g, " ").trim();
  }

  // Text nodes one by one, so adjacent cells and list items stay separate words
  private getWords(node: AnyNode): string[] {
    if (node.type === "text") return [node.data];
    if ("name" in node && SKIPPED_TAGS.has(node.name)) return [];
    if (!("children" in node)) return [];

    return node.children.flatMap((child) => this.getWords(child));
  }
}
