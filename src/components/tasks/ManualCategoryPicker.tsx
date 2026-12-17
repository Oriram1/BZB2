import { GraduationCap } from "@phosphor-icons/react";
import { categories } from "@/lib/categories";
import { figmaCategoryIcon } from "./figmaCategoryIcons";

const order = ["housework", "handyman", "babysitting", "pets", "gardening", "tutoring", "other"];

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
            className={`flex min-h-[98px] flex-col items-center justify-center gap-2 rounded-[8px] border-[1.2px] p-[18px] text-sm font-medium leading-5 text-[#39374A] transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${value === "handyman" ? "border-[#F8E8C9] bg-[#F8E8C9]/25" : value === "gardening" ? "border-[#DDF0E3] bg-[#DDF0E3]/25" : "border-[#E9E9EB] bg-card"}`}
          >
            <span className={`flex size-8 items-center justify-center rounded-full ${value === "handyman" ? "bg-[#F8EBCB]" : value === "gardening" ? "bg-[#E2F0E6]" : ""}`}>
              <Icon size={16} aria-hidden="true" />
            </span>
            {category.label}
          </button>
        );
      })}
    </div>
  );
}
