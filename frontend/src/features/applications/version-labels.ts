import { displayDate } from "@/lib/format";
import type { Application, HistoryVersion } from "@/lib/models";

const statuses = {
  draft: "Draft",
  reviewed: "Reviewed",
  submitted: "Submitted",
  rejected: "Rejected",
};

export function applicationStatusLabel(
  status: Application["status"],
  preview = false,
) {
  return preview && status === "submitted"
    ? "Sample submission"
    : statuses[status];
}

export interface VersionLabel {
  application: Application;
  title: string;
  date: string;
  label: string;
  note?: string;
}

function creationTime(application: Application) {
  const time = Date.parse(application.created_at || "");
  return Number.isNaN(time) ? -Infinity : time;
}

/** Number the role's application records without hiding preserved decisions. */
export function applicationVersionLabels(
  applications: Application[],
  current: Application,
  timezone: string,
  preview = false,
): VersionLabel[] {
  const versions = applications.filter((application) =>
    current.job_id
      ? application.job_id === current.job_id
      : application.id === current.id,
  );
  if (!versions.some((application) => application.id === current.id))
    versions.push(current);
  // Equal or missing dates retain persisted order, including imports.
  versions.sort((a, b) => {
    const first = creationTime(a);
    const second = creationTime(b);
    return first === second ? 0 : first < second ? -1 : 1;
  });
  return versions.map((application, index) => {
    const status = application.document_correction
      ? "Reserved files · Not sent"
      : applicationStatusLabel(application.status, preview);
    const title = `Version ${index + 1} · ${status}`;
    const date = application.created_at
      ? displayDate(application.created_at, timezone)
      : "Date not recorded";
    const note = application.submission_correction
      ? "Submission record corrected; the original decision is preserved."
      : application.submission_recovery
        ? "Recovery record from a corrected submission."
        : undefined;
    return { application, title, date, label: `${title} · ${date}`, note };
  });
}

/** Number each requested role once. A folder can contain several decisions. */
export function labelHistory(
  versions: HistoryVersion[],
  applications: Application[],
  timezone: string,
  preview = false,
) {
  const byRole = new Map<string, Application[]>();
  const byFolder = new Map<string, Application[]>();
  for (const application of applications) {
    const { job_id, folder } = application;
    if (job_id) {
      const role = byRole.get(job_id);
      if (role) role.push(application);
      else byRole.set(job_id, [application]);
    }
    if (folder) {
      const records = byFolder.get(folder);
      if (records) records.push(application);
      else byFolder.set(folder, [application]);
    }
  }
  const labels = new Map<Application, VersionLabel>();
  function labelFor(record: Application) {
    if (!labels.has(record)) {
      const role = byRole.get(record.job_id) ?? [record];
      for (const label of applicationVersionLabels(role, record, timezone, preview))
        labels.set(label.application, label);
    }
    return labels.get(record)!;
  }
  return versions.map((version) => {
    // Only a full canonical folder match identifies the saved files.
    const folder = ["applications", version.city, version.company, version.job, version.label].join("/");
    const records = (byFolder.get(folder) ?? []).map(labelFor);
    const single = records.length === 1 ? records[0] : undefined;
    return {
      ...version,
      display: {
        title: single?.title ?? (records.length ? "Shared document version" : "Preserved document version"),
        date: single?.date ?? displayDate(version.generated_at, timezone),
        records,
      },
    };
  });
}
