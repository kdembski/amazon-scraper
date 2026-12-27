import { expect, it } from "vitest";
import { toTwisterPath } from "@/sites/amazon/shared/helpers/to-twister-path";

it("asks twister for one ASIN", () => {
  expect(toTwisterPath("B01")).toBe(
    "gp/twister/ajaxv2?asinList=B01&id=B01&parentAsin=B01&mType=full&json=1&isUDPFlag=1&dpxAjaxFlag=1&isFlushing=2&psc=1"
  );
});
