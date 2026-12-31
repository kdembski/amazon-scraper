import type { AmazonDetailsOutputDto } from "@/sites/amazon/details/dtos/AmazonDetailsDtos";
import type { AmazonDetailsFact, AmazonDetailsPage } from "@/sites/amazon/details/types/details.types";

export const MAX_OTHER_LENGTH = 4000;

// Fact names per attribute, the first found wins
const BRAND = ["Marka", "Nazwa marki"];
const MODEL = ["Nazwa modelu", "Numer modelu", "Numer modelu produktu", "Numer części", "Model"];
const QUANTITY = ["Liczba jednostek", "Liczba sztuk", "Liczba produktów", "Liczba elementów"];
const COLOR = ["Kolor"];
const SIZE = ["Rozmiar"];
const WEIGHT = ["Masa elementu", "Waga produktu", "Waga przedmiotu"];
const CAPACITY = [
  "Pojemność",
  "Pojemność pamięci",
  "Pojemność pamięci masowej",
  "Pojemność użytkowa",
  "Objętość produktu",
  "Objętość elementu",
];
const GTIN = ["Globalny Numer Jednostki Handlowej", "EAN", "UPC"];

// "36", "1.0 sztuk", "40 Sztuki"; not a volume or "36 AAA (w zestawie)"
const PIECES = /^(\d+)(?:[.,]0+)?(?:\s*(?:szt\.?|sztuk[ai]?))?$/i;

// The product attributes of a details page, the rest of its facts and texts in other
export class AmazonDetailsBuilder {
  build(page: AmazonDetailsPage): AmazonDetailsOutputDto {
    const taken = new Set<AmazonDetailsFact>();
    const take = <T>(labels: string[], read: (value: string) => T | null) => this.take(page, labels, taken, read);
    const asText = (value: string) => value;

    const output = {
      brand: take(BRAND, asText) ?? (page.byline || null),
      model: take(MODEL, asText),
      quantity: take(QUANTITY, (value) => this.toQuantity(value)),
      used: page.used,
      color: take(COLOR, asText),
      size: take(SIZE, asText),
      weight: take(WEIGHT, asText),
      capacity: take(CAPACITY, asText),
      gtin: take(GTIN, asText),
    };

    const rest = page.facts.filter((fact) => !taken.has(fact)).map(({ name, value }) => `${name}: ${value}`);
    return { ...output, other: [...rest, ...page.texts].join("; ").slice(0, MAX_OTHER_LENGTH) };
  }

  // The first readable value of the labels in order; the facts of the labels with that value then stay out of other
  private take<T>(
    page: AmazonDetailsPage,
    labels: string[],
    taken: Set<AmazonDetailsFact>,
    read: (value: string) => T | null
  ) {
    const facts = labels.flatMap((label) => page.facts.filter(({ name }) => name === label));
    const value = facts.map((fact) => read(fact.value)).find((value) => value !== null) ?? null;
    if (value === null) return null;

    facts.filter((fact) => read(fact.value) === value).forEach((fact) => taken.add(fact));
    return value;
  }

  private toQuantity(value: string) {
    const quantity = Number(value.match(PIECES)?.[1] ?? 0);
    return quantity > 0 ? quantity : null;
  }
}
