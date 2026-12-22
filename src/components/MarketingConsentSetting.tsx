import { type ReactNode, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";

/**
 * Turns marketing messages on or off. Shown only to people who may receive
 * marketing (18 or older); the database clears consent for minors in any case.
 * This is also where marketing messages send people to unsubscribe.
 */
export default function MarketingConsentSetting({ userId, wrap }: { userId: string; wrap: (content: ReactNode) => ReactNode }) {
  const [eligible, setEligible] = useState(false);
  const [consent, setConsent] = useState(false);

  useEffect(() => {
    void Promise.all([
      supabase.rpc("my_marketing_eligible"),
      supabase.from("profiles").select("marketing_consent").eq("user_id", userId).maybeSingle(),
    ]).then(([eligibleResult, profileResult]) => {
      setEligible(eligibleResult.data === true);
      setConsent(profileResult.data?.marketing_consent === true);
    });
  }, [userId]);

  if (!eligible) return null;

  const change = async (value: boolean) => {
    setConsent(value);
    const { error } = await supabase.from("profiles").update({ marketing_consent: value }).eq("user_id", userId);
    if (error) {
      setConsent(!value);
      toast.error("השמירה נכשלה. אפשר לנסות שוב");
    }
  };

  return wrap(
    <div id="marketing" className="flex items-center justify-between gap-3">
      <div>
        <p className="font-bold text-foreground">עדכונים והצעות מ-BZB</p>
        <p className="text-sm text-muted-foreground">דברי פרסומת במייל, ב-SMS ובהתראות. הודעות על המטלות, הצ׳אט והתשלומים שלך נשלחות בכל מקרה.</p>
      </div>
      <Switch checked={consent} onCheckedChange={(value) => void change(value)} aria-label="קבלת עדכונים והצעות" />
    </div>,
  );
}
