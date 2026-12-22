import * as React from "react";
import { CalendarBlank } from "@phosphor-icons/react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * The native date field, drawn like the other text fields of the redesign: a
 * Hebrew placeholder at the start and an icon at the end. On its own the browser
 * shows "dd/mm/yyyy" in its own language, and an iPhone shows an empty box.
 *
 * index.css hides the browser's empty text while the placeholder is up. Both
 * give way once the field is focused or holds a half-typed date (:invalid), so
 * do not combine this with `required`. Firefox cannot be restyled and keeps its own look.
 */
export const DateInput = React.forwardRef<HTMLInputElement, Omit<React.ComponentProps<"input">, "type" | "dir">>(
  ({ className, value, ...props }, ref) => (
    <div className="relative">
      <Input
        ref={ref}
        type="date"
        dir="ltr"
        value={value}
        data-empty={value ? undefined : ""}
        className={cn(
          "peer relative [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:left-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-10 [&::-webkit-calendar-picker-indicator]:opacity-0",
          className,
        )}
        {...props}
      />
      {!value && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 start-2.5 flex items-center text-sm leading-6 text-muted-foreground peer-invalid:hidden peer-focus:hidden supports-[-moz-appearance:none]:hidden">
          יום / חודש / שנה
        </span>
      )}
      <CalendarBlank size={18} aria-hidden="true" className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 text-[#151515] supports-[-moz-appearance:none]:hidden" />
    </div>
  ),
);
DateInput.displayName = "DateInput";
