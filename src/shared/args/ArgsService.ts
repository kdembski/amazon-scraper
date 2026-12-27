import { SITES, TYPES } from "@/shared/args/types/args.types";
import type { Site, Type } from "@/shared/args/types/args.types";

export class ArgsService {
  private static instance: ArgsService;

  private constructor() {}

  public static getInstance(): ArgsService {
    if (!ArgsService.instance) {
      ArgsService.instance = new ArgsService();
    }

    return ArgsService.instance;
  }

  getFlagValue(name: string) {
    const args = process.argv;
    const index = args.indexOf(name);

    if (index === -1) return;
    return args[index + 1];
  }

  getSiteFlag(): Site {
    const value = this.getFlagValue("-s") || this.getFlagValue("--site") || "amazon";

    if (!SITES.includes(value as Site)) throw new Error(`Unknown site: ${value}`);
    return value as Site;
  }

  getTypeFlag(): Type {
    const value = this.getFlagValue("-t") || this.getFlagValue("--type") || "pdp";

    if (!TYPES.includes(value as Type)) throw new Error(`Unknown type: ${value}`);
    return value as Type;
  }
}
