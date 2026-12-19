import { Input } from "@/components/ui/input";

export function validPayment(value: string) {
  return value === "" || (/^\d{1,10}([.,]\d{1,2})?$/.test(value) && Number(value.replace(",", ".")) > 0);
}

export function CompletionPayment({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label className="space-y-2 text-start text-sm">
      <span className="font-semibold">סכום ששולם בפועל לכל מבצע בש״ח (לא חובה)</span>
      <Input inputMode="decimal" dir="ltr" value={value} aria-invalid={!validPayment(value)}
        onChange={(event) => onChange(event.target.value)} />
      <span className="block text-xs text-muted-foreground">
        יש למלא רק אם כל המבצעים קיבלו את אותו סכום. הדיווח ייכלל בסיכום להורים גם לאחר מחיקת המטלה.
      </span>
      {!validPayment(value) && <span role="alert" className="block text-destructive">יש להזין סכום חיובי עם עד שתי ספרות אחרי הנקודה.</span>}
    </label>
  );
}
