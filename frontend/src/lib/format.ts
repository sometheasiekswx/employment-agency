import type { Application, Job } from "./models";
import { currentRemoval } from "./job-removal";

export const splitList = (value: string) =>
  value
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
export function isConnectionError(error: unknown) {
  return (
    error instanceof Error &&
    /^(Failed to fetch|Load failed|NetworkError(?: when attempting to fetch resource\.?)?)$/i.test(
      error.message.trim(),
    )
  );
}
export const errorMessage = (error: unknown) =>
  isConnectionError(error)
    ? "Cannot connect to the app. Check your connection and that the app is running, then try again."
    : error instanceof Error
      ? error.message
      : "The operation failed. Please try again.";
export function safeUrl(value?: string) {
  try {
    const url = new URL(value || "");
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}
const dateFormatters = new Map<string, Intl.DateTimeFormat>();
export function displayDate(value?: string, timezone = "UTC") {
  if (!value) return "Unknown";
  if (!/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const dateOnly = value.length === 10;
  const key = dateOnly ? "" : timezone;
  const formatter = dateFormatters.get(key) ?? new Intl.DateTimeFormat("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(dateOnly
      ? {}
      : { hour: "2-digit", minute: "2-digit", timeZoneName: "short" }),
    timeZone: dateOnly ? "UTC" : timezone,
  });
  if (dateFormatters.size >= 8) dateFormatters.clear();
  dateFormatters.set(key, formatter);
  return formatter.format(date);
}
export const decisionDate = (
  app: Application,
  status: "reviewed" | "submitted",
) =>
  app[`${status}_at`] ||
  app.comments?.find(
    (comment) => comment.kind !== "comment" && comment.status === status,
  )?.at ||
  "";
export const applicationRoleId = (app: Application) => app.job_id || app.id;

export function hasRecordedSubmission(
  app?: Pick<Application, "status">,
  job?: Pick<Job, "prior_application">,
) {
  return app?.status === "submitted" || job?.prior_application === "submitted";
}

export function applicationSection(
  app: Application,
  job?: Pick<Job, "removals" | "prior_application">,
) {
  if (currentRemoval(job)) return "removed";
  return hasRecordedSubmission(app, job) ? "submitted" : "active";
}

export function applicationHref(
  app: Application,
  panel: "documents" | "activity" = "documents",
  job?: Pick<Job, "removals" | "prior_application">,
) {
  const section =
    !job && app.status === "rejected"
      ? "removed"
      : applicationSection(app, job);
  const query = new URLSearchParams({
    view: "applications",
    section,
    application: app.id,
    panel,
  });
  if (app.archived) query.set("history", "true");
  return `/discover/?${query}`;
}
export function destination(
  job: Pick<Job, "city" | "location">,
  priorities: string[],
) {
  const place = job.city || job.location || "Location unconfirmed";
  return (
    priorities.find((city) =>
      place.toLowerCase().includes(city.toLowerCase()),
    ) || place
  );
}
export function compareDestinations(
  a: string,
  b: string,
  priorities: string[],
) {
  const order = (city: string) =>
    priorities.includes(city) ? priorities.indexOf(city) : 1000;
  return order(a) - order(b) || a.localeCompare(b);
}
export function known(value: unknown) {
  return (
    value != null &&
    !["", "unknown", "not stated", "n/a", "none", "undisclosed"].includes(
      String(value).trim().toLowerCase(),
    )
  );
}

const compactNumber = new Intl.NumberFormat("en", { maximumFractionDigits: 1, notation: "compact" });
const standardNumber = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });

export function isSalaryEstimate(job: Pick<Job, "salary">) {
  return typeof job.salary === "object" && Boolean(job.salary?.estimate);
}

export function advertisedSalary(
  job: Pick<Job, "salary">,
  {
    compact = false,
    missing = "Salary not listed",
  }: { compact?: boolean; missing?: string } = {},
) {
  if (typeof job.salary === "string") {
    const value = job.salary.trim();
    return value && !/^salary not listed$/i.test(value) ? value : missing;
  }
  const salary = job.salary;
  const minimum =
    Number.isFinite(salary?.min) && Number(salary?.min) > 0
      ? salary!.min
      : undefined;
  const maximum =
    Number.isFinite(salary?.max) && Number(salary?.max) > 0
      ? salary!.max
      : undefined;
  if (!salary || (minimum == null && maximum == null)) return missing;
  const numbers = compact ? compactNumber : standardNumber;
  const amount = (value: number) =>
    compact ? numbers.format(value).toLowerCase() : numbers.format(value);
  function range(format: (value: number) => string) {
    if (minimum == null) return `Up to ${format(maximum!)}`;
    if (maximum == null) return `From ${format(minimum)}`;
    if (minimum === maximum) return format(minimum);
    return `${format(minimum)}–${format(maximum)}`;
  }
  const formatted = [
    salary.currency,
    range(amount),
    salary.period ? `/ ${salary.period}` : "",
    !compact && salary.basis === "gross_base" ? "gross base" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const display = salary.estimate ? `~${formatted}` : formatted;
  if (compact || !salary.conversion) return display;
  const { currency, rate, as_of } = salary.conversion;
  const converted = (value: number) => standardNumber.format(value * rate);
  const period = salary.period ? ` / ${salary.period}` : "";
  return `${display} (≈ ${currency} ${range(converted)}${period}, ${as_of})`;
}
