import type { ReactNode } from "react";
import { ChevronDown, Ellipsis, Share, SquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FIGMA_MESSAGE_POPUP, FIGMA_MESSAGE_TITLE, FIGMA_PRIMARY_BUTTON } from "@/lib/figmaField";
import { shareIsBehindMenu } from "@/lib/push";

/** A control drawn the way it looks on the phone, so it is found by eye. */
const Key = ({ children }: { children: ReactNode }) => (
  <span className="mx-0.5 inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[#E3E3E3] bg-[#F4F4F5] px-2 align-middle text-[15px] font-medium leading-none text-[#151515]">{children}</span>
);

const Step = ({ number, hint, children }: { number: number; hint?: ReactNode; children: ReactNode }) => (
  <li className="flex gap-3 border-b-[0.8px] border-[#E9E9EB] py-2.5 last:border-b-0">
    <span aria-hidden="true" className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-[#151515]">{number}</span>
    <div className="min-w-0 flex-1">
      <p className="text-base leading-8 text-[#151515]">{children}</p>
      {hint && <p className="mt-0.5 text-[13px] leading-6 text-muted-foreground">{hint}</p>}
    </div>
  </li>
);

/**
 * iOS has no install button a site may press, so this shows the way by hand.
 * From version 26 Safari keeps Share behind "..." and folds the end of its list.
 */
const InstallStepsDialog = ({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (open: boolean) => void; onDone: () => void }) => {
  const behindMenu = shareIsBehindMenu();
  const steps: { text: ReactNode; hint?: ReactNode }[] = [
    ...(behindMenu ? [{
      text: <>לוחצים על <Key><Ellipsis size={18} role="img" aria-label="שלוש נקודות" /></Key> בסרגל הדפדפן</>,
      hint: "כפתור השיתוף כבר בסרגל? מתחילים ממנו.",
    }] : []),
    { text: <>לוחצים על <Key><Share size={17} aria-hidden="true" />שיתוף</Key>{!behindMenu && " בסרגל הדפדפן"}</> },
    {
      text: <>בוחרים <Key><SquarePlus size={17} aria-hidden="true" />הוספה למסך הבית</Key></>,
      hint: behindMenu
        ? <>לא מופיע? גוללים למטה, או לוחצים על <ChevronDown size={16} className="inline align-middle" role="img" aria-label="החץ למטה" /></>
        : "לא מופיע? גוללים למטה ברשימה.",
    },
    { text: <>לוחצים על <Key>הוספה</Key></> },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent dir="rtl" className={FIGMA_MESSAGE_POPUP}>
        <img src="/icon-192.png" alt="" aria-hidden="true" className="size-16 rounded-[14px] shadow-card" />
        <DialogTitle className={`mt-[14px] ${FIGMA_MESSAGE_TITLE}`}>הוספת BZB למסך הבית</DialogTitle>
        <DialogDescription className="mt-2 max-w-[301px] text-sm leading-5 text-muted-foreground">באייפון, התראות מגיעות רק אחרי ההוספה.</DialogDescription>
        <ol className="mt-4 w-full text-start">
          {steps.map((step, index) => <Step key={index} number={index + 1} hint={step.hint}>{step.text}</Step>)}
        </ol>
        <Button type="button" className={`mt-4 w-full ${FIGMA_PRIMARY_BUTTON}`} onClick={onDone}>הבנתי</Button>
      </DialogContent>
    </Dialog>
  );
};

export default InstallStepsDialog;
