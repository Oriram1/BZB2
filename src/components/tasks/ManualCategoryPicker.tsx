import { GraduationCap } from "@phosphor-icons/react";
import { categories } from "@/lib/categories";
import { figmaCategoryIcon } from "./figmaCategoryIcons";

const order = ["housework", "handyman", "babysitting", "pets", "gardening", "tutoring", "other"];

// Figma's colored tiles show the active (pressed/hover/focus) state, not a
// standing highlight. Each category tints its own tile and icon circle.
const activeTint: Record<string, string> = {
  handyman: "hover:border-[#F8E8C9] hover:bg-[#F8E8C9]/25 active:border-[#F8E8C9] active:bg-[#F8E8C9]/25 focus-visible:border-[#F8E8C9] focus-visible:bg-[#F8E8C9]/25 [&:is(:hover,:active,:focus-visible)>span]:bg-[#F8E8C9]",
  gardening: "hover:border-[#DDF0E3] hover:bg-[#DDF0E3]/25 active:border-[#DDF0E3] active:bg-[#DDF0E3]/25 focus-visible:border-[#DDF0E3] focus-visible:bg-[#DDF0E3]/25 [&:is(:hover,:active,:focus-visible)>span]:bg-[#DDF0E3]",
  tutoring: "hover:border-[#E8E2FC] hover:bg-[#E8E2FC]/25 active:border-[#E8E2FC] active:bg-[#E8E2FC]/25 focus-visible:border-[#E8E2FC] focus-visible:bg-[#E8E2FC]/25 [&:is(:hover,:active,:focus-visible)>span]:bg-[#E8E2FC]",
};
const defaultTint = "hover:border-[#FCE9E2] hover:bg-[#FCE9E2]/25 active:border-[#FCE9E2] active:bg-[#FCE9E2]/25 focus-visible:border-[#FCE9E2] focus-visible:bg-[#FCE9E2]/25 [&:is(:hover,:active,:focus-visible)>span]:bg-[#FCE9E2]";

/** The category selection screen shown before the manual task form. */
export default function ManualCategoryPicker({ onSelect }: { onSelect: (category: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3" role="group" aria-label="בחירת קטגוריה">
      {order.map((value) => {
        const category = categories.find((item) => item.value === value)!;
        const Icon = value === "tutoring" ? GraduationCap : figmaCategoryIcon(value);
        return (
          <button
            key={value}
            type="button"
            onClick={() => onSelect(value)}
            className={`flex min-h-[98px] flex-col items-center justify-center gap-2 rounded-[8px] border-[1.2px] p-[18px] text-sm font-medium leading-5 text-[#39374A] transition-colors border-[#E9E9EB] bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${activeTint[value] ?? defaultTint}`}
          >
            <span className="flex size-[30px] items-center justify-center rounded-full text-[#39374A] transition-colors">
              <Icon size={16} aria-hidden="true" />
            </span>
            {category.label}
          </button>
        );
      })}
    </div>
  );
}
