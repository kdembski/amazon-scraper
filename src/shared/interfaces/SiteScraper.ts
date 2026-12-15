export interface SiteScraper {
  readonly site: string;
  execute(): Promise<void>;
}
