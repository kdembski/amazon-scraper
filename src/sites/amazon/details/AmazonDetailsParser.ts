import type { AnyNode } from "domhandler";
import { parseDocument } from "htmlparser2";
import { detach, find } from "@/shared/utils/html";

export const MAX_DETAILS_LENGTH = 4000;

// Section ids differ between Amazon domains and the desktop and mobile pages; each page has some of them
const SECTIONS: [string, string][] = [
  ["productTitle", "Tytuł"],
  ["title", "Tytuł"],
  ["bylineInfo", "Marka"],
  ["productOverview_feature_div", "Przegląd"],
  ["feature-bullets", "Cechy"],
  ["detailBullets_feature_div", "Szczegóły"],
  ["prodDetails", "Szczegóły"],
  ["attribute_item_details_content", "Szczegóły"],
  ["attribute_features_and_specs_content", "Specyfikacja"],
  ["attribute_measurements_content", "Wymiary"],
  ["attribute_style_content", "Styl"],
  ["productDescription", "Opis"],
];

const SKIPPED_TAGS = new Set(["script", "style"]);

// The product facts of an Amazon product page as labelled lines
export class AmazonDetailsParser {
  getDetails(html: string) {
    const document = parseDocument(html);
    const lines = SECTIONS.flatMap(([id, label]) => {
      const section = find(`#${id}`, document);
      const text = section && this.getText(section);
      return text ? [`${label}: ${text}`] : [];
    });

    // #title wraps #productTitle on some pages, so both give the same line
    return detach([...new Set(lines)].join("\n").slice(0, MAX_DETAILS_LENGTH)) ?? "";
  }

  isProductPage(html: string) {
    return /id=["'](productTitle|title)["']/.test(html);
  }

  private getText(section: AnyNode) {
    return this.getWords(section).join(" ").replace(/[\u200e\u200f]/g, "").replace(/\s+/g, " ").trim();
  }

  // Text nodes one by one, so adjacent cells and list items stay separate words
  private getWords(node: AnyNode): string[] {
    if (node.type === "text") return [node.data];
    if ("name" in node && SKIPPED_TAGS.has(node.name)) return [];
    if (!("children" in node)) return [];

    return node.children.flatMap((child) => this.getWords(child));
  }
}
