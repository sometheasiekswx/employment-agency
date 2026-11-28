"use client";

import { useId, useState } from "react";
import { ArrowUpRight, ChevronDown, ShieldCheck } from "lucide-react";
import type { DemoResume } from "@/lib/demo-drafts";
import "./public-preview.css";

export function PublicPreviewNotice({ resume }: { resume?: DemoResume }) {
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();
  return (
    <aside
      className="public-preview-notice"
      aria-label="Public preview information"
    >
      <button
        type="button"
        className="public-preview-toggle"
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={() => setExpanded(!expanded)}
      >
        <ShieldCheck size={16} aria-hidden="true" />
        About this demo
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      <div className="public-preview-body" id={bodyId} data-expanded={expanded}>
        <ShieldCheck size={18} aria-hidden="true" />
        <p>
          <strong>
            {resume?.pdf ? `${resume.name} · Public demo` : "Public demo"}
          </strong>{" "}
          Employer listings can close. Application history includes sample
          records. Imported résumés and new drafts stay in this tab. The demo
          sends no applications.
        </p>
        <div className="public-preview-links">
          {resume?.pdf && (
            <a href={resume.pdf} target="_blank" rel="noopener noreferrer">
              View résumé (PDF) <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          )}
          <a
            href="https://github.com/sometheasiekswx/employment-agency#quickstart"
            target="_blank"
            rel="noopener noreferrer"
          >
            Get the local app <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </div>
      </div>
    </aside>
  );
}
