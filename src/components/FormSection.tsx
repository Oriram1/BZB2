import { useId, type ReactNode } from "react";
import { FIGMA_CARD } from "@/lib/figmaField";

/** A titled group of fields as drawn on the "Self filling" frame: the heading sits above its white card. */
export default function FormSection({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-start text-lg font-semibold leading-6 text-[#151515]">{title}</h2>
      <div className={`flex flex-col gap-6 ${FIGMA_CARD}`}>{children}</div>
    </section>
  );
}
