import Link from "next/link";
import { Check, ChevronRight } from "lucide-react";
import { useDraft } from "@/components/unsaved";
import { useWorkspace } from "@/components/workspace-provider";

export function FirstApplication() {
  const { state } = useWorkspace();
  const { canLeave } = useDraft();
  const confirmed = state.facts.filter(
    (fact) => fact.confirmed && !fact.conflict && !fact.retired,
  ).length;
  const review = state._master.exists && state._master.changed;
  const needsName = confirmed > 0 && !state.identity.name?.trim();
  const profile = state.profiles.length > 0;
  const experience = {
    title: "Add your experience",
    detail: "Import a resume or add a skill, then confirm the facts for your CV.",
    href: "/career/#import-resume",
    done: false,
  };
  if (review) {
    experience.title = "Review your master resume";
    experience.detail = "Check what changed and confirm the facts you want to use.";
    experience.href = "/career/#master-resume";
  } else if (needsName) {
    experience.title = "Add your name";
    experience.detail = "Your experience is saved. Enter the name to put on your CV.";
    experience.href = "/career/#career-details";
  } else if (confirmed) {
    experience.title = "Career evidence";
    experience.detail = `${confirmed} confirmed ${confirmed === 1 ? "fact" : "facts"}`;
    experience.href = "/career/";
    experience.done = true;
  }
  const steps = [
    experience,
    {
      title: profile ? "Search profile saved" : "Choose roles and locations",
      detail: profile
        ? "Review your preferences or add another search profile."
        : "Create a search profile to see how well a job fits.",
      href: "/search/#search-profiles",
      done: profile,
    },
    {
      title: "Add a job",
      detail: "Paste an advert or import a link. Open the saved role to prepare a draft.",
      href: "/search/#add-opportunity",
      done: false,
    },
  ];
  const next = steps.findIndex((step) => !step.done);

  return (
    <section className="first-application" aria-labelledby="first-title">
      <h2 id="first-title">Prepare your first application</h2>
      <p>You can start anywhere. Preparing a draft sends nothing to an employer.</p>
      <ol role="list">
        {steps.map(({ title, detail, href, done }, index) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={index === next ? "step" : undefined}
              onNavigate={(event) => {
                if (!canLeave()) event.preventDefault();
              }}
            >
              <span className="first-step-number" data-done={done}>
                {done ? <Check size={18} aria-hidden="true" /> : index + 1}
                {done && <span className="visually-hidden">Complete</span>}
              </span>
              <span>
                <strong>{title}</strong>
                {detail}
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
