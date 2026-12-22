import { SESSION_EXPIRED } from "@/lib/invokeFunction";

const ERROR_TEXT: Record<string, string> = {
  [SESSION_EXPIRED]: "ההתחברות פגה. צריך להתחבר שוב כדי לפתוח את דף התשלום. לא בוצע חיוב",
  unauthorized: "ההתחברות פגה. צריך להתחבר שוב כדי לפתוח את דף התשלום. לא בוצע חיוב",
  consent_required: "צריך לאשר את תנאי החידוש האוטומטי כדי להמשיך",
  unknown_plan: "המסלול לא נמצא",
  tasker_only: "מנויים זמינים למציעי מטלות בלבד",
  already_subscribed: "כבר יש לך מנוי פעיל",
  too_many_attempts: "יותר מדי ניסיונות תשלום. כדאי לנסות שוב בעוד שעה",
  billing_disabled: "התשלומים לא פעילים כרגע",
  charges_paused: "החיובים באתר מושהים כרגע, ולכן אין כרגע רכישה או תשלום",
  network_error: "לא הצלחנו להתחבר לשירות התשלום. כדאי לבדוק את החיבור ולנסות שוב",
  payment_unavailable: "שירות התשלום לא זמין כרגע. אפשר לנסות שוב בעוד כמה דקות",
  bit_unavailable: "תשלום ב-Bit עדיין לא זמין. אפשר לשלם בכרטיס או בארנק דיגיטלי",
  card_required: "צריך לשמור כרטיס אשראי קודם",
  not_waiting_for_payment: "המטלה כבר לא ממתינה לתשלום",
  no_active_subscription: "לא נמצא מנוי פעיל",
  cannot_resume: "אי אפשר לחדש את המנוי הזה. אפשר לרכוש מנוי חדש",
  not_found: "לא נמצא, או שאין הרשאה לפעולה הזאת",
  trial_already_used: "החודש החינם כבר נוצל",
  same_plan: "זה כבר המסלול שלך",
  refund_preview_changed: "פרטי העסקה השתנו. יש לפתוח מחדש את מסך ההחזר",
  quote_changed: "סכום ההחזר השתנה. יש לפתוח מחדש את מסך הביטול",
  dispute_already_open: "כבר יש פנייה פתוחה על החיוב הזה. נחזור אליך בהקדם",
  too_many_disputes: "נשלחו יותר מדי פניות היום. אפשר לפנות גם במייל",
  invalid_details: "יש לכתוב לפחות כמה מילים על הבעיה",
  consent_outdated: "נוסח התנאים התעדכן. יש לרענן את הדף ולאשר שוב",
  window_passed: "ניתן לבקש בדיקה בהיסטוריית התשלומים",
  charge_failed: "החיוב על המשימות שנשארו נדחה. אפשר לנסות כרטיס אחר",
  nothing_to_refund: "אין תשלום שאפשר להחזיר",
  refund_requires_review: "אי אפשר להשלים את ההחזר אוטומטית כרגע. יש לפנות לתמיכה לבדיקת החיובים",
  no_active_subscription_refund: "אין מנוי פעיל",
};

/** Hebrew text for a payment function's failure code, for subscriptions and task payments alike. */
export const paymentErrorText = (code: string) => ERROR_TEXT[code] ?? "משהו השתבש, אפשר לנסות שוב בעוד רגע";
