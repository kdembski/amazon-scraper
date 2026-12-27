// Twister answer of one product: JSON parts separated by "&&&"
export const toTwisterPath = (asin: string) =>
  `gp/twister/ajaxv2?asinList=${asin}&id=${asin}&parentAsin=${asin}` +
  "&mType=full&json=1&isUDPFlag=1&dpxAjaxFlag=1&isFlushing=2&psc=1";
