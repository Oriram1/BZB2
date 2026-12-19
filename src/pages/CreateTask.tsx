import { MerchantDetails } from "@/components/billing/PurchaseDocuments";
import { modelEnabled } from "../../supabase/functions/_shared/aiPolicy";
import { useTaskImage } from "@/hooks/useTaskImage";
import { publicationPaymentTiming } from "@/lib/taskPaymentCopy";
import { TASK_TAGS } from "@/lib/taskTags";
import { ROUTES } from "@/lib/routes";
import PaymentSummaryDialog from "@/components/billing/PaymentSummaryDialog";
import { paymentErrorText } from "@/lib/paymentErrors";
import { openPaymentTab, PAYMENT_POPUP_BLOCKED, PAYMENT_TAB_OPENED, type PaymentTab } from "@/lib/paymentTab";
import { useEffect, useRef, useState } from "react";
import { addDays, addMonths, format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import PageHeader from "@/components/PageHeader";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Check, CreditCard, Plus, FileText, MapPin, Image, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Checkbox } from "@/components/ui/checkbox";
import { formatCurrency } from "@/lib/format";
import { categories } from "@/lib/categories";
import { readStorage, removeStorage, writeStorage } from "@/lib/storage";
import { geocodeAddress } from "@/lib/geocodeAddress";
import GoogleMapPicker from "@/components/tasks/GoogleMapPicker";
import type { ConfirmedTaskLocation } from "@/components/tasks/AssistantLocation";
import TaskAssistant, { type MissingField } from "@/components/tasks/TaskAssistant";
import { useGoogleMaps } from "@/components/tasks/GoogleMapsProvider";
import type { AssistantFields } from "@/lib/taskForm";
import type { duplicateTaskDraft } from "@/lib/duplicateTask";
import TaskReview from "@/components/tasks/TaskReview";
import ManualCategoryPicker from "@/components/tasks/ManualCategoryPicker";
import type { CategoryValue } from "@shared/taskLimits.ts";
import { todayIso, type ReviewForm } from "@/lib/taskForm";
import { SHORT_DESC_MAX } from "@shared/taskLimits.ts";import { logUserActivity } from "@/lib/activityLog";
import { mapDbError, PG_CHECK_VIOLATION, PG_INSUFFICIENT_PRIVILEGE } from "@/lib/errors";
import { fetchPublishQuote, payTaskOnce, startTaskCardSetup, TASK_DRAFT_KEY, type PublishQuote } from "@/lib/taskBilling";
import { feeText, useTaskFees } from "@/lib/taskFees";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * Three screens: what is needed (category, details, pay and workers), when and
 * where (with the optional photo, notes and insurance), then the summary and
 * cost. The assistant can fill all of it from one sentence.
 */
const steps = [
  { id: 1, label: "מה צריך", icon: FileText },
  { id: 2, label: "מתי ואיפה", icon: MapPin },
  { id: 3, label: "סיכום", icon: Check },
];
const SUMMARY_STEP = 3;

/**
 * How a paid task is paid:
 *   saved_card  charged on approval
 *   new_card    a new card is saved on Cardcom now, charged on approval
 *   wallet/bit  paid now on Cardcom's page, refunded if the task is rejected
 */
type TaskPaymentChoice = "saved_card" | "new_card" | "wallet";

/** The wizard step where each required field lives, for landing on the first gap. */
const stepOfField: Record<MissingField, number> = {
  category: 1, taskName: 1, shortDesc: 1, payment: 1, location: 2, date: 2, time: 2,
};

