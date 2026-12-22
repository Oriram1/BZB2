import { GraduationCap, Leaf, type Icon as PhosphorIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { categories } from "@/lib/categories";
import { figmaCategoryIcon } from "./figmaCategoryIcons";

const order = ["housework", "handyman", "babysitting", "pets", "gardening", "tutoring", "other"];

/** This form is drawn with its own icon for these two; the rest are the shared ones. */
const ownIcons: Record<string, PhosphorIcon> = { gardening: Leaf, tutoring: GraduationCap };

// Figma's coloured tiles are the active state: the tile, its border and the icon
// circle take the category's tint. Hover previews the tile without the circle.
const tints: Record<string, { tile: string; hover: string; circle: string }> = {
  handyman: { tile: "border-[#F8E8C9] bg-[#FDF9F1]", hover: "hover:border-[#F8E8C9] hover:bg-[#FDF9F1]", circle: "bg-[#F8E8C9]" },
  babysitting: { tile: "border-[#DDEAF8] bg-[#F6F9FD]", hover: "hover:border-[#DDEAF8] hover:bg-[#F6F9FD]", circle: "bg-[#DDEAF8]" },
  gardening: { tile: "border-[#DDF0E3] bg-[#F6FBF8]", hover: "hover:border-[#DDF0E3] hover:bg-[#F6FBF8]", circle: "bg-[#DDF0E3]" },
  tutoring: { tile: "border-[#E8E2FC] bg-[#F9F7FE]", hover: "hover:border-[#E8E2FC] hover:bg-[#F9F7FE]", circle: "bg-[#E8E2FC]" },
  other: { tile: "border-[#E5E1D8] bg-[#F8F7F5]", hover: "hover:border-[#E5E1D8] hover:bg-[#F8F7F5]", circle: "bg-[#E5E1D8]" },
};
const defaultTint = { tile: "border-[#FCE9E2] bg-[#FEFAF8]", hover: "hover:border-[#FCE9E2] hover:bg-[#FEFAF8]", circle: "bg-[#FCE9E2]" };

/** The category tiles at the top of the self-filling form. */
export default function ManualCategoryPicker({ value, onSelect }: { value: string; onSelect: (category: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-x-[9px] gap-y-[11px]" role="radiogroup" aria-label="בחירת קטגוריה">
      {order.map((item) => {
        const category = categories.find((entry) => entry.value === item)!;
        const Icon = ownIcons[item] ?? figmaCategoryIcon(item);
        const tint = tints[item] ?? defaultTint;
        const selected = value === item;
        return (
          <button
            key={item}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onSelect(item)}
            className={cn(
              "flex h-[98px] flex-col items-center justify-center gap-1.5 rounded-[8px] border-[1.2px] p-[18px] text-sm font-medium leading-5 text-[#39374A] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              selected ? tint.tile : cn("border-[#E9E9EB] bg-card", tint.hover),
            )}
          >
            <span className={cn("flex items-center justify-center rounded-full", selected && cn("size-[30px] text-[#151515]", tint.circle))}>
              <Icon size={selected ? 14 : 16} aria-hidden="true" />
            </span>
            {category.label}
          </button>
        );
      })}
    </div>
  );
}
