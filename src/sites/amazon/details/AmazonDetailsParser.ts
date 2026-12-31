import type { AnyNode, Document, Element } from "domhandler";
import { parseDocument } from "htmlparser2";
import _ from "lodash";
import { detach, find, findAll } from "@/sites/shared/helpers/html";
import type { AmazonDetailsFact, AmazonDetailsPage } from "@/sites/amazon/details/types/details.types";

// Section ids differ between the desktop and mobile pages and the twister features; each page has some of them
const SUMMARY_SECTIONS = ["productOverview_feature_div", "productFactsDesktopExpander"];

const DETAIL_SECTIONS = [
  "voyagerNorthstarATFData_feature_div",
  "prodDetails",
  "detailBullets_feature_div",
  "attribute_item_details_content",
  "attribute_features_and_specs_content",
  "attribute_measurements_content",
  "attribute_style_content",
];

const TEXT_SECTIONS = ["feature-bullets", "productDescription"];

// Rows about the listing, not the product
const SKIPPED_FACTS = new Set(["ASIN", "Oceny klientów", "Ranking najlepiej sprzedających się produktów"]);

const SKIPPED_TAGS = new Set(["script", "style"]);

// The product facts, texts, byline and offer condition of an Amazon product page or twister answer
export class AmazonDetailsParser {
  getPage(html: string) {
    return this.read(parseDocument(html));
  }

  // The twister answer: JSON parts separated by "&&&", the HTML of each feature in Value.content
  getTwisterPage(response: string) {
    const features = Object.entries(this.getTwisterFeatures(response));
    return this.read(parseDocument(features.map(([id, html]) => `<div id="${id}">${html}</div>`).join("")));
  }

  hasFacts(page: AmazonDetailsPage) {
    return page.facts.length > 0;
  }

  isProductPage(html: string) {
    return /id=["'](productTitle|title)["']/.test(html);
  }

  private read(document: Document): AmazonDetailsPage {
    const details = this.getSectionFacts(DETAIL_SECTIONS, document);
    const facts = [...this.getSectionFacts(SUMMARY_SECTIONS, document), ...details];
    const texts = TEXT_SECTIONS.flatMap((id) => findAll(`#${id}`, document)).flatMap((section) => this.getTexts(section));

    return {
      facts: _.uniqBy(facts, ({ name, value }) => `${name}\n${value}`),
      texts: [...new Set(texts)],
      byline: this.getByline(document),
      used: this.isUsed(document),
      detailed: details.length > 0,
    };
  }

  private getSectionFacts(ids: string[], document: Document) {
    return ids
      .flatMap((id) => findAll(`#${id}`, document))
      .flatMap((section) => this.getFacts(section))
      .filter((fact) => !SKIPPED_FACTS.has(fact.name));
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

  // Table rows, the product facts grid, else the top-level "name : value" list items
  private getFacts(section: Element): AmazonDetailsFact[] {
    const rows = findAll("tr", section).flatMap((row) => this.getRow(row));
    const grid = findAll(".product-facts-detail", section).flatMap((row) => this.getGridRow(row));
    if (rows.length || grid.length) return [...rows, ...grid];

    return this.getItems(section).flatMap((item) => this.toFact(item));
  }

  private getRow(row: Element) {
    const cells = row.children.filter((cell): cell is Element => "name" in cell && /^t[hd]$/.test(cell.name));
    if (cells.length !== 2) return [];

    return this.toPair(this.getText(cells[0]), this.getText(cells[1]));
  }

  private getGridRow(row: Element) {
    const name = find(".a-col-left", row);
    const value = find(".a-col-right", row);
    if (!name || !value) return [];

    return this.toPair(this.getText(name), this.getText(value));
  }

  private toFact(item: string) {
    const match = item.match(/^(.+?) : (.+)$/);
    return match ? this.toPair(match[1], match[2]) : [];
  }

  private toPair(name: string, value: string) {
    return name && value ? [{ name, value }] : [];
  }

  // The bullets as items, the description as one text
  private getTexts(section: Element) {
    const items = this.getItems(section);
    if (items.length) return items;

    const text = this.getText(section);
    return text ? [text] : [];
  }

  private getItems(section: AnyNode) {
    const nested = new Set(findAll("li li", section));

    return findAll("li", section)
      .filter((item) => !nested.has(item))
      .map((item) => this.getText(item))
      .filter(Boolean);
  }

  // The brand of "Marka: X" or "Odwiedź sklep X"; books name their authors and edition there instead
  private getByline(document: Document) {
    const byline = find("#bylineInfo", document);
    const text = byline ? this.getText(byline) : "";
    return text.match(/^(?:Marka:|Odwiedź sklep)\s*(.+)$/)?.[1] ?? "";
  }

  // The only offer used, or the used row of the buybox accordion open
  private isUsed(document: Document) {
    if (find("#usedOnlyBuybox", document)) return true;

    const active = find("#buyBoxAccordion .a-accordion-active", document);
    return /^used/.test(active?.attribs.id ?? "");
  }

  private getText(section: AnyNode) {
    const text = this.getWords(section).join(" ").replace(/[‎‏]/g, "").replace(/\s+/g, " ").trim();
    return detach(text) ?? "";
  }

  // Text nodes one by one, so adjacent cells and list items stay separate words
  private getWords(node: AnyNode): string[] {
    if (node.type === "text") return [node.data];
    if ("name" in node && SKIPPED_TAGS.has(node.name)) return [];
    if (!("children" in node)) return [];

    return node.children.flatMap((child) => this.getWords(child));
  }
}
