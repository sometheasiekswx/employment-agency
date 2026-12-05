"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useWorkspace } from "@/components/workspace-provider";
import { errorMessage } from "@/lib/format";
import type { Job } from "@/lib/models";

type Props = { job: Job; children: (description: string) => ReactNode };

/** Mount the editor only after we have the full advert from this exact listing. */
export function JobDescription({ job, children }: Props) {
  if (!job.description_sha256) return children(job.description ?? "");
  return (
    <LoadDescription key={`${job.id}:${job.description_sha256}`} job={job}>
      {children}
    </LoadDescription>
  );
}

function LoadDescription({ job, children }: Props) {
  const { client } = useWorkspace();
  const [description, setDescription] = useState<string>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    client.action<string>("job-description", { id: job.id, sha256: job.description_sha256 })
      .then((text) => {
        if (typeof text !== "string") throw new Error("Could not read the listing.");
        if (active) setDescription(text);
      })
      .catch((error) => { if (active) setError(errorMessage(error)); });
    return () => { active = false; };
  }, [client, job.id, job.description_sha256, retry]);
  if (description !== undefined) return children(description);
  if (error) return (
    <div role="alert">
      {error}{" "}
      <button type="button" onClick={() => { setError(""); setRetry(retry + 1); }}>
        Retry listing
      </button>
    </div>
  );
  return <p role="status">Loading listing…</p>;
}
