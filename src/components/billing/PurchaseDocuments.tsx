import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { SUPPORT_EMAIL } from "@/lib/businessContact";

type Terms = {
  phone?: string; address?: string; email?: string; complete: boolean; merchant: string; plan: string; task: string; cancel: string;
  rights: string; responsibility: string; version: string;
};

export function MerchantDetails({ service, contact = false }: { service?: "plan" | "task"; contact?: boolean }) {
  const { data, isPending } = useQuery({
    queryKey: ["purchase-terms"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("purchase_terms");
      if (error || !data) throw error ?? new Error("missing_terms");
      return data as unknown as Terms;
    },
    staleTime: 0,
  });
  if (isPending) return <p role="status">טוענים את פרטי העסק…</p>;
  if (!data?.merchant) return <p role="alert">פרטי העסק לא נטענו. לבירור אפשר לפנות אל {SUPPORT_EMAIL}</p>;
  return <div className="space-y-1 rounded-xl border border-border p-3 text-start text-sm [overflow-wrap:anywhere]">
    <p className="font-bold">פרטי העסק</p>
    <p>{data.merchant}</p>
    {!data.complete && <p className="font-semibold text-destructive">פרטי העסק טרם הושלמו.</p>}
    {contact && <>
      {data.phone && <p>טלפון - <a className="underline" href={`tel:${data.phone}`} dir="ltr">{data.phone}</a></p>}
      {data.address && <p>דואר רשום - {data.address}</p>}
    </>}
    {service && <details>
      <summary className="cursor-pointer font-semibold underline">תנאי השירות והביטול</summary>
      {[data[service], data.cancel, data.rights, data.responsibility].map(line => <p className="mt-2" key={line}>{line}</p>)}
      <p>גרסת התנאים {data.version}</p>
    </details>}
  </div>;
}

type Copy = {
  id: string; title: string; complete: boolean; lines: string[];
  failed: boolean; acknowledged: string | null; sent: string | null; delivered: string | null;
};

function DocumentCopy({ doc }: { doc: Copy }) {
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const acknowledge = async () => {
    setState("saving");
    try {
      const { error } = await supabase.rpc("confirm_purchase_document", { _id: doc.id });
      setState(error ? "failed" : "saved");
    } catch {
      setState("failed");
    }
  };
  return <details className="py-3 text-sm [overflow-wrap:anywhere]">
    <summary className="cursor-pointer font-semibold">{doc.title} · {doc.lines[2]}</summary>
    <div className="space-y-3 pt-3">
      {!doc.complete && <p className="font-bold">סיכום חלקי - פרטי העסק חסרים.</p>}
      {doc.lines.map((line, index) => <p key={index}>{line}</p>)}
      <p className="text-muted-foreground">{doc.failed ? "שליחת המייל לא הושלמה. אפשר להוריד העתק כאן ולפנות לתמיכה." : doc.delivered ? "התקבל אישור מסירה לשרת הדואר" : doc.sent ? "המייל נשלח. אין עדיין אישור מסירה" : "אין אישור שליחה במייל"}</p>
      <a className="inline-block underline" download={`BZB-${doc.id}.txt`}
        href={"data:text/plain;charset=utf-8," + encodeURIComponent(["\uFEFF" + doc.title, doc.complete ? "" : "סיכום חלקי - פרטי העסק חסרים", ...doc.lines].join("\n\n"))}>
        הורדת העתק
      </a>
      {doc.complete && (doc.acknowledged || state === "saved" ? <p role="status">אישור הקבלה נשמר</p> : <>
        <p>אישור הקבלה הוא לבחירתכם. מועד האישור יישמר ועשוי לשמש לחישוב תקופת הביטול. אפשר להוריד את המסמך גם בלי לאשר.</p>
        <Button type="button" variant="outline" disabled={state === "saving"} onClick={acknowledge}>אני מאשר/ת שקיבלתי את המסמך</Button>
        {state === "failed" && <p role="alert">לא הצלחנו לשמור את האישור. אפשר לנסות שוב.</p>}
      </>)}
    </div>
  </details>;
}

export function PurchaseDocuments({ userId }: { userId: string }) {
  const { data, isError, refetch } = useQuery({
    queryKey: ["purchase-documents", userId], gcTime: 0, staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_purchase_documents");
      if (error) throw error;
      return data as unknown as Copy[];
    },
  });
  if (isError) return <p role="alert">טעינת מסמכי העסקה נכשלה. <button className="underline" onClick={() => void refetch()}>ניסיון נוסף</button></p>;
  if (!data?.length) return null;
  return <section className="min-w-0 rounded-2xl border bg-card p-5" aria-label="מסמכי העסקאות שלי">
    <h2 className="text-lg font-bold">מסמכי העסקאות שלי</h2>
    <div className="divide-y">{data.map(doc => <DocumentCopy key={doc.id} doc={doc} />)}</div>
  </section>;
}
