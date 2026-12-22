import { useEffect } from "react";
import { Link, Navigate } from "react-router-dom";
import { ArrowLeft, CaretLeft, ShieldCheck } from "@phosphor-icons/react";
import figmaBee from "@/assets/assistant/figma-bee.png";
import figmaBeeFront from "@/assets/assistant/figma-bee-front.svg";
import AuthLayout from "@/components/AuthLayout";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { FIGMA_CARD, FIGMA_MESSAGE_POPUP, FIGMA_MESSAGE_TITLE, FIGMA_PRIMARY_BUTTON, FIGMA_SECONDARY_BUTTON } from "@/lib/figmaField";
import { warmUpGoogleIdentity } from "@/lib/loadGoogleIdentity";
import { ROUTES } from "@/lib/routes";

const LEGAL_LINKS = [
  { label: "תנאי השימוש", to: ROUTES.terms },
  { label: "מדיניות הפרטיות", to: ROUTES.privacy },
  { label: "ביטול עסקה", to: ROUTES.cancelTransaction },
];

/** Parents are recipients, not users: there is nothing here for them to sign up for, so it stays closed until asked for. */
const ParentsInfo = () => (
  <Dialog>
    <DialogTrigger className="flex min-h-12 w-full items-center gap-2.5 rounded-[8px] bg-secondary px-[14px] text-start text-sm font-semibold leading-5 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
      <ShieldCheck size={20} className="shrink-0 text-[#8B85C9]" aria-hidden="true" />
      <span className="flex-1">מידע להורים</span>
      <CaretLeft size={16} className="shrink-0" aria-hidden="true" />
    </DialogTrigger>
    <DialogContent dir="rtl" className={FIGMA_MESSAGE_POPUP}>
      <img src={figmaBeeFront} alt="" aria-hidden="true" className="size-[71px]" />
      <DialogTitle className={`mt-[14px] ${FIGMA_MESSAGE_TITLE}`}>מידע להורים</DialogTitle>
      <DialogDescription asChild>
        <div className="mt-3 flex max-w-[301px] flex-col gap-3 text-base leading-6 text-muted-foreground [&>p]:[text-wrap:balance]">
          <p>אין צורך לפתוח חשבון נפרד. ניתן להוסיף את כתובת האימייל שלך בפרופיל של הילד או הילדה ולקבל עדכון בעת התחברות לחשבון.</p>
          <p>מתחת לגיל 18 נדרש גם אישור הורה, לפני הגשת מועמדות, פרסום מטלה או התכתבות בצ׳אט.</p>
        </div>
      </DialogDescription>
      <DialogClose asChild>
        <Button type="button" className={`mt-6 w-full ${FIGMA_PRIMARY_BUTTON}`}>הבנתי</Button>
      </DialogClose>
    </DialogContent>
  </Dialog>
);

/** Welcome screen: one way to create an account for both roles comes first, signing in second. */
const Welcome = () => {
  // Both ways in open on the Google button, which stays locked until Google's script arrives.
  useEffect(warmUpGoogleIdentity, []);
  return (
  <AuthLayout width="max-w-[358px]">
    <div className={`my-auto flex flex-col gap-5 ${FIGMA_CARD}`}>
      <div className="flex flex-col items-center gap-2 pt-1.5 text-center">
        <img src={figmaBee} alt="" aria-hidden="true" className="mb-1 size-[71px] object-contain" />
        <h1 className="text-[22px] font-semibold leading-8 text-foreground">ברוכים הבאים ל-BZB</h1>
        <p className="max-w-[280px] text-sm leading-5 text-muted-foreground">כאן אפשר למצוא עבודה קרוב לבית או לפרסם מטלות ולקבל עזרה.</p>
      </div>

      <div className="flex flex-col gap-3">
        <Button asChild className={FIGMA_PRIMARY_BUTTON}>
          <Link to={ROUTES.createAccount} aria-describedby="both-roles">יצירת חשבון</Link>
        </Button>
        <p id="both-roles" className="text-center text-xs leading-[18px] text-muted-foreground">אפשר להוסיף תפקיד נוסף בהמשך, בהתאם לגיל.</p>
        <Button asChild variant="outline" className={FIGMA_SECONDARY_BUTTON}>
          <Link to={ROUTES.login}>התחברות</Link>
        </Button>
        <Link to={ROUTES.tasks} className="-mb-2 flex min-h-11 items-center justify-center gap-1.5 rounded-full text-sm font-medium leading-5 text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          צפייה במטלות ללא הרשמה
          <ArrowLeft size={16} aria-hidden="true" />
        </Link>
      </div>

      <ParentsInfo />
    </div>

    <nav aria-label="קישורים משפטיים" className="mt-3 flex flex-wrap items-center justify-center gap-x-4">
      {LEGAL_LINKS.map(({ label, to }) => (
        <Link key={to} to={to} className="inline-flex min-h-11 items-center rounded text-xs leading-[18px] text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {label}
        </Link>
      ))}
    </nav>
  </AuthLayout>
  );
};

/** Guests only: the front door takes anyone who is signed in to their own home. */
const Auth = () => {
  const { user, loading } = useAuth();
  if (loading) return <div className="figma min-h-screen bg-background" aria-busy="true" />;
  return user ? <Navigate to={ROUTES.home} replace /> : <Welcome />;
};

export default Auth;
