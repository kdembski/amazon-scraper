export type MetricLabels = { country?: string; outcome?: string };

export type MetricRow = {
  metric: string;
  country?: string;
  outcome?: string;
  value: number;
};

export type RequestOutcome = "ok" | "timeout" | "network" | `http_${number}`;
// Why a direct family gets blocked for a host: 403 / 429, 503 / captcha
export type DirectBlockOutcome = "blocked" | "throttled";
// On-demand mode: a site page, an unlock attempt, a whole on-demand request
export type OnDemandResponseOutcome = "data" | "no_data" | "captcha" | "blocked" | "turnstile";
export type UnlockOutcome = "ok" | "failed";
