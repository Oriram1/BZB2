import type { ReactNode } from "react";
import { CaretLeft, CaretRight, Wallet } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import FormSection from "@/components/FormSection";
import ManualCategoryPicker from "@/components/tasks/ManualCategoryPicker";
import { SHORT_DESC_MAX } from "@shared/taskLimits.ts";
import { FIGMA_FIELD as FIELD, FIGMA_LABEL } from "@/lib/figmaField";
import type { ReviewField, ReviewForm } from "@/lib/taskForm";

const FieldLabel = ({ id, htmlFor, children }: { id?: string; htmlFor?: string; children: ReactNode }) => (
  <Label id={id} htmlFor={htmlFor} className={FIGMA_LABEL}>{children}</Label>
);

/** The "Self filling" frame: category, details and pay on one page, then the cost note and the two buttons. */
export default function SelfFillingStep({ form, onChange, costText, onBack, onNext }: {
  form: ReviewForm;
  onChange: (field: ReviewField, value: string) => void;
  costText: string;
  onBack: () => void;
  onNext: () => void;
}) {
  return (
    <div className="flex flex-col gap-6">
      <FormSection title="פרטי המטלה">
        <ManualCategoryPicker value={form.category} onSelect={(category) => onChange("category", category)} />
      </FormSection>

      <FormSection title="פרטי המטלה">
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor="taskName">מה צריך לעשות?</FieldLabel>
          <Input id="taskName" value={form.taskName} onChange={(event) => onChange("taskName", event.target.value)}
            placeholder="ניקוי חלונות הדירה..." className={`h-12 ${FIELD}`} />
        </div>
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor="shortDesc">תיאור קצר (עד {SHORT_DESC_MAX} תווים)</FieldLabel>
          <Input id="shortDesc" value={form.shortDesc} onChange={(event) => onChange("shortDesc", event.target.value)}
            maxLength={SHORT_DESC_MAX} placeholder="ניקוי 4 חלונות גדולים בסלון..." className={`h-12 ${FIELD}`} />
        </div>
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor="fullDesc">תיאור מפורט</FieldLabel>
          <Textarea id="fullDesc" dir="rtl" value={form.fullDesc} onChange={(event) => onChange("fullDesc", event.target.value)}
            placeholder="מה כולל הביצוע, דרישות מיוחדות, ציוד נדרש וכו'..." className={`h-[105px] min-h-[105px] ${FIELD}`} />
        </div>
      </FormSection>

      <FormSection title="תשלום ועובדים">
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor="payment">תשלום מוצע</FieldLabel>
          <div className="relative">
            <Input id="payment" type="text" inputMode="numeric" value={form.payment} onChange={(event) => onChange("payment", event.target.value)}
              placeholder="0" className={`h-12 ${FIELD} pe-9`} />
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 end-2.5 flex items-center text-sm leading-6 text-muted-foreground">₪</span>
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <FieldLabel id="payment-type-label">סוג התשלום</FieldLabel>
          <Select value={form.paymentType} onValueChange={(value) => onChange("paymentType", value)}>
            <SelectTrigger aria-labelledby="payment-type-label" className={`h-12 ${FIELD} text-muted-foreground [&>svg]:-me-[3px] [&>svg]:text-[#151515] [&>svg]:opacity-100`}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="task">למשימה (פיקס)</SelectItem>
              <SelectItem value="hour">לשעה</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor="workers">מספר עובדים נדרש</FieldLabel>
          <Input id="workers" type="text" inputMode="numeric" value={form.workers} onChange={(event) => onChange("workers", event.target.value)}
            className={`h-12 ${FIELD} text-muted-foreground`} />
        </div>
      </FormSection>

      <hr className="border-t-[0.8px] border-[#E9E9EB]" />

      <div className="flex min-h-[106px] items-center gap-2 rounded-[8px] border border-[#E86E40]/[.14] bg-[#FFF2EE] px-[14px] pb-[14px] pt-[11px] text-start text-[#151515]">
        <div className="flex-1">
          <p className="text-[15px] font-semibold leading-5">עלות הפרסום:</p>
          <p className="mt-[3px] max-w-[253px] text-xs leading-[18px] sm:max-w-none">{costText}</p>
        </div>
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-[#E86E40]/25 text-primary"><Wallet size={20} aria-hidden="true" /></span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" onClick={onBack}
          className="h-12 gap-2 rounded-full border-primary bg-transparent px-5 text-sm font-medium text-primary hover:bg-primary-soft hover:text-primary [&_svg]:size-[18px]">
          <CaretRight size={18} aria-hidden="true" />הקודם
        </Button>
        <Button type="button" onClick={onNext}
          className="h-12 gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90 [&_svg]:size-[18px]">
          הבא<CaretLeft size={18} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
