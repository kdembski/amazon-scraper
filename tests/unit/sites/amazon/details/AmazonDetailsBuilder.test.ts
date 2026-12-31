import { describe, expect, it } from "vitest";
import { AmazonDetailsBuilder, MAX_OTHER_LENGTH } from "@/sites/amazon/details/AmazonDetailsBuilder";
import type { AmazonDetailsPage } from "@/sites/amazon/details/types/details.types";

const page = (facts: [string, string][], rest: Partial<AmazonDetailsPage> = {}): AmazonDetailsPage => ({
  facts: facts.map(([name, value]) => ({ name, value })),
  texts: [],
  byline: "",
  detailed: true,
  used: false,
  ...rest,
});

describe("AmazonDetailsBuilder", () => {
  const builder = new AmazonDetailsBuilder();

  it("reads the attributes and puts the rest of the facts and the texts into other", () => {
    const facts: [string, string][] = [
      ["Marka", "Amazon Basics"],
      ["Nazwa modelu", "ALK AAA36FFP-U AMZ"],
      ["Liczba jednostek", "36 sztuk"],
      ["Kolor", "czarny"],
      ["Rozmiar", "M"],
      ["Masa elementu", "13,6 g"],
      ["Pojemność", "128 GB"],
      ["Globalny Numer Jednostki Handlowej", "00697003831139"],
      ["Producent", "Amazon"],
      ["Napięcie", "1,5 Wolty"],
    ];

    expect(builder.build(page(facts, { texts: ["Zestaw 36 baterii", "Opis"], used: true }))).toEqual({
      brand: "Amazon Basics",
      model: "ALK AAA36FFP-U AMZ",
      quantity: 36,
      used: true,
      color: "czarny",
      size: "M",
      weight: "13,6 g",
      capacity: "128 GB",
      gtin: "00697003831139",
      other: "Producent: Amazon; Napięcie: 1,5 Wolty; Zestaw 36 baterii; Opis",
    });
  });

  it("gives empty attributes for an empty page", () => {
    expect(builder.build(page([]))).toEqual({
      brand: null,
      model: null,
      quantity: null,
      used: false,
      color: null,
      size: null,
      weight: null,
      capacity: null,
      gtin: null,
      other: "",
    });
  });

  it.each([
    ["brand", ["Marka", "Nazwa marki"]],
    ["model", ["Nazwa modelu", "Numer modelu", "Numer modelu produktu", "Numer części", "Model"]],
    ["color", ["Kolor"]],
    ["size", ["Rozmiar"]],
    ["weight", ["Masa elementu", "Waga produktu", "Waga przedmiotu"]],
    [
      "capacity",
      ["Pojemność", "Pojemność pamięci", "Pojemność pamięci masowej", "Pojemność użytkowa", "Objętość produktu", "Objętość elementu"],
    ],
    ["gtin", ["Globalny Numer Jednostki Handlowej", "EAN", "UPC"]],
    ["quantity", ["Liczba jednostek", "Liczba sztuk", "Liczba produktów", "Liczba elementów"]],
  ])("reads %s from each of its facts in order, the next when the previous is missing", (attribute, labels) => {
    const values = labels.map((_, i) => String(i + 2));
    for (let i = 0; i < labels.length; i++) {
      // The page holds only the labels from i on, listed last first: the label order decides, not the page order
      const facts = labels.slice(i).map((label, j): [string, string] => [label, values[i + j]]).reverse();
      const expected = attribute === "quantity" ? Number(values[i]) : values[i];

      expect(builder.build(page(facts))[attribute as keyof ReturnType<AmazonDetailsBuilder["build"]>]).toBe(expected);
    }
  });

  it("reads the brand from the byline without a brand fact", () => {
    expect(builder.build(page([], { byline: "Greensen" })).brand).toBe("Greensen");
    expect(builder.build(page([["Marka", "Pilz"]], { byline: "Greensen" })).brand).toBe("Pilz");
  });

  it.each([
    ["36", 36],
    ["1.0 sztuk", 1],
    ["40 Sztuki", 40],
    ["2 szt.", 2],
    ["750 Mililitry", null],
    ["36 AAA (w zestawie)", null],
    ["0", null],
  ])("reads the quantity %j as %j", (value, quantity) => {
    expect(builder.build(page([["Liczba jednostek", value]])).quantity).toBe(quantity);
  });

  it("skips a quantity fact without a piece count for the next one", () => {
    const facts: [string, string][] = [
      ["Liczba jednostek", "750 Mililitry"],
      ["Liczba produktów", "1"],
    ];

    expect(builder.build(page(facts))).toMatchObject({ quantity: 1, other: "Liczba jednostek: 750 Mililitry" });
  });

  it("keeps a piece count that differs from the unit count in other", () => {
    const facts: [string, string][] = [
      ["Liczba sztuk", "8"],
      ["Liczba jednostek", "1 sztuk"],
    ];

    expect(builder.build(page(facts))).toMatchObject({ quantity: 1, other: "Liczba sztuk: 8" });
  });

  it("keeps out of other the facts of an attribute with its value, the others stay", () => {
    const facts: [string, string][] = [
      ["Nazwa modelu", "PX2566"],
      ["Numer modelu", "PX2566"],
      ["Numer części", "PX-2566"],
      ["Liczba elementów", "1"],
      ["Liczba jednostek", "1.0 sztuk"],
    ];

    expect(builder.build(page(facts))).toMatchObject({ model: "PX2566", quantity: 1, other: "Numer części: PX-2566" });
  });

  it("caps other at 4000 characters", () => {
    expect(MAX_OTHER_LENGTH).toBe(4000);
    expect(builder.build(page([], { texts: ["słowo ".repeat(1000)] })).other).toHaveLength(4000);
  });
});
