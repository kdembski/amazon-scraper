import { RetryBackoff } from "@/shared/common/utils/RetryBackoff";

// Runs until it succeeds, with a backoff after each logged failure
export const retryForever = async <T>(execute: () => Promise<T>, failureMessage: string) => {
  const retry = new RetryBackoff();

  while (true) {
    try {
      return await execute();
    } catch (e: any) {
      console.error(failureMessage, e?.message);
      retry.fail();
      await retry.wait();
    }
  }
};
