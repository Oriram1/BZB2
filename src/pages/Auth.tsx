import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Briefcase, FileText, ShieldCheck, type LucideIcon } from "lucide-react";
import figmaBee from "@/assets/assistant/figma-bee.png";

// Not in the Figma file: built from the For Dev screens' tokens
// (card, pill buttons, bee, honeycomb, #565658 at 65% for secondary text).
const RoleLink = ({ to, label, Icon }: { to: string; label: string; Icon: LucideIcon }) => (
  <Link
    to={to}
    className="flex h-12 items-center justify-center gap-2 rounded-full border-[1.2px] border-[#E6E6E8] bg-card px-5 text-sm font-medium leading-5 text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
  >
    <Icon size={18} aria-hidden="true" />
    {label}
  </Link>
);

const Auth = () => {
  const [searchParams] = useSearchParams();
  const isGoogleOnboarding = searchParams.get("google") === "1";

  return (
    <div className="figma relative flex min-h-screen items-center justify-center overflow-hidden bg-background px-4" dir="rtl">
      <div className="figma-honeycomb pointer-events-none fixed inset-x-0 bottom-0 h-[min(542px,65vh)]" aria-hidden="true" />
      <div className="relative z-10 flex w-full max-w-[358px] flex-col gap-6 rounded-[10px] border-[1.2px] border-[#E6E6E8] bg-card p-5 shadow-[0_1px_8px_rgba(0,0,0,0.06)]">
        <div className="flex flex-col items-center gap-3 text-center">
          <img src={figmaBee} alt="" aria-hidden="true" className="size-[71px] object-contain" />
          <h1 className="text-[22px] font-semibold leading-6 text-foreground">ברוכים הבאים ל־BZB</h1>
          <p className="text-[13px] leading-[18px] text-[#565658]/65">
            {isGoogleOnboarding ? "החשבון מוכן. בחרו איך להשתמש ב־BZB:" : "מפרסמים מטלות, או מוצאים מטלות לבצע ליד הבית"}
          </p>
        </div>

        <div className="flex flex-col gap-3">
          <Link
            to="/login"
            className="flex h-12 items-center justify-center rounded-full bg-primary text-sm font-medium leading-5 text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            כניסה
          </Link>
          <RoleLink to="/register/tasker" label="הרשמה לפרסום מטלות" Icon={FileText} />
          <RoleLink to="/register/worker" label="הרשמה לביצוע מטלות" Icon={Briefcase} />
          <Link to="/tasks" className="flex min-h-11 items-center justify-center gap-1.5 text-sm font-medium leading-5 text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            סיור כאורח
            <ArrowLeft size={16} aria-hidden="true" />
          </Link>
        </div>

        {/* Parents are recipients, not users: there is nothing here for them to sign up for. */}
        <div className="flex gap-2.5 rounded-lg bg-[#F0EFF5] p-[14px]">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-[#8B85C9]" aria-hidden="true" />
          <div className="flex flex-col gap-0.5">
            <p className="text-sm font-semibold leading-[18px] text-foreground">הורה? אין צורך להירשם</p>
            <p className="text-xs leading-[18px] text-[#565658]">הילד/ה מוסיף/ה את כתובת המייל שלכם מהפרופיל, ותקבלו עדכון כשהוא/היא מתחבר/ת.</p>
          </div>
        <Link to="/cancel-transaction" className="flex min-h-11 items-center justify-center text-xs font-medium leading-5 text-[#565658] underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          ביטול עסקה
        </Link>
        </div>
      </div>
    </div>
  );
};

export default Auth;
