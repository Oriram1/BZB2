import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import AuthLayout from "@/components/AuthLayout";
import { SearchingBee, TrustedBee, WritingBee } from "@/components/onboarding/BeeScenes";
import { Button } from "@/components/ui/button";
import { FIGMA_CARD, FIGMA_PRIMARY_BUTTON } from "@/lib/figmaField";
import { markOnboardingSeen } from "@/lib/onboarding";
import { ROUTES } from "@/lib/routes";
import { cn } from "@/lib/utils";

/** The three steps of "how it works" on the landing page. Tints are those of the category tiles. */
const STEPS = [
  { Scene: WritingBee, tint: "border-[#F8E8C9] bg-[#FDF9F1]", title: "מפרסמים מטלה",
    text: "כותבים מה צריך, קובעים תשלום ומקבלים פניות מצעירים באזור." },
  { Scene: SearchingBee, tint: "border-[#DDEAF8] bg-[#EEF4FB]", title: "מוצאים עבודה קרוב לבית",
    text: "רואים מטלות באזור, בוחרים מה שמתאים ומרוויחים כסף." },
  { Scene: TrustedBee, tint: "border-[#E8E2FC] bg-[#F9F7FE]", title: "יודעים עם מי עובדים",
    text: "דירוגים וביקורות עוזרים לבחור. מתחת לגיל\u00a018 נדרש אישור הורה לפני הגשת מועמדות, פרסום מטלה או התכתבות בצ׳אט." },
];
const LAST = STEPS.length - 1;
const SECONDARY_ACTION = "-mb-2 mt-1 flex min-h-11 items-center justify-center rounded-full text-sm font-medium leading-5 text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Three swipeable steps before a publisher's sign-up form. The scroll position is the only record of the current step. */
const Onboarding = ({ onDone }: { onDone: () => void }) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [furthest, setFurthest] = useState(0);

  const onScroll = () => {
    const track = trackRef.current;
    if (!track?.clientWidth) return;
    // scrollLeft runs below zero in a right-to-left page.
    const reached = Math.min(LAST, Math.round(Math.abs(track.scrollLeft) / track.clientWidth));
    setStep(reached);
    setFurthest((previous) => Math.max(previous, reached));
  };

  const goTo = (index: number) => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    trackRef.current?.scrollTo({ left: -index * trackRef.current.clientWidth, behavior: reduced ? "auto" : "smooth" });
  };

  const finish = () => {
    markOnboardingSeen();
    onDone();
  };

  const next = () => {
    if (step < LAST) goTo(step + 1);
    else finish();
  };

  return (
    <AuthLayout width="max-w-[358px]">
      <section aria-roledescription="קרוסלה" aria-labelledby="onboarding-title" className={`my-auto ${FIGMA_CARD}`}>
        <h1 id="onboarding-title" className="sr-only">היכרות עם BZB</h1>
        <div ref={trackRef} onScroll={onScroll} role="group" aria-label="שלבי ההיכרות"
          className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain rounded-[8px] [scrollbar-width:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-scrollbar]:hidden">
          {STEPS.map(({ Scene, tint, title, text }, index) => (
            <div key={title} role="group" aria-roledescription="שלב" aria-label={`${index + 1} מתוך ${STEPS.length}`} aria-hidden={index !== step}
              className="w-full shrink-0 snap-center snap-always">
              <div className={cn("overflow-hidden rounded-[8px] border-[1.2px]", tint)}>
                <Scene state={index === step ? "active" : index <= furthest ? "seen" : "pending"} />
              </div>
              <div className="flex flex-col items-center gap-2 pt-5 text-center">
                <h2 className="text-[22px] font-semibold leading-8 text-foreground">{title}</h2>
                <p className="min-h-[60px] max-w-[290px] text-sm leading-5 text-muted-foreground">{text}</p>
              </div>
            </div>
          ))}
        </div>
        <p role="status" className="sr-only">{`שלב ${step + 1} מתוך ${STEPS.length}: ${STEPS[step].title}`}</p>

        <div className="flex justify-center py-1">
          {STEPS.map(({ title }, index) => (
            <button key={title} type="button" onClick={() => goTo(index)} aria-label={`שלב ${index + 1}: ${title}`} aria-current={index === step ? "step" : undefined}
              className="grid h-11 min-w-8 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className={cn("h-2 rounded-full transition-colors duration-200", index === step ? "w-6 bg-primary" : "w-2 bg-[#C9C8CF]")} />
            </button>
          ))}
        </div>

        <div className="flex flex-col">
          <Button type="button" onClick={next} className={FIGMA_PRIMARY_BUTTON}>{step < LAST ? "הבא" : "בואו נתחיל"}</Button>
          {step < LAST
            ? <button type="button" onClick={finish} className={SECONDARY_ACTION}>דילוג</button>
            : <Link to={ROUTES.tasks} onClick={markOnboardingSeen} className={SECONDARY_ACTION}>צפייה במטלות ללא הרשמה</Link>}
        </div>
      </section>
    </AuthLayout>
  );
};

export default Onboarding;
