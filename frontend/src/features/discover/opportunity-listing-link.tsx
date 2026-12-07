import type { ReactNode } from "react";
import { safeUrl } from "@/lib/format";

export function OpportunityListingLink({
  url,
  children,
  className,
  label,
  title,
  fallback,
}: {
  url?: string;
  children: ReactNode;
  fallback?: ReactNode;
  className?: string;
  label?: string;
  title?: string;
}) {
  const href = safeUrl(url);
  if (!href) return fallback ?? null;

  return (
    <a
      href={href}
      className={className}
      aria-label={label}
      title={title}
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  );
}
