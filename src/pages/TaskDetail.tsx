import { useTaskImage } from "@/hooks/useTaskImage";
import { loadPausedTaskIds } from "@/lib/taskPause";
import { shareOrCopy } from "@/lib/share";
import { getPublicProfile } from "@/lib/publicProfile";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import CategoryIcon from "@/components/tasks/CategoryIcon";
import PageHeader from "@/components/PageHeader";
import TaskLocationMap from "@/components/tasks/TaskLocationMap";
import {
  MapPin,
  CalendarBlank as Calendar,
  Timer as Hourglass,
  FileText,
  Note as StickyNote,
  User,
  Trash as Trash2,
  ShareNetwork as Share2,
  PencilSimple as Pencil,
  Star,
  DotsThreeVertical as MoreVertical,
  ArrowRight,
  ArrowSquareOut,
  Wallet,
  Check,
  Heart,
} from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import ApplyDialog from "@/components/tasks/ApplyDialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { formatTaskWhen, defaultAvatarUrl, displayName, formatCurrency, formatDateTime, formatDuration } from "@/lib/format";
import { taskTagClass, taskTagLabels } from "@/lib/taskTags";
import { categoryLabel } from "@/lib/categories";
import { logUserActivity } from "@/lib/activityLog";
import type { TaskPublishState } from "@/lib/taskBilling";
import { taskVisibilityLabel } from "@/lib/taskStatus";
import { archiveTask } from "@/lib/tasks";
import { fetchRatings } from "@/lib/people";
import { isUniqueViolation } from "@/lib/errors";
import { useRoles } from "@/hooks/useRoles";
import { useSavedTasks } from "@/hooks/useSavedTasks";
import { formFor, RECIPIENT, say } from "@shared/gender.ts";
import { reviewWindowOpen } from "@/lib/reviewWindow";
import ReviewDialog from "@/components/reviews/ReviewDialog";
import { hasPreviousAppScreen } from "@/lib/appHistory";
import { ROUTES } from "@/lib/routes";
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
import TaskFeeNotice from "@/components/billing/TaskFeeNotice";

interface TaskData {
  id: string;
  name: string;
  short_desc: string;
  full_desc: string | null;
  category: string;
  payment: number;
  payment_type: string;
  location: string | null;
  latitude: number | null;
  longitude: number | null;
  scheduled_date: string | null;
  scheduled_time: string | null;
  duration_hours: number | null;
  review_window_started_at: string | null;
  workers_needed: number;
  tags: string[];
  status: string;
  publish_state: TaskPublishState;
  screening: string;
  notes: string | null;
  image_url: string | null;
  creator_id: string;
  views_count: number;
}

interface CreatorProfile {
  first_name: string;
  last_name: string;
  avatar_url: string | null;
  user_id: string;
}

