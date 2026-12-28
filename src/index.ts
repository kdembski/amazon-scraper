import axios from "axios";
import { createScraper } from "@/sites";
import { Shutdown } from "@/shared/common/utils/Shutdown";

createScraper().then((scraper) => scraper.execute());

process.once("SIGTERM", async () => {
  await Shutdown.getInstance().run();
  process.exit(0);
});

process.on("uncaughtException", (e, o) => {
  console.log("uncaught exception", axios.isAxiosError(e) ? e.message : e, o);
});

process.on("unhandledRejection", (e, o) => {
  console.log("uncaught rejection", axios.isAxiosError(e) ? e.message : e, o);
});
