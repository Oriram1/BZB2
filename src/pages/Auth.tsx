import { Link } from "react-router-dom";
import { ArrowLeft, ShieldCheck } from "@phosphor-icons/react";
import figmaBee from "@/assets/assistant/figma-bee.png";
import AuthLayout from "@/components/AuthLayout";
import { Button } from "@/components/ui/button";
import { FIGMA_CARD, FIGMA_PRIMARY_BUTTON, FIGMA_SECONDARY_BUTTON } from "@/lib/figmaField";
import { ROUTES } from "@/lib/routes";

const LEGAL_LINKS = [
  { label: "תנאי השימוש", to: ROUTES.terms },
  { label: "מדיניות הפרטיות", to: ROUTES.privacy },
  { label: "ביטול עסקה", to: ROUTES.cancelTransaction },
];

/** Welcome screen: one way to create an account for both roles comes first, signing in second. */
const Auth = () => (
  <AuthLayout width="max-w-[358px]">
    <div className={`my-auto flex flex-col gap-5 ${FIGMA_CARD}`}>
      <div className="flex flex-col items-center gap-2 pt-1.5 text-center">
        <img src={figmaBee} alt="" aria-hidden="true" className="mb-1 size-[71px] object-contain" />
        <h1 className="text-[22px] font-semibold leading-8 text-foreground">ברוכים הבאים ל־BZB</h1>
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

      {/* Parents are recipients, not users: there is nothing here for them to sign up for. */}
      <section aria-labelledby="parents-title" className="flex gap-2.5 rounded-[8px] bg-secondary p-[14px]">
        <ShieldCheck size={20} className="shrink-0 text-[#8B85C9]" aria-hidden="true" />
        <div className="flex flex-col gap-1">
          <h2 id="parents-title" className="text-sm font-semibold leading-5 text-foreground">מידע להורים</h2>
          <p className="text-xs leading-[18px] text-muted-foreground">אין צורך לפתוח חשבון נפרד. ניתן להוסיף את כתובת האימייל שלכם בפרופיל של הילד או הילדה ולקבל עדכון בעת התחברות לחשבון.</p>
          <p className="text-xs leading-[18px] text-muted-foreground">מתחת לגיל 18 נדרש גם אישור הורה, לפני הגשת מועמדות או התכתבות בצ׳אט.</p>
        </div>
      </section>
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

export default Auth;
