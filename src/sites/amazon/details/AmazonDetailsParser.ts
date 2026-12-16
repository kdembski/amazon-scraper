import type { AnyNode, Document } from "domhandler";
import { nextElementSibling } from "domutils";
import { parseDocument } from "htmlparser2";
import { detach, find, findAll } from "@/shared/utils/html";

export const MAX_DETAILS_LENGTH = 4000;

// Section ids differ between Amazon domains and the desktop and mobile pages; each page has some of them
const SECTIONS: [string, string][] = [
  ["productTitle", "Tytuł"],
  ["title", "Tytuł"],
  ["bylineInfo", "Marka"],
  ["productOverview_feature_div", "Przegląd"],
  ["productFactsDesktopExpander", "Przegląd"],
  ["feature-bullets", "Cechy"],
  ["detailBullets_feature_div", "Szczegóły"],
  ["prodDetails", "Szczegóły"],
  ["attribute_item_details_content", "Szczegóły"],
  ["attribute_features_and_specs_content", "Specyfikacja"],
  ["attribute_measurements_content", "Wymiary"],
  ["attribute_style_content", "Styl"],
  ["productDescription", "Opis"],
];

// Lines that carry no product facts beyond the title
const SUMMARY_LABELS = new Set(["Tytuł", "Marka", "Cechy"]);

const SKIPPED_TAGS = new Set(["script", "style"]);

// The product facts of an Amazon product page as labelled lines
export class AmazonDetailsParser {
  getDetails(html: string) {
    const document = parseDocument(html);
    const lines = SECTIONS.flatMap(([id, label]) => this.getSectionLine(document, id, label));

    // #title wraps #productTitle on some pages, so both give the same line
    return this.join([...new Set(lines)]);
  }

  // The twister answer: JSON parts separated by "&&&", the HTML of each feature in Value.content
  getTwisterDetails(response: string) {
    const features = this.getTwisterFeatures(response);
    const facts = parseDocument(features.productFactsDesktop_feature_div ?? "");
    const specification = parseDocument(features.voyagerNorthstarATFData_feature_div ?? "");
    const bullets = parseDocument(features.detailBullets_feature_div ?? "");

    const bulletsText = this.getText(bullets);

    return this.join([
      ...this.getSectionLine(facts, "productFactsDesktopExpander", "Przegląd"),
      ...this.getSpecificationLine(specification),
      ...(bulletsText ? [`Szczegóły: ${bulletsText}`] : []),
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

  // The "Specyfikacja produktu" side sheet: one table row per attribute, repeated across its tabs
  private getSpecificationLine(document: Document) {
    const rows = findAll("th.prodDetSectionEntry", document).map((th) => {
      const value = nextElementSibling(th);
      return `${this.getText(th)}: ${value ? this.getText(value) : ""}`;
    });

    return rows.length ? [`Specyfikacja: ${[...new Set(rows)].join("; ")}`] : [];
  }

  private getSectionLine(document: Document, id: string, label: string) {
    const section = find(`#${id}`, document);
    const text = section && this.getText(section);
    return text ? [`${label}: ${text}`] : [];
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