const TaskDetail = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { saved, toggle: toggleSaved } = useSavedTasks();
  const location = useLocation();
  const { user, profile } = useAuth();
  const { isBee } = useRoles();
  const [task, setTask] = useState<TaskData | null>(null);
  const taskImage = useTaskImage(task?.image_url ?? null);
  const [creator, setCreator] = useState<CreatorProfile | null>(null);
  const [creatorRating, setCreatorRating] = useState<{ average: number; count: number } | null | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [pauseState, setPauseState] = useState<"checking" | "paused" | "active" | "error">("checking");
  const [applying, setApplying] = useState(false);
  const [alreadyApplied, setAlreadyApplied] = useState(false);
  const [applyOpen, setApplyOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [acceptedAsWorker, setAcceptedAsWorker] = useState(false);
  // Landed from an "the task was edited" notification and has not answered yet.
  const [editPromptOpen, setEditPromptOpen] = useState(() => new URLSearchParams(location.search).has("review_edit"));
  const [answeringEdit, setAnsweringEdit] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ name: "", shortDesc: "", fullDesc: "", payment: "", location: "", notes: "", date: "", time: "", durationDays: "" });
  const [saving, setSaving] = useState(false);
  const [workerReviewOpen, setWorkerReviewOpen] = useState(false);
  const [workerReviewSubmitted, setWorkerReviewSubmitted] = useState(false);

  useEffect(() => {
    if (!id) return;
    const fetchTask = async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from("tasks")
        .select("id, name, short_desc, full_desc, category, payment, payment_type, location, latitude, longitude, scheduled_date, scheduled_time, duration_hours, review_window_started_at, workers_needed, tags, status, publish_state, screening, notes, image_url, creator_id, views_count")
        .eq("id", id)
        .is("archived_at", null)
        .single();

      if (error || !data) {
        toast.error("המטלה לא נמצאה");
        navigate(-1);
        return;
      }
      setTask(data);
      setPauseState("checking");
      if (user) {
        try {
          const paused = await loadPausedTaskIds([data.id]);
          setPauseState(paused.ids.includes(data.id) ? "paused" : "active");
        } catch {
          setPauseState("error");
          toast.error("לא הצלחנו לבדוק את מצב הפרסום של המטלה");
        }
      } else {
        setPauseState("active");
      }
      setCreatorRating(undefined);
      // Independent lookups can run together once the task identifies its creator.
      const [ratings, viewResult, creatorProfile, applicationResult] = await Promise.all([
        fetchRatings("tasker", [data.creator_id]),
        user && data.creator_id !== user.id
          ? supabase.rpc("record_task_view", { _task_id: id })
          : Promise.resolve({ data: null, error: null }),
        // This RPC exposes only the publisher's public profile under RLS.
        getPublicProfile(data.creator_id),
        user
          ? supabase.from("task_applications").select("id, status")
            .eq("task_id", id).eq("applicant_id", user.id).is("archived_at", null).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      setCreatorRating(ratings ? ratings.get(data.creator_id) ?? null : undefined);
      if (!viewResult.error && typeof viewResult.data === "number") {
        setTask((current) => (current && current.id === id ? { ...current, views_count: viewResult.data } : current));
      }
      setCreator({
        first_name: creatorProfile?.first_name ?? "",
        last_name: creatorProfile?.last_name ?? "",
        avatar_url: creatorProfile?.avatar_url ?? null,
        user_id: data.creator_id,
      });
      const app = applicationResult.data;
      setAlreadyApplied(Boolean(app));
      setAcceptedAsWorker(app?.status === "accepted");
      if (user && app?.status === "accepted" && data.status === "completed" && data.creator_id !== user.id) {
        const { data: review } = await supabase.from("reviews")
          .select("id").eq("task_id", id).eq("reviewer_id", user.id)
          .eq("reviewee_id", data.creator_id).maybeSingle();
        setWorkerReviewSubmitted(Boolean(review));
      }

      setLoading(false);
    };
    fetchTask();
  }, [id, user, navigate]);

  // The "edit" link on My Tasks lands here wanting the dialog open. Asked once,
  // so saving an edit (which replaces `task`) does not reopen it.
  const editRequested = useRef(Boolean(location.state?.openEdit));
  const openEdit = useCallback((current: TaskData) => {
    setEditForm({
      name: current.name,
      shortDesc: current.short_desc,
      fullDesc: current.full_desc || "",
      payment: String(current.payment),
      location: current.location || "",
      notes: current.notes || "",
      date: current.scheduled_date || "",
      time: current.scheduled_time || "",
      durationDays: current.duration_hours ? String(Math.round(current.duration_hours / 24)) : "",
    });
    setEditOpen(true);
  }, []);
  useEffect(() => {
    if (task && editRequested.current) {
      editRequested.current = false;
      openEdit(task);
      window.history.replaceState({}, "");
    }
  }, [task, openEdit]);

  // Actions from the profile still require the normal owner-only confirmation.
  const deleteRequested = useRef(Boolean(location.state?.openDelete));
  useEffect(() => {
    if (!task || !deleteRequested.current) return;
    deleteRequested.current = false;
    if (user?.id === task.creator_id) setDeleteOpen(true);
    window.history.replaceState({}, "");
  }, [task, user]);

  /** Opens the confirmation; the insert itself happens in `submitApplication`. */
  const handleApply = async () => {
    if (pauseState !== "active") return;
    if (!user || !isBee) {
      if (!user) {
        toast.error("כדי להגיש מועמדות צריך להתחבר או להירשם");
        navigate(ROUTES.login, { state: { from: location.pathname + location.search } });
      } else {
        toast.error("רק מקבלי מטלות יכולים להגיש מועמדות");
      }
      return;
    }
    setApplying(true);
    const { data, error } = await supabase.rpc("my_guardian_status");
    setApplying(false);
    if (error || typeof data?.can_participate !== "boolean") {
      toast.error("לא הצלחנו לבדוק את אישור ההורה. אפשר לנסות שוב.");
      return;
    }
    if (data.has_birth_date && !data.bee_eligible) {
      toast.error("גילך מחוץ לטווח המותר להגשת מועמדות.");
      return;
    }
    if (!data.can_participate) {
      navigate(ROUTES.participationConsent);
      return;
    }
    setApplyOpen(true);
  };

  const submitApplication = async (message: string): Promise<boolean> => {
    if (!task || !user) return false;
    setApplying(true);
    const { error } = await supabase.from("task_applications").insert({
      task_id: task.id,
      applicant_id: user.id,
      message: message || null,
    });
    setApplying(false);
    if (error) {
      if (error.message === "guardian_consent_required") navigate(ROUTES.participationConsent);
      else if (error.message === "role_age_restricted") toast.error("גילך מחוץ לטווח המותר להגשת מועמדות.");
      else if (isUniqueViolation(error)) {
        toast.info("כבר הגשת מועמדות למטלה זו");
        setAlreadyApplied(true);
      } else {
        toast.error("שגיאה בהגשת המועמדות");
      }
      return false;
    }
    logUserActivity(user.id, "application_submitted", {
      entityType: "task",
      entityId: task.id,
      details: { taskName: task.name },
    });
    setAlreadyApplied(true);
    return true;
  };

  const handleDeleteTask = async () => {
    if (!task || !user || !isOwner) return;
    setLoading(true);
    const error = await archiveTask(user.id, task);
    setLoading(false);
    if (error) {
      toast.error("לא הצלחנו למחוק את המטלה. אפשר לנסות שוב בעוד רגע");
    } else {
      toast.success("המטלה נמחקה בהצלחה 🗑️");
      navigate("/my-tasks");
    }
  };

  const answerEdit = async (stay: boolean) => {
    if (!task) return;
    if (stay) {
      setEditPromptOpen(false);
      return;
    }
    setAnsweringEdit(true);
    const { error } = await supabase.rpc("withdraw_application", { _task_id: task.id });
    setAnsweringEdit(false);
    if (error) {
      toast.error("לא הצלחנו לבטל את ההרשמה. כדאי לנסות שוב.");
      return;
    }
    setAlreadyApplied(false);
    setAcceptedAsWorker(false);
    setEditPromptOpen(false);
    toast.success("ההרשמה בוטלה");
  };

  const handleSaveEdit = async () => {
    if (!task) return;
    setSaving(true);
    const { error } = await supabase.rpc("update_task_details", {
      _task_id: task.id,
      _name: editForm.name,
      _short_desc: editForm.shortDesc,
      _full_desc: editForm.fullDesc || null,
      _payment: parseFloat(editForm.payment) || 0,
      _location: editForm.location || null,
      _notes: editForm.notes || null,
      _scheduled_date: editForm.date || null,
      _scheduled_time: editForm.time || null,
      _duration_hours: editForm.durationDays ? parseFloat(editForm.durationDays) * 24 : null,
    });
    setSaving(false);
    if (error) {
      toast.error("שגיאה בעדכון המטלה");
      return;
    }
    setTask({
      ...task,
      name: editForm.name,
      short_desc: editForm.shortDesc,
      full_desc: editForm.fullDesc || null,
      payment: parseFloat(editForm.payment) || 0,
      location: editForm.location || null,
      notes: editForm.notes || null,
      scheduled_date: editForm.date || null,
      scheduled_time: editForm.time || null,
      duration_hours: editForm.durationDays ? parseFloat(editForm.durationDays) * 24 : null,
    });
    setEditOpen(false);
    toast.success("המטלה עודכנה בהצלחה");
  };

  const handleShare = () =>
    void shareOrCopy(
      { title: task?.name || "מטלה ב-BusyBee", url: window.location.href },
      { success: "הקישור הועתק ללוח! 📋", failure: "לא הצלחנו להעתיק את הקישור" },
    );

  if (loading) {
    return (
      <div className="figma min-h-screen bg-background p-4 pt-20 max-w-xl mx-auto" dir="rtl">
        <Skeleton className="h-8 w-32 mb-6 rounded-lg" />
        <Skeleton className="h-48 w-full rounded-lg mb-4" />
        <Skeleton className="h-6 w-3/4 mb-2 rounded-lg" />
        <Skeleton className="h-4 w-1/2 rounded-lg" />
      </div>
    );
  }

  if (!task) return null;

  const isOwner = user?.id === task.creator_id;
  const isOwnPendingReview = isOwner && task.publish_state === "pending_review";
  const statusLabel = taskVisibilityLabel(task.status, task.publish_state, task.screening, pauseState === "error" ? null : pauseState === "paused");
  const creatorAvatar = creator?.avatar_url || defaultAvatarUrl(task.creator_id);

  return (
    <div className="figma min-h-screen bg-background pb-36" dir="rtl">
      <PageHeader variant="figma" showBack={false} />

      {/* Sub-header as drawn: back at the inline start, share at the inline end. */}
      <div className="bg-card">
        <div className="max-w-xl mx-auto flex items-center justify-between px-4 py-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => (hasPreviousAppScreen() ? navigate(-1) : navigate(ROUTES.tasks, { replace: true }))}
            aria-label="חזרה למסך הקודם"
            className="h-11 w-11 shrink-0 rounded-full border border-border bg-muted text-foreground hover:bg-secondary"
          >
            <ArrowRight size={18} />
          </Button>
          <p className="text-base font-semibold text-[#251E18]">פרטי משימה</p>
          <Button
            variant="ghost"
            size="icon"
            onClick={handleShare}
            className="h-11 w-11 shrink-0 rounded-full border border-border bg-muted text-foreground hover:bg-secondary"
            aria-label="שיתוף מטלה"
          >
            <Share2 size={18} />
          </Button>
        </div>
      </div>

      <div className="bg-[linear-gradient(180deg,hsl(var(--primary-soft))_0,hsl(var(--background))_420px)]">
      <div className="max-w-xl mx-auto px-4 pt-3.5 space-y-3.5">
        {taskImage && (
          <div className="relative rounded-lg overflow-hidden shadow-card border-[1.2px] border-border">
            <img
              src={taskImage}
              alt={task.name}
              className="w-full h-52 sm:h-64 object-cover"
              onError={(e) => { (e.currentTarget.closest(".relative") as HTMLElement | null)?.remove(); }}
            />
          </div>
        )}

        {!isOwner && alreadyApplied && editPromptOpen && (
          <div className="rounded-lg border-[1.2px] border-primary bg-primary-soft p-3.5 space-y-3">
            <p className="font-bold text-foreground">המפרסם עדכן את המטלה</p>
            <p className="text-sm text-muted-foreground">
              כדאי לעבור על הפרטים למטה. להישאר רשומים למטלה, או לבטל את ההרשמה?
            </p>
            <div className="flex gap-2">
              <Button onClick={() => void answerEdit(true)} disabled={answeringEdit} className="rounded-full font-bold">
                להישאר רשומים
              </Button>
              <Button
                variant="outline"
                onClick={() => void answerEdit(false)}
                disabled={answeringEdit}
                className="rounded-full font-bold text-destructive"
              >
                לבטל הרשמה
              </Button>
            </div>
          </div>
        )}

        <div className="bg-card rounded-lg p-3.5 border-[1.2px] border-border shadow-card space-y-6">
          <div className="flex flex-row-reverse items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-[25px] items-center rounded-[15px] border border-[#E86E40] bg-[#FFF2EE] px-2.5 text-xs leading-4 text-[#E86E40]/85">
                {statusLabel}
              </span>
              <span className="flex h-[25px] items-center rounded-[15px] border border-[#ECE7DC] px-2.5 text-xs leading-4 text-[#62636B]/80">
                {categoryLabel(task.category)}
              </span>
            </div>
            {isOwner && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="rounded-full text-muted-foreground shrink-0 h-11 w-11" aria-label="עוד פעולות">
                    <MoreVertical size={18} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem destructive onSelect={() => setDeleteOpen(true)}>
                    <Trash2 size={16} aria-hidden="true" /> מחיקת המטלה
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>

          <div>
            <h1 className="text-[22px] font-semibold leading-6 text-[#151515]">{task.name}</h1>
            <p className="mt-0.5 text-[13px] leading-[18px] text-[#565658]/65">{task.short_desc}</p>
          </div>

          {isOwnPendingReview && (
            <p className="rounded-lg border border-primary-soft-border bg-primary-soft px-3 py-2 text-sm text-foreground">
              המטלה שלך ממתינה לאישור. בינתיים היא לא מוצגת לאחרים.
            </p>
          )}

          {(task.full_desc || task.short_desc) && (
            <div className="flex items-center justify-between gap-3 min-h-[72px] rounded-[8px] border border-[#E86E40]/[0.14] bg-gradient-to-b from-[#FFF2EE] to-[#FFE4DC] p-3.5">
              <p className="text-[13px] leading-5 text-[#151515] whitespace-pre-wrap dir-auto">{task.full_desc || task.short_desc}</p>
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center bg-primary text-white [clip-path:polygon(50%_0,100%_25%,100%_75%,50%_100%,0_75%,0_25%)]"
                aria-hidden="true"
              >
                <FileText size={18} />
              </span>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {taskTagLabels(task.tags).map((tag) => (
              <span
                key={tag.value}
                className={`rounded-[4px] px-2.5 py-[3px] text-xs leading-6 text-foreground ${taskTagClass(tag.value)}`}
              >
                {tag.label}
              </span>
            ))}
            <span className="rounded-[4px] bg-secondary px-2.5 py-[3px] text-xs leading-6 text-foreground">
              {task.workers_needed === 1 ? "עובד אחד" : `${task.workers_needed} עובדים`}
            </span>
          </div>

          {(task.scheduled_date || task.scheduled_time || task.duration_hours) && (
            <div className="flex items-center justify-between gap-3 border-y-[0.8px] border-[#E9E9EB] py-6 text-xs leading-[18px] text-[#62636B]">
              {(task.scheduled_date || task.scheduled_time) && (
                <span className="inline-flex items-center gap-1.5">
                  <Calendar size={14} aria-hidden="true" />
                  {formatTaskWhen(task.scheduled_date, task.scheduled_time)}
                </span>
              )}
              {task.duration_hours && (
                <span className="inline-flex items-center gap-1.5 border-s-[0.8px] border-[#E9E9EB] ps-3">
                  <Hourglass size={14} aria-hidden="true" />
                  {formatDuration(Number(task.duration_hours))}
                </span>
              )}
            </div>
          )}

          <div className="flex h-[46px] items-center justify-between gap-3 rounded-[8px] border border-[#E86E40]/[0.14] bg-[#FFF2EE] px-3.5">
            <p className="text-[22px] font-medium leading-7 text-[#151515] tabular-nums">{formatCurrency(task.payment)}</p>
            <p className="text-xs leading-[18px] text-[#565658]/65">{task.payment_type === "hour" ? "לשעת עבודה" : "למשימה זו"}</p>
          </div>
        </div>

        {task.notes && (
          <div className="bg-card rounded-lg p-4 border-[1.2px] border-border shadow-card space-y-2">
            <div className="flex items-center gap-2 text-foreground font-bold text-base mb-1">
              <StickyNote size={20} className="text-primary" />
              <h3>הערות מפרסם המשימה</h3>
            </div>
            <p className="text-muted-foreground text-sm leading-relaxed whitespace-pre-wrap dir-auto">{task.notes}</p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          {task.location && (
            <div className="col-span-2 bg-card rounded-lg p-3.5 border-[1.2px] border-border shadow-card space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-medium leading-6 text-[#251E18]">מיקום</h2>
                <MapPin size={20} className="text-primary" aria-hidden="true" />
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 text-[13px] leading-4 text-[#565658]">{task.location}</p>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(task.latitude != null && task.longitude != null ? `${task.latitude},${task.longitude}` : task.location)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-[25px] shrink-0 items-center gap-2 rounded-[15px] border border-[#DBD6F0] bg-card px-2.5 text-xs leading-4 text-[#242129] hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ArrowSquareOut size={14} aria-hidden="true" />
                  פתח במפה
                </a>
              </div>
              <TaskLocationMap
                compactLinks
                location={task.location}
                latitude={task.latitude}
                longitude={task.longitude}
                taskName={task.name}
              />
            </div>
          )}

        </div>

        {creator && (
          <div className="bg-card rounded-[10px] p-3.5 border-[1.2px] border-[#E6E6E8] shadow-card space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-medium leading-6 text-[#251E18]">אודות המפרסם</h2>
              <User size={20} className="text-[#E86E40]/85" aria-hidden="true" />
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img src={creatorAvatar} alt="פרופיל" className="w-11 h-11 rounded-full object-cover shrink-0" />
                <div className="min-w-0">
                  <span className="font-semibold text-[#251E18] text-base leading-6 truncate block">
                    {displayName(creator, "משתמש Busy Bee")}
                  </span>
                  {creatorRating !== undefined && (
                    <span className="inline-flex items-center gap-1 text-xs text-[#62636B]">
                      <Star size={13} weight={creatorRating ? "fill" : "regular"} className={creatorRating ? "text-primary" : ""} aria-hidden="true" />
                      {creatorRating ? <><bdi>{creatorRating.average.toFixed(1)}</bdi> · {creatorRating.count} דירוגים</> : "עדיין אין דירוגים"}
                    </span>
                  )}
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                data-no-min-target
                className="h-[25px] shrink-0 gap-1.5 rounded-[15px] border-[#DBD6F0] bg-card px-2.5 text-xs leading-4 font-normal text-[#242129] hover:bg-muted"
                onClick={() => navigate(`/profile/${creator.user_id}`)}
              >
                <User size={14} aria-hidden="true" />
                פרופיל
              </Button>
            </div>
          </div>
        )}
        {!isOwner && task.status === "completed" && acceptedAsWorker && (
          <Button
            className="w-full rounded-full font-semibold gap-2 bg-primary text-primary-foreground"
            disabled={workerReviewSubmitted || !reviewWindowOpen(task.review_window_started_at)}
            onClick={() => setWorkerReviewOpen(true)}
          >
            <Star size={18} /> {workerReviewSubmitted ? "הדירוג נשלח" : !reviewWindowOpen(task.review_window_started_at) ? "זמן הדירוג הסתיים" : "דרג את מפרסם המטלה"}
          </Button>
        )}



      </div>
      </div>

      {!isOwner && task.status === "open" && isBee && (() => {
        const isSaved = saved.has(task.id);
        return (
        <div className="fixed bottom-4 left-4 right-4 max-w-xl mx-auto z-40 flex items-center gap-2 rounded-lg bg-card p-3.5 shadow-[0_1px_8px_rgba(0,0,0,0.06)]">
          <Button
            className="h-12 flex-1 gap-2.5 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground"
            onClick={handleApply}
            disabled={applying || alreadyApplied || pauseState !== "active"}
          >
            {pauseState === "paused" ? "הפרסום מושהה" : pauseState === "error" ? "מצב הפרסום לא זמין" : alreadyApplied ? "כבר הגשת מועמדות" : "אני רוצה את המשימה"}
            <Check size={16} aria-hidden="true" />
          </Button>
          <button
            type="button"
            aria-pressed={isSaved}
            aria-label={isSaved ? "הסרה מהמטלות השמורות" : "שמירת המטלה"}
            onClick={() => toggleSaved(task.id)}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#DBD6F0] bg-card text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Heart size={20} weight={isSaved ? "fill" : "regular"} className={isSaved ? "text-primary" : ""} aria-hidden="true" />
          </button>
        </div>
      );
      })()}

      {isOwner && (
        <div className="fixed bottom-4 left-4 right-4 max-w-xl mx-auto z-40 flex items-center gap-2 rounded-lg bg-card p-3.5 shadow-[0_1px_8px_rgba(0,0,0,0.06)]">
          <Button
            className="h-12 flex-1 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground"
            onClick={() => navigate("/my-tasks?tab=published")}
          >
            {task.status === "completed" ? "המטלות והדירוגים שלי" : "ניהול וסיום המטלה"}
          </Button>
          <Button
            variant="outline"
            className="h-12 gap-2 rounded-full border-[#DBD6F0] bg-card px-5 text-sm font-medium text-foreground hover:bg-muted"
            onClick={() => openEdit(task)}
          >
            <Pencil size={16} />
            עריכה
          </Button>
        </div>
      )}

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>מחיקת מטלה</AlertDialogTitle>
            <AlertDialogDescription>
              המטלה "{task.name}" תועבר לארכיון ותוסר מהאתר.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteOpen && <TaskFeeNotice taskId={task.id} />}
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full font-bold">ביטול</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteTask}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 rounded-full font-bold"
            >
              מחק מטלה
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ApplyDialog open={applyOpen} onOpenChange={setApplyOpen} taskName={task.name} onSubmit={submitApplication} />

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent dir="rtl" className="max-w-lg max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>עריכת מטלה</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4 mt-2">
            <div>
              <Label className="text-right block mb-1 font-bold">שם המטלה</Label>
              <Input dir="rtl" value={editForm.name} onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))} className="rounded-xl" />
            </div>
            <div>
              <Label className="text-right block mb-1 font-bold">תיאור קצר</Label>
              <Input dir="rtl" value={editForm.shortDesc} onChange={(e) => setEditForm((f) => ({ ...f, shortDesc: e.target.value }))} maxLength={120} className="rounded-xl" />
            </div>
            <div>
              <Label className="text-right block mb-1 font-bold">תיאור מפורט</Label>
              <Textarea dir="rtl" value={editForm.fullDesc} onChange={(e) => setEditForm((f) => ({ ...f, fullDesc: e.target.value }))} className="rounded-xl min-h-[100px]" />
            </div>
            <div>
              <Label className="text-right block mb-1 font-bold">תשלום (₪)</Label>
              <Input dir="rtl" type="text" inputMode="numeric" value={editForm.payment} onChange={(e) => setEditForm((f) => ({ ...f, payment: e.target.value }))} className="rounded-xl" />
            </div>
            <div>
              <Label className="text-right block mb-1 font-bold">מיקום</Label>
              <Input dir="rtl" value={editForm.location} onChange={(e) => setEditForm((f) => ({ ...f, location: e.target.value }))} className="rounded-xl" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-right block mb-1 font-bold">תאריך</Label>
                <Input type="date" dir="rtl" value={editForm.date} onChange={(e) => setEditForm((f) => ({ ...f, date: e.target.value }))} className="rounded-xl" />
              </div>
              <div>
                <Label className="text-right block mb-1 font-bold">שעה</Label>
                <Input type="time" dir="ltr" step={300} value={editForm.time} onChange={(e) => setEditForm((f) => ({ ...f, time: e.target.value }))} className="rounded-xl" />
              </div>
            </div>
            <div>
              <Label className="text-right block mb-1 font-bold">משך מוערך (ימים)</Label>
              <Input dir="rtl" type="text" inputMode="numeric" value={editForm.durationDays} onChange={(e) => setEditForm((f) => ({ ...f, durationDays: e.target.value.replace(/[^0-9]/g, "") }))} placeholder="1" className="rounded-xl" />
            </div>
            <div>
              <Label className="text-right block mb-1 font-bold">הערות</Label>
              <Textarea dir="rtl" value={editForm.notes} onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))} className="rounded-xl min-h-[80px]" />
            </div>
            <Button onClick={handleSaveEdit} disabled={saving || !editForm.name || !editForm.shortDesc} className="gradient-honey text-primary-foreground rounded-full font-bold h-11">
              {saving ? "שומר..." : "שמירת שינויים"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {!isOwner && task.status === "completed" && creator && (
        <ReviewDialog
          open={workerReviewOpen}
          onClose={() => setWorkerReviewOpen(false)}
          onSubmitted={() => setWorkerReviewSubmitted(true)}
          taskId={task.id}
          taskName={task.name}
          revieweeId={creator.user_id}
          revieweeName={displayName(creator, "מפרסם המטלה")}
        />
      )}
    </div>
  );
};

export default TaskDetail;
