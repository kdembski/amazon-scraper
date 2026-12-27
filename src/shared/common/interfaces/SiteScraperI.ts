export interface SiteScraperI {
  readonly site: string;
  execute(): Promise<void>;
}
