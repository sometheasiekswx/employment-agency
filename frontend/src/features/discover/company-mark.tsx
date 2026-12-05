"use client";

import { useState } from "react";
import Image from "next/image";
import type { Job } from "@/lib/models";

type LogoInk = "light" | "dark" | "opaque";
const inkBySource = new Map<string, LogoInk>();

// The same verified PNG can appear in a column and the inspector. Sample it
// once and keep only its tone, never the pixels or a reference to the image.
function logoInk(image: HTMLImageElement): LogoInk | undefined {
  const source = image.src;
  const cached = inkBySource.get(source);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  try {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return;
    context.drawImage(image, 0, 0, 32, 32);
    const { data } = context.getImageData(0, 0, 32, 32);
    let opacity = 0;
    let brightness = 0;
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3];
      opacity += alpha;
      brightness += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) * alpha;
    }
    // Leave logos with their own background alone, including rounded corners.
    const coverage = opacity / (255 * (data.length / 4));
    const ink =
      !opacity || coverage > 0.95 ? "opaque" : brightness / opacity < 128 ? "dark" : "light";
    if (inkBySource.size >= 128) inkBySource.delete(inkBySource.keys().next().value!);
    inkBySource.set(source, ink);
    return ink;
  } catch {
    // Some privacy settings block canvas reads. Keep the verified image.
    return;
  }
}

export function CompanyMark({
  name,
  logoUrl,
}: {
  name: string;
  logoUrl?: string;
}) {
  const [failed, setFailed] = useState<string>();
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => Array.from(part)[0] || "")
      .join("")
      .toLocaleUpperCase() || "?";
  // Only verified, same-origin workspace assets may load in this mark.
  const source =
    logoUrl && /^\/(?:api\/company-logo|demo\/company-logos)\/[0-9a-f]{64}\.png$/.test(logoUrl)
      ? logoUrl
      : undefined;

  return (
    <span aria-hidden="true" className="discover-employer-mark">
      {source && failed !== source ? (
        <Image
          key={source}
          alt=""
          src={source}
          width={40}
          height={40}
          unoptimized
          onLoad={({ currentTarget }) => {
            const ink = logoInk(currentTarget);
            if (ink) currentTarget.dataset.logoInk = ink;
          }}
          onError={() => setFailed(source)}
        />
      ) : initials}
    </span>
  );
}

export function employerLogo(job: Job) {
  return job.hiring_employer_verified ? job.company?.logo_url : undefined;
}
