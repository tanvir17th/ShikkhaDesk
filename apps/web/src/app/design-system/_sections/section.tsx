import type { ReactNode } from "react";

export function Section({ id, eyebrow, title, description, children }: { id: string; eyebrow: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-28 space-y-6 border-t py-14 first:border-t-0">
      <header className="max-w-3xl space-y-2">
        <p className="text-xs font-semibold tracking-[0.12em] text-primary uppercase">{eyebrow}</p>
        <h2 id={`${id}-title`} className="text-2xl font-semibold tracking-tight">
          {title}
        </h2>
        {description && <div className="prose-text text-muted-foreground">{description}</div>}
      </header>
      {children}
    </section>
  );
}

export function SubHeading({ children }: { children: ReactNode }) {
  return <h3 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">{children}</h3>;
}
