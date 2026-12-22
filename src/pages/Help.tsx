import { extendedCancellation } from "@/lib/extendedCancellation";
import { publicationPaymentTiming } from "@/lib/taskPaymentCopy";
import { Link } from "react-router-dom";
import PageHeader from "@/components/PageHeader";
import { Mail } from "lucide-react";
import { ROUTES } from "@/lib/routes";
import { feeText, useTaskFees } from "@/lib/taskFees";
import { SUPPORT_EMAIL } from "@/lib/businessContact";

/**
 * Help and support. There is no frame for this screen in the redesign file yet,
 * so it follows the existing look of the other text pages (terms, privacy).
 */
const Help = () => {
  const fees = useTaskFees();
  
  const faq: { question: string; answer: React.ReactNode }[] = [
    {
      question: "איפה מוצאים את מסמך העסקה?",
      answer: "במסך המנוי שלי, תחת מסמכי העסקאות שלי, אפשר לפתוח ולהוריד מסמך לרכישה או לתקופת ניסיון. העתק נשלח גם למייל שבחשבון. אם המסמך חסר, אפשר לפנות לתמיכה. אין צורך לאשר קבלה כדי לצפות בו.",
    },
    {
      question: "איך מוצאים מטלה?",
      answer: "במסך המטלות אפשר לסנן לפי קטגוריה, לחפש לפי שם או כתובת, למיין, ולעבור בין רשימה למפה. לחיצה על כרטיס פותחת את כל פרטי המטלה.",
    },
    {
      question: "איך מגישים מועמדות למטלה?",
      answer: "נכנסים לפרטי המטלה ושולחים מועמדות משם. מתחת לגיל 18 צריך קודם להשלים אישור הורה וצוות. מפרסם המטלה רואה את המועמדים ובוחר. את המצב של כל מועמדות אפשר לראות ב״המטלות שלי״.",
    },
    {
      question: "איך שומרים מטלה לאחר כך?",
      answer: "לוחצים על הלב בכרטיס המטלה. המטלות השמורות נמצאות תחת ״מועדפים״ בתפריט.",
    },
    {
      question: "למה לא רואים מרחק למטלות?",
      answer: "המרחק מחושב לפי המיקום של המכשיר. אם הגישה למיקום חסומה, צריך לאפשר אותה בהגדרות הדפדפן או המכשיר.",
    },
    {
      question: "חויבתי בסכום לא נכון. מה עושים?",
      answer: "ב״המנוי שלי״, בהיסטוריית התשלומים, לוחצים ״יש בעיה בחיוב הזה״ ליד החיוב ומתארים את הבעיה. מקבלים מספר פנייה במייל. נברר תוך 10 ימי עסקים ונשיב בכתב תוך 21 ימי עסקים. אם חויבת ביותר מדי, נחזיר את ההפרש.",
    },
    {
      question: "כמה עולה לפרסם מטלה?",
      answer: (
        <>
          המטלה הראשונה חינם, פעם אחת לכל משתמש. בחשבון חינמי כל מטלה נוספת כרוכה בעמלה של {feeText(fees?.task_fee)}. מנוי בתשלום פועל ללא עמלת פרסום, והוא אפשרות ולא חובה. העמלה מוחזרת אם המטלה לא אושרה, או אם מחקת או ביטלת אותה לפני שמבצע לקח אותה. אחרי שמבצע לקח אותה, העמלה לא מוחזרת. לפני מחיקה או ביטול יוצג מה יקרה לעמלה. לבדיקת החזר על מנוי, פתחו את ״המנוי שלי״ ובחרו ״בקשת בדיקת החזר״ ליד העסקה בהיסטוריית התשלומים. כל רכישה נבחנת בנפרד. הפירוט המלא נמצא ב<Link to={ROUTES.pricing} className="text-primary-ink font-bold hover:underline">עמוד המנויים</Link>.
        </>
      ),
    },
    {
      question: "איך מבטלים עסקה?",
      answer: (
        <>
          ממלאים את <Link to={ROUTES.cancelTransaction} className="text-primary-ink font-bold hover:underline">טופס ביטול עסקה</Link>, גם בלי להתחבר. מקבלים מיד מספר פנייה ומועד קבלה, ואישור בדוא״ל. אפשר גם לשלוח הודעה בדוא״ל עם שם מלא ומספר תעודת זהות. מנוי פעיל אפשר לבטל גם ב״המנוי שלי״, בשתי דרכים: הפסקת החידוש בסוף התקופה, או סיום היום עם החזר יחסי על הימים שלא נוצלו. לפני האישור מוצגים החישוב וסכום ההחזר.
        </>
      ),
    },
    {
      question: "מי יכול לבקש ביטול בתוך ארבעה חודשים?",
      answer: <>{extendedCancellation} <Link className="underline" to={ROUTES.cancelTransaction}>לטופס ביטול עסקה</Link></>,
    },
    {
      question: "מתי משלמים ומה קורה אם המטלה לא אושרה?",
      answer: publicationPaymentTiming,
    },
    {
      question: "פרסמתי מטלה והיא לא מופיעה. למה?",
      answer: "גם אם שילמת מראש, המטלה תופיע רק לאחר אישור ובדיקת בטיחות. ב״המטלות שלי״ אפשר לבדוק אם היא ממתינה לאישור או לתשלום. אם נדרש תשלום, הפרסום יתאפשר רק לאחר קבלתו.",
    },
    {
      question: "אני הורה. צריך להירשם?",
      answer: "לא. מתחת לגיל 18 חובה שיהיה הורה או אפוטרופוס מקושר לחשבון, גם לביצוע מטלות וגם להצעת מטלות. הקישור מושלם לאחר שההורה או האפוטרופוס אישר בקישור האישי שנשלח אליו וצוות BZB אישר את הבקשה. לפני כן אפשר להירשם ולצפות במטלות, אך לא להגיש מועמדות, לפרסם מטלה או להתכתב בצ׳אט. אישור הורה אינו מחליף את דרישת הגיל המינימלי לכל תפקיד. אפשר להצטרף בנפרד לעדכונים דרך הפרופיל של הילד או הילדה.",
    },
  ];

  return (
    <div className="figma min-h-screen bg-background relative isolate" dir="rtl">
      <div
        className="fixed inset-x-0 bottom-0 top-[64px] pointer-events-none -z-10"
        style={{ background: "linear-gradient(180deg, #FCE9E2 0%, #F4F4F5 37%, #F4F4F5 79%, #FCE9E2 100%)" }}
        aria-hidden="true"
      />
      <PageHeader variant="figma" centerTitle titleIsPageHeading title="עזרה ותמיכה" />
      <div className="max-w-3xl mx-auto px-4 py-5">
      <div className="rounded-[14px] bg-card shadow-card px-[14px] py-6 md:p-10">
        <p className="text-[15px] text-muted-foreground mb-6">תשובות לשאלות נפוצות, ודרך לפנות אלינו.</p>

        <h2 className="text-lg font-semibold text-foreground mb-4">שאלות נפוצות</h2>
        <div className="space-y-3">
          {faq.map((item) => (
            <details key={item.question} className="group rounded-[10px] border border-border bg-card px-4">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-3 font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl [&::-webkit-details-marker]:hidden">
                {item.question}
                <span aria-hidden="true" className="text-primary transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="pb-4 leading-relaxed text-muted-foreground">{item.answer}</p>
            </details>
          ))}
        </div>

        <h2 className="text-lg font-semibold text-foreground mt-10 mb-4">פנייה לתמיכה</h2>
        <p className="leading-relaxed text-foreground">
          לא נמצאה תשובה? אפשר לכתוב לנו ונחזור אליך.
        </p>
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-full bg-primary hover:bg-primary/90 px-6 font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <Mail aria-hidden="true" className="w-4 h-4" />
          <span dir="ltr">{SUPPORT_EMAIL}</span>
        </a>

        <div className="mt-10 flex flex-wrap gap-x-6 gap-y-2 border-t border-border pt-6 text-sm">
          <Link to={ROUTES.terms} className="font-medium text-primary hover:underline">תקנון ותנאי שימוש</Link>
          <Link to={ROUTES.privacy} className="font-medium text-primary hover:underline">מדיניות פרטיות</Link>
          <Link to={ROUTES.cancelTransaction} className="font-medium text-primary hover:underline">ביטול עסקה</Link>
        </div>
      </div>
    </div>
    </div>
  );
};

export default Help;
