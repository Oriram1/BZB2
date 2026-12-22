import { Briefcase, Note } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

const MODES = [
  { role: "tasker" as const, label: "פרסום מטלות", Icon: Note },
  { role: "bee" as const, label: "ביצוע מטלות", Icon: Briefcase },
];

/** The publish / perform switch as drawn on the profile screen, shared with the side menu. */
export function RoleToggle({ activeRole, disabled, onSelect, className }: {
  activeRole: string | null;
  disabled?: boolean;
  onSelect: (role: "tasker" | "bee") => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label="מצב עבודה" className={cn("grid h-11 grid-cols-2 rounded-full border border-[#E3E3E3] bg-[#F3F2F1] p-[3px]", className)}>
      {MODES.map(({ role, label, Icon }) => {
        const on = activeRole === role;
        return (
          <button
            key={role}
            type="button"
            // The 44px touch minimum would push the pill out of its frame; the ::after keeps the tap area that tall.
            data-no-min-target
            aria-pressed={on}
            disabled={disabled}
            onClick={() => { if (!on) onSelect(role); }}
            className={`relative flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full text-sm after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? "bg-card font-medium text-[#242129] shadow-card" : "text-[#85838C]"}`}
          >
            <Icon size={18} aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </div>
  );
}
