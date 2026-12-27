export const toSearchQuery = (query: string) =>
  query.trim().split(/\s+/).map(encodeURIComponent).join("+");
