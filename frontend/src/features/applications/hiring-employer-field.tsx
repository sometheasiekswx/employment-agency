"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Field } from "@/components/controls";
import { useDraft } from "@/components/unsaved";

export type Employer = { id: string; name: string; aliases?: string[] };
export type EmployerChoice = { name: string; id?: string };

export function employerNameKey(name: string) {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function HiringEmployerField({ employers, value, suggestion, onChange }: {
  employers: Employer[];
  value: EmployerChoice;
  suggestion: string;
  onChange: (choice: EmployerChoice) => void;
}) {
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);
  const { setDirty } = useDraft();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const query = employerNameKey(value.name);
  const matches = query ? employers.filter(({ name, aliases = [] }) =>
    [name, ...aliases].some((label) => employerNameKey(label).includes(query)),
  ) : [];
  const expanded = open && matches.length > 0;
  const active = expanded ? matches[activeIndex] : undefined;

  useEffect(() => {
    if (active) list.current?.children[activeIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [active, activeIndex]);

  function close() {
    setOpen(false);
    setActiveIndex(-1);
  }
  function choose(employer: Employer) {
    onChange({ id: employer.id, name: employer.name });
    setDirty(true);
    close();
  }

  return (
    <div className="hiring-employer-field">
      <Field
        label="Hiring employer"
        placeholder={suggestion || "Search or enter a company"}
        aria-description={suggestion && !value.name ? `Confirm employer to use ${suggestion}, or type another name.` : undefined}
        name="name"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={active ? listId + "-" + active.id : undefined}
        value={value.name}
        required={!suggestion}
        maxLength={300}
        onFocus={() => setOpen(!value.id)}
        onBlur={close}
        onChange={(event) => {
          onChange({ name: event.currentTarget.value });
          setActiveIndex(-1);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (matches.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setOpen(true);
            const last = matches.length - 1;
            if (event.key === "ArrowDown") {
              setActiveIndex(activeIndex >= last ? 0 : activeIndex + 1);
            } else {
              setActiveIndex(activeIndex <= 0 ? last : activeIndex - 1);
            }
          } else if (active && event.key === "Enter") {
            event.preventDefault();
            choose(active);
          } else if (expanded && event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
      />
      <ul ref={list} id={listId} role="listbox" aria-label="Matching companies" hidden={!expanded}>
        {expanded && matches.map((employer, index) => (
          <li
            key={employer.id}
            id={listId + "-" + employer.id}
            role="option"
            aria-selected={index === activeIndex}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(employer)}
          >
            {employer.name}
          </li>
        ))}
      </ul>
    </div>
  );
}
