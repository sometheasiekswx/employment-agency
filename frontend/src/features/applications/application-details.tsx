import type { Application, Job } from "@/lib/models";
import {
  advertisedSalary,
  isSalaryEstimate,
  decisionDate,
  displayDate,
  known,
} from "@/lib/format";

export function ApplicationDetails({
  app,
  job,
  timezone,
}: {
  app: Application;
  job: Partial<Job>;
  timezone: string;
}) {
  const submissionTime = app.submission_time;
  const submitted = submissionTime
    ? `${displayDate(submissionTime.at, timezone)}${submissionTime.assumed ? " (time assumed)" : ""}`
    : displayDate(decisionDate(app, "submitted"), timezone);
  const rows: [string, string | undefined, boolean?][] = [
    ["Location", job.location],
    ["Work arrangement", job.work_arrangement],
    [isSalaryEstimate(job) ? "Estimated salary" : "Advertised salary", advertisedSalary(job)],
    ["Listing posted", job.posted_at, true],
    ["Listing reposted", job.reposted_at, true],
    ["Application deadline", job.closes, true],
    ["Availability", job.availability],
    ["Last checked", job.checked_at, true],
    ["Generated", app.created_at, true],
    ["Reviewed", decisionDate(app, "reviewed"), true],
    ["Submitted", submissionTime || decisionDate(app, "submitted") ? submitted : undefined],
  ];
  return (
    <dl className="application-details">
      {rows
        .filter(([, value]) => known(value))
        .map(([label, value, date]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{date ? displayDate(value, timezone) : value}</dd>
          </div>
        ))}
    </dl>
  );
}