const CreateTask = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [duplicateDraft] = useState<ReturnType<typeof duplicateTaskDraft> | null>(() => location.state?.duplicateDraft ?? null);
  // One id per publish attempt, reused on retries so the server can dedupe.
  const requestIdRef = useRef<string>(crypto.randomUUID());
  const [tags, setTags] = useState<string[]>(() => duplicateDraft?.tags ?? []);
  const toggleTag = (value: string) => setTags((current) => (current.includes(value) ? current.filter((t) => t !== value) : [...current, value]));
  const [step, setStep] = useState(1);
  const onSummary = step === SUMMARY_STEP;
  const [cardSetupOpen, setCardSetupOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState(() => duplicateDraft?.form ?? ({
    category: "", taskName: "", shortDesc: "", fullDesc: "",
    payment: "", paymentType: "task", workers: "1",
    location: "", date: "", time: "", duration: "", durationUnit: "days", expiry: "3",
    notes: "",
  }));
  const [selectedLat, setSelectedLat] = useState<number | null>(() => duplicateDraft?.lat ?? null);
  const [selectedLng, setSelectedLng] = useState<number | null>(() => duplicateDraft?.lng ?? null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [localImage, setImagePreview] = useState<string | null>(null);
  const [insurance, setInsurance] = useState(() => duplicateDraft?.insurance ?? false);
  const [quote, setQuote] = useState<PublishQuote | null>(null);
  const fees = useTaskFees();
  // Insurance is offered only while the admin switch is on; until the fees
  // load it is treated as off, so nothing is quoted or sent for it.
  const insuranceOffered = fees?.insurance_enabled === true;
  const withInsurance = insurance && insuranceOffered;
  const [paymentMode, setPaymentMode] = useState<TaskPaymentChoice>("saved_card");
  const [confirmQuote, setConfirmQuote] = useState<PublishQuote | null>(null);
  const [searchParams] = useSearchParams();
  // The assistant opens first; a restored draft goes straight back to the form.
  const [assistantOpen, setAssistantOpen] = useState(() => modelEnabled && searchParams.get("resume") !== "1" && !duplicateDraft);
  const [assistantMounted, setAssistantMounted] = useState(assistantOpen);
  const [choosingManualCategory, setChoosingManualCategory] = useState(() => !modelEnabled && searchParams.get("resume") !== "1" && !duplicateDraft);
  const [restoredImageUrl, setRestoredImageUrl] = useState<string | null>(() => duplicateDraft?.imageUrl ?? null);
  const imagePreview = useTaskImage(localImage ?? restoredImageUrl);
  // The assistant ends on a map; start loading it while the person is typing.
  useGoogleMaps();
  // Boot the assistant's server function now, so the first answer does not
  // also wait for a cold start. Free: it never reaches the model or the quota.
  useEffect(() => {
    if (!user || !assistantOpen) return;
    void Promise.resolve(supabase.functions.invoke("task-assistant", { body: { warmup: true } })).catch(() => {});
  // Once per visit is enough; reopening the assistant finds the function warm.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);
  useEffect(() => {
    if (!duplicateDraft) return;
    const missing = duplicateDraft.omittedFields.length ? ` לא הועתקו ${duplicateDraft.omittedFields.join(" ו")}: הטופס תומך בימים מלאים בלבד.` : "";
    toast.info(`פרטי המטלה הועתקו. בדקו את המועד לפני הפרסום.${missing}`);
    navigate(location.pathname, { replace: true, state: null });
  // Consume the navigation draft once; later edits must not be overwritten.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const today = new Date();

  const dateShortcuts = [
    { label: "מחר", value: format(addDays(today, 1), "yyyy-MM-dd") },
    { label: "בעוד שבוע", value: format(addDays(today, 7), "yyyy-MM-dd") },
    { label: "בעוד חודש", value: format(addMonths(today, 1), "yyyy-MM-dd") },
  ];
  const shortcutClass = (selected: boolean) => `h-11 min-w-0 gap-1 rounded-xl px-1.5 text-xs font-bold transition-colors ${selected ? "border-primary bg-primary/10 text-primary-ink hover:bg-primary/15" : "border-border bg-background/70 text-muted-foreground hover:text-foreground"}`;

  const updateForm = (key: string, value: string) => setForm((f) => ({ ...f, [key]: value }));

  // What this task will cost, from the database. The same function the insert
  // trigger uses, so the preview and the charge cannot disagree.
  useEffect(() => {
    if (!user) return;
    let active = true;
    void (async () => {
      const fresh = await fetchPublishQuote(withInsurance);
      if (active && fresh) setQuote(fresh);
    })();
    return () => {
      active = false;
    };
  }, [user, withInsurance, onSummary]);

  // Coming back from Cardcom after saving a card: put the form back and let the
  // person press publish.
  useEffect(() => {
    if (searchParams.get("resume") !== "1") return;
    try {
      const raw = readStorage(TASK_DRAFT_KEY, "session");
      if (!raw) return;
      const saved = JSON.parse(raw) as {
        form: typeof form; lat: number | null; lng: number | null; insurance: boolean; imageUrl: string | null;
      };
      setForm(saved.form);
      setSelectedLat(saved.lat);
      setSelectedLng(saved.lng);
      setInsurance(saved.insurance);
      setRestoredImageUrl(saved.imageUrl);
      setStep(SUMMARY_STEP);
      removeStorage(TASK_DRAFT_KEY, "session");
      toast.success("הכרטיס נשמר. אפשר לפרסם את המטלה");
    } catch {
      /* storage unavailable: the person starts again */
    }
  // Once on arrival: later edits to the form must not restore the draft over them.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLocationBlur = async () => {
    if (!form.location.trim()) return;
    setLocationLoading(true);
    try {
      const formattedAddress = await geocodeAddress(form.location);
      if (formattedAddress) {
        updateForm("location", formattedAddress.formattedAddress);
        setSelectedLat(formattedAddress.lat);
        setSelectedLng(formattedAddress.lng);
      }
    } catch {
      // The typed address stays; the task can still be published without coordinates.
    } finally {
      setLocationLoading(false);
    }
  };

  /** Puts what the assistant understood into the form and opens the step that still needs work. */
  const applyAssistant = async (fields: AssistantFields, missing: MissingField[], location?: ConfirmedTaskLocation) => {
    setForm((current) => ({
      ...current,
      ...(fields.category && { category: fields.category }),
      ...(fields.taskName && { taskName: fields.taskName }),
      ...(fields.shortDesc && { shortDesc: fields.shortDesc }),
      ...(fields.fullDesc && { fullDesc: fields.fullDesc }),
      ...(fields.payment !== null && { payment: String(fields.payment) }),
      ...(fields.paymentType && { paymentType: fields.paymentType }),
      ...(fields.workers !== null && { workers: String(fields.workers) }),
      ...(fields.location && { location: fields.location }),
      ...(fields.date && { date: fields.date }),
      ...(fields.time && { time: fields.time }),
      ...(fields.duration !== null && { duration: String(fields.duration) }),
    }));
    setAssistantOpen(false);
    setStep(missing.length ? Math.min(...missing.map((field) => stepOfField[field])) : SUMMARY_STEP);
    if (missing.length === 0) toast.success("הטופס מולא. בדקו את הפרטים לפני הפרסום");

    if (location && location.query === fields.location) {
      updateForm("location", location.formattedAddress);
      setSelectedLat(location.lat);
      setSelectedLng(location.lng);
    } else if (fields.location) {
      setSelectedLat(null);
      setSelectedLng(null);
      setLocationLoading(true);
      const geocoded = await geocodeAddress(fields.location);
      if (geocoded) {
        updateForm("location", geocoded.formattedAddress);
        setSelectedLat(geocoded.lat);
        setSelectedLng(geocoded.lng);
      }
      setLocationLoading(false);
    }
  };

  /** Edits made on the review screen, by hand or through the assistant. */
  const applyReviewChanges = async (changes: Partial<ReviewForm>) => {
    setForm((current) => ({ ...current, ...changes }));
    if (changes.location === undefined) return;
    // A new address needs a new map pin; the old one would point at the old place.
    setSelectedLat(null);
    setSelectedLng(null);
    setLocationLoading(true);
    const geocoded = await geocodeAddress(changes.location);
    if (geocoded) {
      updateForm("location", geocoded.formattedAddress);
      setSelectedLat(geocoded.lat);
      setSelectedLng(geocoded.lng);
    }
    setLocationLoading(false);
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
    if (!ALLOWED_TYPES.includes(file.type)) {
      toast.error("ניתן להעלות רק תמונות (JPEG, PNG, GIF, WebP)");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("גודל הקובץ חייב להיות עד 5MB");
      return;
    }
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const uploadImage = async (): Promise<string | null> => {
    if (!imageFile || !user) return null;
    const ext = imageFile.name.split(".").pop();
    const path = `${user.id}/${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("task-images").upload(path, imageFile);
    if (error) {
      toast.error("שגיאה בהעלאת התמונה");
      return null;
    }
    return `/task-images/${path}`;
  };

  const canProceed = () => {
    switch (step) {
      case 1: return !!form.category && !!form.taskName && !!form.shortDesc && form.shortDesc.length <= SHORT_DESC_MAX && !!form.payment;
      case 2: {
        const duration = Number(form.duration);
        const validDuration = !form.duration || (duration >= 1 && duration <= (form.durationUnit === "hours" ? 720 : 30));
        return !!form.location && !!form.date && !!form.time && validDuration;
      }
      default: return true;
    }
  };

  /**
   * What the publish button does. A paid task with a card already on file asks
   * for a confirmation first, spelling out what will be charged and when;
   * everything else goes straight to publishing.
   */
  const handleSubmit = async () => {
    if (!user) {
      toast.error("יש להתחבר כדי לפרסם מטלה");
      navigate("/login");
      return;
    }
    const latest = (await fetchPublishQuote(withInsurance)) ?? quote;
    if (latest) setQuote(latest);
    if (latest && !latest.billing_off && latest.due > 0) {
      setPaymentMode(latest.has_card ? "saved_card" : "new_card");
      setConfirmQuote(latest);
      return;
    }
    await publishTask();
  };

  const beginCardSetup = () => {
    const paymentTab = openPaymentTab();
    if (!paymentTab) { toast.error(PAYMENT_POPUP_BLOCKED); return; }
    void publishTask(paymentTab);
  };

  /** Runs inside the click, so the payment tab is opened before any await. */
  const confirmPayment = () => {
    const choice = paymentMode;
    setConfirmQuote(null);
    if (choice === "saved_card") {
      void publishTask(undefined, choice);
      return;
    }
    const paymentTab = openPaymentTab();
    if (!paymentTab) { toast.error(PAYMENT_POPUP_BLOCKED); return; }
    void publishTask(paymentTab, choice);
  };

  const publishTask = async (paymentTab?: PaymentTab, choice: TaskPaymentChoice = "saved_card") => {
    if (!user) {
      toast.error("יש להתחבר כדי לפרסם מטלה");
      navigate("/login");
      return;
    }
    setLoading(true);
    let imageUrl: string | null = restoredImageUrl;
    if (imageFile) {
      imageUrl = await uploadImage();
    }

    // The quote on screen can be stale (billing switched on, or the free task
    // used elsewhere, since the page loaded). Ask again before deciding whether
    // a card is needed; the insert trigger enforces the same answer.
    let currentQuote = quote;
    const fresh = await fetchPublishQuote(withInsurance);
    if (fresh) {
      currentQuote = fresh;
      setQuote(currentQuote);
    }

    const paysNow = choice === "wallet";
    // A paid task is charged to a saved card once it is approved, so the card
    // has to be on file before it can be submitted. A new card is saved first,
    // and the form waits for it.
    if (!paysNow && currentQuote && !currentQuote.billing_off && currentQuote.due > 0
        && (choice === "new_card" || !currentQuote.has_card)) {
      writeStorage(TASK_DRAFT_KEY, JSON.stringify({ form, lat: selectedLat, lng: selectedLng, insurance, imageUrl }), "session");
      if (!paymentTab) {
        setLoading(false);
        setCardSetupOpen(true);
        return;
      }
      const setup = await startTaskCardSetup();
      setLoading(false);
      if (setup.ok) {
        const opened = paymentTab.navigate(setup.url);
        setCardSetupOpen(false);
        if (opened) toast.info(PAYMENT_TAB_OPENED);
        else toast.error("דף התשלום נסגר או לא זמין. אפשר לנסות שוב.");
        return;
      }
      paymentTab.close();
      toast.error("לא הצלחנו לפתוח את דף התשלום. לא בוצע חיוב. אפשר לנסות שוב.");
      return;
    }

    const prepay = paysNow && !!currentQuote && !currentQuote.billing_off && currentQuote.due > 0;
    if (!prepay) paymentTab?.close();
    const { data: inserted, error: insertError } = await supabase.from("tasks").insert({
      creator_id: user.id,
      client_request_id: requestIdRef.current,
      category: form.category as CategoryValue,
      name: form.taskName,
      short_desc: form.shortDesc,
      full_desc: form.fullDesc || null,
      payment: parseFloat(form.payment) || 0,
      payment_type: form.paymentType as "task" | "hour",
      workers_needed: parseInt(form.workers) || 1,
      tags,
      location: form.location,
      latitude: selectedLat,
      longitude: selectedLng,
      scheduled_date: form.date || null,
      scheduled_time: form.time || null,
      duration_hours: form.duration ? parseFloat(form.duration) * (form.durationUnit === "hours" ? 1 : 24) : null,
      expiry_hours: (parseInt(form.expiry) || 3) * (form.expiryUnit === "hours" ? 1 : 24),
      notes: form.notes || null,
      image_url: imageUrl,
      insurance: withInsurance,
      payment_mode: prepay ? "one_time" : "saved_card",
    }).select("id").maybeSingle();
    // A retry of an attempt that already went through hits the unique index
    // (23505). That task is the one we wanted, so fetch it instead of failing.
    let created = inserted;
    let error = insertError;
    if (insertError?.code === "23505") {
      const { data: existing } = await supabase.from("tasks").select("id")
        .eq("creator_id", user.id).eq("client_request_id", requestIdRef.current).maybeSingle();
      if (existing) {
        created = existing;
        error = null;
      }
    }
    if (!error) requestIdRef.current = crypto.randomUUID();
    if (error || !prepay) setLoading(false);
    if (error) {
      paymentTab?.close();
      toast.error(publishErrorMessage(error));
    } else {
      logUserActivity(user.id, "task_created", {
        entityType: "task",
        entityId: created?.id ?? null,
        details: { name: form.taskName, category: form.category },
      });
      if (prepay && paymentTab && created?.id) {
        const page = await payTaskOnce(created.id, "wallet");
        setLoading(false);
        if (page.ok && paymentTab.navigate(page.url)) {
          toast.info("המטלה נשלחה לאישור. דף התשלום מראש נפתח בכרטיסייה נפרדת. אם המטלה תידחה לאחר התשלום, נפתח בקשה להחזר מלא.");
        } else {
          paymentTab.close();
          toast.error(`${page.ok ? "דף התשלום נסגר." : paymentErrorText(page.code)} המטלה נשמרה. אפשר לשלם עליה מ״המטלות שלי״.`, !page.ok && page.code === "session_expired" ? {
            action: { label: "כניסה מחדש", onClick: () => navigate("/login", { state: { from: ROUTES.myPublishedTasks } }) },
          } : undefined);
        }
      } else if (quote && !quote.billing_off) {
        toast.success("המטלה נשלחה לאישור. תעלה לאפליקציה אחרי שנאשר אותה 🐝");
      } else {
        toast.success("המטלה פורסמה בהצלחה! 🎉🐝");
      }
      navigate("/my-tasks?tab=published");
    }
  };

  return (
    <div className={`figma min-h-screen relative overflow-hidden ${assistantOpen || choosingManualCategory ? "bg-white" : "bg-background"}`} dir="rtl">
      {(assistantOpen || choosingManualCategory) && <div className="figma-honeycomb pointer-events-none fixed inset-x-0 bottom-0 h-[min(542px,65vh)]" aria-hidden="true" />}
      {/* "יצירת מטלה חדשה" frames: back / centred title / menu on a plain grey page. */}
      <PageHeader variant="figma" centerTitle title="יצירת מטלה חדשה" titleIsPageHeading
        onBack={modelEnabled && choosingManualCategory ? () => { setChoosingManualCategory(false); setAssistantOpen(true); } : undefined} />

      <div className={`relative z-10 w-full max-w-2xl mx-auto px-4 pb-[calc(9rem+env(safe-area-inset-bottom))] md:pb-8 ${assistantOpen || choosingManualCategory ? "pt-4" : "pt-8"}`}>

        {quote && !quote.billing_off && quote.free_slot && (
          <div className="mb-6 rounded-2xl bg-primary text-primary-foreground shadow-card px-5 py-4 text-center" data-testid="first-task-banner">
            <p className="text-xl font-extrabold">🎁 המטלה הראשונה עלינו!</p>
            <p className="text-sm mt-1 opacity-90">כיף שהגעתם! אפשר לפרסם אותה בלי כרטיס אשראי ובלי שום חיוב. רק מהמטלה הבאה נבקש פרטי תשלום.</p>
          </div>
        )}

        {assistantMounted && (
          <div hidden={!assistantOpen} className="rounded-[10px] border-[1.2px] border-[#E6E6E8] bg-card px-[14px] py-6 shadow-card sm:p-6">
            <TaskAssistant active={assistantOpen} onApply={(fields, missing, location) => void applyAssistant(fields, missing, location)} onManual={() => { setAssistantOpen(false); setChoosingManualCategory(true); }} />
          </div>
        )}
        {!assistantOpen && (choosingManualCategory ? (
          <ManualCategoryPicker onSelect={(category) => { updateForm("category", category); setChoosingManualCategory(false); }} />
        ) : (<>
        {modelEnabled && step === 1 && (
          <Button type="button" variant="outline" className="mb-4 w-full gap-1.5 rounded-full" onClick={() => { setAssistantMounted(true); setAssistantOpen(true); }}>
            <Sparkles size={16} /> לתאר במילים ולתת לביזי למלא
          </Button>
        )}
        <div className="flex items-center justify-between mb-8 px-1 sm:px-2 overflow-x-auto py-2" role="region" aria-label="שלבי התקדמות">
          {steps.map((s, i) => {
            const Icon = s.icon;
            const isActive = step === s.id;
            const isDone = step > s.id;
            return (
              <div key={s.id} className="flex items-center flex-1 last:flex-initial min-w-0">
                <div className="flex flex-col items-center shrink-0">
                  <div
                    aria-label={`שלב ${s.id}: ${s.label}`}
                    className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center transition-all duration-300 ${
                      isDone ? "bg-primary text-primary-foreground" :
                      isActive ? "bg-primary text-primary-foreground ring-4 ring-primary-soft" :
                      "bg-card border-2 border-border text-muted-foreground"
                    }`}
                  >
                    {isDone ? <Check size={18} /> : <Icon size={18} />}
                  </div>
                  <span className={`text-xs mt-1.5 font-bold truncate max-w-[60px] sm:max-w-none text-center ${isActive ? "text-primary-ink" : "text-muted-foreground"}`}>
                    {s.label}
                  </span>
                </div>
                {i < steps.length - 1 && (
                  <div className={`flex-1 h-0.5 mx-1.5 sm:mx-3 mb-5 rounded-full transition-colors duration-300 ${
                    isDone ? "bg-primary" : "bg-border"
                  }`} />
                )}
              </div>
            );
          })}
        </div>

        <div className="rounded-2xl bg-card shadow-card p-5 sm:p-8 border border-border animate-pop-in space-y-8 [&>div+div]:border-t [&>div+div]:border-border [&>div+div]:pt-8" key={step}>
          {step === 1 && (
            <div className="flex flex-col gap-4">
              <h2 className="text-xl font-bold text-foreground mb-2 text-start">בחירת קטגוריה</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3" role="radiogroup" aria-label="קטגוריית המטלה">
                {categories.map((c) => {
                  const Icon = c.icon;
                  const isSelected = form.category === c.value;
                  return (
                    <button
                      key={c.value}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => updateForm("category", c.value)}
                      className={`flex flex-col items-center justify-center gap-2 p-4 min-h-24 rounded-xl text-center font-medium transition-colors duration-200 border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                        isSelected
                          ? "bg-primary-soft text-foreground border-primary"
                          : "bg-card text-foreground border-border hover:border-primary-soft-border hover:bg-primary-soft"
                      }`}
                    >
                      <Icon size={26} aria-hidden="true" />
                      <span className="text-xs sm:text-sm font-semibold">{c.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="flex flex-col gap-5">
              <h2 className="text-xl font-extrabold text-foreground mb-2 text-right">פרטי המטלה</h2>
              <div>
                <Label htmlFor="taskName" className="text-right block mb-1 font-bold">מה צריך לעשות?</Label>
                <Input
                  id="taskName"
                  dir="rtl"
                  value={form.taskName}
                  onChange={(e) => updateForm("taskName", e.target.value)}
                  placeholder="לדוגמה: ניקוי חלונות בדירה"
                  className="rounded-2xl h-12 text-right text-base"
                />
                <p className="text-xs text-muted-foreground mt-1">כתבו בכמה מילים מה המבצע/ת יצטרך/ת לעשות.</p>
              </div>
              <div>
                <Label htmlFor="shortDesc" className="text-right block mb-1 font-bold">תיאור קצר (עד 120 תווים)</Label>
                <Input
                  id="shortDesc"
                  dir="rtl"
                  value={form.shortDesc}
                  onChange={(e) => updateForm("shortDesc", e.target.value)}
                  placeholder="לדוגמה: ניקוי 4 חלונות גדולים בסלון"
                  className="rounded-2xl h-12 text-right text-base"
                  maxLength={SHORT_DESC_MAX}
                />
                <p className="text-xs text-muted-foreground mt-1 text-left" dir="ltr">{form.shortDesc.length}/{SHORT_DESC_MAX} · לדוגמה: ניקוי 4 חלונות גדולים בסלון</p>
              </div>
              <div>
                <Label htmlFor="fullDesc" className="text-right block mb-1 font-bold">תיאור מפורט</Label>
                <Textarea
                  id="fullDesc"
                  dir="rtl"
                  value={form.fullDesc}
                  onChange={(e) => updateForm("fullDesc", e.target.value)}
                  placeholder="מומלץ לפרט: מה כולל הביצוע, דרישות מיוחדות, ציוד נדרש וכו'..."
                  className="rounded-2xl min-h-[120px] text-right text-base"
                />
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="flex flex-col gap-5">
              <h2 className="text-xl font-extrabold text-foreground mb-2 text-right">תשלום ועובדים</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="payment" className="text-right block mb-1 font-bold">תשלום מוצע</Label>
                  <div className="relative">
                    <span className="absolute inset-y-0 end-0 flex items-center pe-4 pointer-events-none text-foreground font-extrabold text-base">
                      ₪
                    </span>
                    <Input
                      id="payment"
                      type="text"
                      inputMode="numeric"
                      dir="rtl"
                      value={form.payment}
                      onChange={(e) => updateForm("payment", e.target.value)}
                      placeholder="0"
                      className="rounded-2xl h-12 ps-4 pe-9 text-right font-medium text-base"
                      min={0}
                    />
                  </div>
                </div>
                <div>
                  <Label id="payment-type-label" className="text-right block mb-1 font-bold">סוג תשלום</Label>
                  <Select value={form.paymentType} onValueChange={(v) => updateForm("paymentType", v)}>
                    <SelectTrigger aria-labelledby="payment-type-label" className="rounded-2xl h-12 text-right"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="task">למשימה (פיקס)</SelectItem>
                      <SelectItem value="hour">לשעה</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label htmlFor="workers" className="text-right block mb-1 font-bold">מספר עובדים נדרש</Label>
                <Input
                  id="workers"
                  type="text"
                  inputMode="numeric"
                  dir="rtl"
                  value={form.workers}
                  onChange={(e) => updateForm("workers", e.target.value)}
                  className="rounded-2xl h-12 text-right text-base"
                  min={1}
                />
              </div>
              <div>
                <Label id="task-tags-label" className="text-right block mb-1 font-bold">תגיות (לא חובה)</Label>
                <div role="group" aria-labelledby="task-tags-label" className="flex flex-wrap gap-2">
                  {TASK_TAGS.map((tag) => {
                    const on = tags.includes(tag.value);
                    return (
                      <button
                        key={tag.value}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleTag(tag.value)}
                        className={`h-11 rounded-full border px-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? "border-primary bg-primary-soft text-primary" : "border-border bg-card text-foreground"}`}
                      >
                        {tag.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 1 && (
            <div>
              <p className="rounded-2xl bg-primary/10 px-4 py-3 text-sm font-semibold text-foreground">
                עלות הפרסום: המטלה הראשונה שלכם חינם{fees ? `, ואחריה ${feeText(fees.task_fee)} למשימה (חינם למנויים)` : ""}. הסכום המדויק מוצג בסיכום, לפני שמשלמים.
              </p>
            </div>
          )}

          {step === 2 && (
            <div className="flex flex-col gap-5">
              <h2 className="text-xl font-extrabold text-foreground mb-2 text-right">מתי ואיפה?</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="date" className="text-right block mb-1 font-bold">תאריך</Label>
                  <Input
                    id="date"
                    type="date"
                    dir="ltr"
                    min={todayIso()}
                    value={form.date}
                    onChange={(event) => updateForm("date", event.target.value)}
                    aria-describedby="date-hint"
                    className="h-12 rounded-2xl px-4 text-base font-medium"
                  />
                  <div role="group" aria-label="בחירת תאריך מהירה" className="mt-2 grid grid-cols-3 gap-2">
                    {dateShortcuts.map(({ label, value }) => (
                      <Button key={label} type="button" variant="outline" aria-pressed={form.date === value}
                        title={value.split("-").reverse().join("/")} className={shortcutClass(form.date === value)} onClick={() => updateForm("date", value)}>
                        {label}
                      </Button>
                    ))}
                  </div>
                  <p id="date-hint" className="mt-1 text-xs text-muted-foreground">אפשר לבחור תאריך מלוח השנה או מהקיצורים.</p>
                </div>
                <div className="min-w-0">
                  <Label htmlFor="time" className="text-right block mb-1 font-bold">שעה</Label>
                  <div className="h-12 min-w-0 rounded-2xl border border-input bg-background px-4 ring-offset-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
                    <Input
                      id="time"
                      type="time"
                      dir="ltr"
                      step={300}
                      value={form.time}
                      onChange={(event) => updateForm("time", event.target.value)}
                      aria-describedby="time-hint"
                      className="h-full min-w-0 max-w-full appearance-none rounded-none border-0 bg-transparent p-0 text-base font-medium [direction:ltr] focus-visible:ring-0 focus-visible:ring-offset-0"
                      style={{ unicodeBidi: "plaintext" }}
                    />
                  </div>
                  <div role="group" aria-label="בחירת שעה מהירה" className="mt-2 grid grid-cols-3 gap-2">
                    {["09:00", "14:00", "18:00"].map((time) => (
                      <Button key={time} type="button" variant="outline" aria-pressed={form.time === time}
                        className={shortcutClass(form.time === time)} onClick={() => updateForm("time", time)}>
                        <span dir="ltr">{time}</span>
                      </Button>
                    ))}
                  </div>
                  <p id="time-hint" className="mt-1 text-xs text-muted-foreground">אפשר לבחור שעה מהבורר או מהקיצורים.</p>
                </div>
              </div>
              <div>
                <Label htmlFor="duration" className="text-right block mb-1 font-bold">משך זמן מוערך ({form.durationUnit === "hours" ? "שעות" : "ימים"})</Label>
                <Input
                  id="duration"
                  type="text"
                  inputMode="numeric"
                  dir="rtl"
                  value={form.duration}
                  onChange={(e) => updateForm("duration", e.target.value.replace(/[^0-9]/g, ""))}
                  className="rounded-2xl h-12 text-right text-base"
                  placeholder="1"
                />
              </div>
              <div>
                <Label htmlFor="location" className="text-right block mb-1 font-bold">כתובת המטלה</Label>
                <Input
                  id="location"
                  dir="rtl"
                  value={form.location}
                  onChange={(e) => updateForm("location", e.target.value)}
                  onBlur={handleLocationBlur}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void handleLocationBlur(); } }}
                  placeholder="עיר, רחוב ומספר בית"
                  className="rounded-2xl h-12 text-right text-base"
                />
                {locationLoading && <p className="text-xs text-muted-foreground mt-2">מאתר את הכתובת...</p>}
                <div className="mt-3">
                  <GoogleMapPicker
                    lat={selectedLat}
                    lng={selectedLng}
                    onLocationSelect={(lat, lng) => {
                      setSelectedLat(lat);
                      setSelectedLng(lng);
                    }}
                    onAddressFound={(address) => updateForm("location", address)}
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="expiry" className="text-right block mb-1 font-bold">תוקף הפרסום ({form.expiryUnit === "hours" ? "שעות" : "ימים"})</Label>
                <Input
                  id="expiry"
                  type="text"
                  inputMode="numeric"
                  dir="rtl"
                  value={form.expiry}
                  onChange={(e) => updateForm("expiry", e.target.value)}
                  className="rounded-2xl h-12 text-right text-base"
                  min={1}
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="flex flex-col gap-5">
              <h2 className="text-xl font-extrabold text-foreground mb-2 text-right">תמונה והערות</h2>
              <div>
                <Label htmlFor="task-image" className="text-right block mb-1 font-bold">הוסף תמונה</Label>
                {/* The file input carries the real semantics: `sr-only` instead of
                    `hidden` keeps it in the tab order and operable from the
                    keyboard. Clicking the drop zone stays a mouse convenience,
                    and focus-within shows keyboard users where they are. */}
                <label
                  htmlFor="task-image"
                  className="mt-2 block border-2 border-dashed border-border rounded-2xl p-6 sm:p-8 text-center cursor-pointer hover:border-primary transition-colors overflow-hidden focus-within:border-primary focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2"
                >
                  {imagePreview ? (
                    <div className="relative">
                      <img src={imagePreview} alt="תצוגה מקדימה של התמונה שנבחרה" className="max-h-48 mx-auto rounded-xl object-cover" />
                      <p className="text-xs text-muted-foreground mt-2 font-medium">לחץ להחלפת התמונה</p>
                    </div>
                  ) : (
                    <>
                      <Image aria-hidden="true" size={40} className="mx-auto mb-3 text-muted-foreground" />
                      <p className="text-sm font-bold text-muted-foreground">לחץ להעלאת תמונה</p>
                      <p id="task-image-hint" className="text-xs text-muted-foreground/80 mt-1">פורמטים נתמכים: JPG, PNG עד 5MB</p>
                    </>
                  )}
                  <input
                    id="task-image"
                    type="file"
                    accept="image/*"
                    aria-describedby="task-image-hint"
                    className="sr-only"
                    onChange={handleImageSelect}
                  />
                </label>
              </div>
              <div>
                <Label htmlFor="notes" className="text-right block mb-1 font-bold">הערות נוספות</Label>
                <Textarea
                  id="notes"
                  dir="rtl"
                  value={form.notes}
                  onChange={(e) => updateForm("notes", e.target.value)}
                  placeholder="הערות נוספות למבצע המטלה..."
                  className="rounded-2xl min-h-[100px] text-right text-base"
                />
              </div>

              {insuranceOffered && (
              <div className="bg-muted/50 rounded-2xl p-4 sm:p-5 border border-border">
                <div className="flex items-center gap-3 mb-2">
                  <span className="text-xl">🛡️</span>
                  <h3 className="text-sm font-extrabold text-foreground">ביטוח מטלות</h3>
                  <span className="text-xs bg-primary/10 text-primary-ink font-bold px-2 py-0.5 rounded-full">{feeText(fees?.insurance_fee)} למשימה</span>
                </div>
                <p className="text-xs text-muted-foreground mb-3 text-start">
                  הכיסוי והחריגים כפופים לתנאי הפוליסה. התוספת היא {feeText(fees?.insurance_fee)} על המטלה הזאת בלבד.
                </p>
                <div className="flex items-center gap-3">
                  <Checkbox
                    id="insurance"
                    className="h-5 w-5"
                    checked={insurance}
                    onCheckedChange={(value) => setInsurance(value === true)}
                  />
                  <label htmlFor="insurance" className="text-sm font-bold text-foreground cursor-pointer select-none">
                    הפעל ביטוח למטלה זו
                  </label>
                </div>
              </div>
              )}
            </div>
          )}

          {step === SUMMARY_STEP && (
            <TaskReview form={form} imagePreview={imagePreview} insurance={withInsurance} insuranceOffered={insuranceOffered}
              onChange={applyReviewChanges} onOpenExtras={() => setStep(2)} />
          )}

          {/* While an admin pauses charges there is nothing to price: no cost box at all. */}
          {step === SUMMARY_STEP && quote && !quote.billing_off && !quote.charges_paused && (
            <div
              className="mt-5 rounded-3xl border border-border/60 bg-card/40 p-5 text-start"
              data-testid="publish-quote"
            >
              <h3 className="font-extrabold text-foreground text-base mb-3">עלות הפרסום</h3>
              {quote.free_slot && (
                <p className="text-sm font-bold text-primary-ink">המטלה הראשונה שלכם חינם 🎁</p>
              )}
              {quote.subscriber && quote.insurance_fee === 0 && (
                <p className="text-sm font-bold text-primary-ink">המנוי שלכם כולל פרסום ללא עלות</p>
              )}
              {!quote.free_slot && !quote.subscriber && (
                <p className="text-sm text-foreground">עמלת פרסום: {formatCurrency(quote.task_fee)}</p>
              )}
              {quote.insurance_fee > 0 && (
                <p className="text-sm text-foreground">ביטוח מטלות: {formatCurrency(quote.insurance_fee)}</p>
              )}
              <p className="mt-2 text-base font-extrabold text-foreground">
                סה״כ: {quote.due > 0 ? formatCurrency(quote.due) : "חינם"}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {quote.due > 0 ? publicationPaymentTiming : "המטלה תישלח לאישור ללא חיוב."}
                {quote.task_fee > 0 && !quote.subscriber && " אפשר גם לעבור למנוי ולפרסם בלי עמלה."}
              </p>
            </div>
          )}

          <PaymentSummaryDialog open={cardSetupOpen} title="שמירת כרטיס לפני פרסום" amount={0}
            description={`הכרטיס יישמר כעת. החיוב בסך ${formatCurrency(quote?.due ?? 0)} יתבצע רק לאחר אישור המטלה.`}
            savesCard busy={loading} onOpenChange={setCardSetupOpen} onConfirm={beginCardSetup} />

          <AlertDialog open={!!confirmQuote} onOpenChange={(open) => !open && setConfirmQuote(null)}>
            <AlertDialogContent dir="rtl" data-testid="charge-confirm" className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
              <AlertDialogHeader>
                <AlertDialogTitle>בחירת אמצעי תשלום</AlertDialogTitle>
                <AlertDialogDescription asChild>
                  <div aria-live="polite" aria-atomic="true" className="space-y-2 text-start text-sm text-foreground">
                    {paymentMode === "saved_card" ? <p>
                      המטלה תישלח לאישור. ברגע שנאשר אותה, נחייב את הכרטיס
                      {confirmQuote?.card_last4 ? ` שמסתיים ב־${confirmQuote.card_last4}` : " ששמרתם"} ב־
                      <strong className="text-foreground">{confirmQuote ? formatCurrency(confirmQuote.due) : ""}</strong>
                      {confirmQuote && confirmQuote.task_fee > 0 && confirmQuote.insurance_fee > 0
                        ? ` (עמלת פרסום ${formatCurrency(confirmQuote.task_fee)} + ביטוח ${formatCurrency(confirmQuote.insurance_fee)})`
                        : confirmQuote && confirmQuote.insurance_fee > 0
                          ? " (ביטוח מטלות)"
                          : " (עמלת פרסום)"}
                      , והמטלה תעלה לאפליקציה אחרי שהחיוב עבר.
                    </p>
                    : paymentMode === "new_card" ? <p>הכרטיס יישמר בדף מאובטח של Cardcom ללא חיוב. לאחר השמירה חזרו לטופס ושלחו את המטלה לאישור. הכרטיס יחויב ב־{confirmQuote ? formatCurrency(confirmQuote.due) : ""} רק אחרי שנאשר את המטלה.</p>
                    : <p>ייפתח דף התשלום של Cardcom ותשלמו עכשיו <strong>{confirmQuote ? formatCurrency(confirmQuote.due) : ""}</strong>, לפני אישור המטלה. אמצעי התשלום הזמינים תלויים במכשיר ובחברת הסליקה. אם המטלה תידחה לאחר התשלום, נפתח בקשה להחזר מלא.</p>}
                    {(paymentMode === "saved_card" || paymentMode === "new_card") && <p>אם המטלה לא תאושר, לא תחויבו בכלום.</p>}
                  </div>
                </AlertDialogDescription>
              </AlertDialogHeader>
          <MerchantDetails service="task" />
              <fieldset className="text-sm">
                <legend className="mb-3 font-bold">איך לשלם על המטלה?</legend>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    ...(confirmQuote?.has_card ? [{ value: "saved_card" as const, label: `הכרטיס השמור${confirmQuote.card_last4 ? ` שמסתיים ב-${confirmQuote.card_last4}` : ""}`, title: "הכרטיס השמור", hint: confirmQuote.card_last4 ? `מסתיים ב-${confirmQuote.card_last4}` : "חיוב אחרי אישור", ltr: false }] : []),
                    { value: "new_card" as const, label: "כרטיס אשראי חדש", title: "כרטיס אשראי חדש", hint: "חיוב אחרי אישור", ltr: false },
                    { value: "wallet" as const, label: "תשלום עכשיו - Apple Pay, Google Pay או Bit", title: "תשלום עכשיו", hint: "Apple Pay · Google Pay · Bit", ltr: false },
                  ].map(({ value, label, title, hint, ltr }) => (
                    <label key={value} className="cursor-pointer">
                      <input className="peer sr-only" type="radio" name="task-payment-mode" aria-label={label} value={value} checked={paymentMode === value} onChange={() => setPaymentMode(value)} />
                      <span className="flex h-full min-h-28 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-border px-3 py-4 text-center font-bold transition-colors hover:border-primary/60 peer-checked:border-primary peer-checked:bg-primary/10 peer-checked:text-primary-ink peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2">
                        <span className="flex h-10 w-full items-center justify-center gap-1.5" dir="ltr" aria-hidden="true">
                          {value === "wallet" ? <>
                            <img src="/payment-marks/apple-pay.svg" alt="" className="h-6 w-auto shrink-0 min-[360px]:h-7" />
                            <img src="/payment-marks/google-pay.png" alt="" className="h-6 w-auto shrink-0 min-[360px]:h-7" />
                            <img src="/payment-marks/bit.svg" alt="" className="h-6 w-auto shrink-0 min-[360px]:h-7" />
                          </> : (
                            <span className="relative inline-flex">
                              <CreditCard size={30} strokeWidth={1.75} />
                              {value === "new_card" && <Plus size={14} strokeWidth={2.5} className="absolute -bottom-1 -right-2 rounded-full bg-card" />}
                            </span>
                          )}
                        </span>
                        <span dir={ltr ? "ltr" : undefined} className="block w-full text-center">{title}</span>
                        <span className="block w-full text-center text-xs font-medium text-muted-foreground">{hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <AlertDialogFooter>
                <AlertDialogCancel>חזרה</AlertDialogCancel>
                <AlertDialogAction
                  onClick={confirmPayment}
                >
                  {paymentMode === "saved_card" ? "שליחה לאישור ללא חיוב כעת" : paymentMode === "new_card" ? "לשמירת הכרטיס" : "שליחה לאישור ומעבר לתשלום"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <div className="flex items-center justify-between mt-8 gap-4">
            <Button
              variant="outline"
              onClick={() => setStep((s) => s - 1)}
              disabled={step === 1}
              className="rounded-full px-6 h-12 font-medium min-w-[110px]"
            >
              <ChevronRight size={18} />
              הקודם
            </Button>

            {step < SUMMARY_STEP ? (
              <Button
                onClick={async () => {
                  if (step === 2 && form.location.trim() && selectedLat === null) {
                    setLocationLoading(true);
                    const result = await geocodeAddress(form.location).catch(() => null);
                    if (result) {
                      updateForm("location", result.formattedAddress);
                      setSelectedLat(result.lat);
                      setSelectedLng(result.lng);
                    }
                    setLocationLoading(false);
                  }
                  setStep((s) => s + 1);
                }}
                disabled={!canProceed() || locationLoading}
                className="bg-primary text-primary-foreground hover:bg-primary/90 rounded-full px-7 h-12 border-none font-semibold min-w-[110px]"
              >
                הבא
                <ChevronLeft size={18} />
              </Button>
            ) : (
              <Button
                onClick={handleSubmit}
                disabled={loading}
                className="bg-primary text-primary-foreground hover:bg-primary/90 rounded-full px-7 h-12 border-none font-semibold min-w-[110px]"
              >
                {loading ? "מפרסם..." : "פרסם מטלה 🐝"}
              </Button>
            )}
          </div>
        </div>
        </>))}
      </div>
    </div>
  );
};

/**
 * Postgres speaks in constraint names. Say what the person can actually do
 * about it instead, and keep the raw message only for the cases we have not
 * met yet.
 */
const publishErrorMessage = (error: { message: string; code?: string }) => {
  const shortDescTooLong = `התיאור הקצר ארוך מדי — עד ${SHORT_DESC_MAX} תווים.`;
  return mapDbError(error, {
    [PG_CHECK_VIOLATION]: shortDescTooLong,
    short_desc: shortDescTooLong,
    [PG_INSUFFICIENT_PRIVILEGE]: "רק משתמש מסוג מציע מטלות יכול לפרסם מטלה.",
    role_age_restricted: "גילך מחוץ לטווח המותר לפרסום מטלות.",
    card_required: "צריך לשמור כרטיס אשראי לפני פרסום מטלה בתשלום.",
    too_many_submissions: "שלחתם הרבה מטלות בשעה האחרונה. אפשר לנסות שוב בעוד כמה דקות.",
    too_many_pending_payment: "יש כבר 3 מטלות שממתינות לתשלום. כדאי להסדיר אותן קודם.",
  }, "שגיאה בפרסום המטלה: " + error.message);
};

export default CreateTask;
