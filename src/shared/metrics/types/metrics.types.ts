export type MetricLabels = { country?: string; outcome?: string };

export type MetricRow = {
  metric: string;
  country?: string;
  outcome?: string;
  value: number;
};

export type RequestOutcome = "ok" | "timeout" | "network" | `http_${number}`;
