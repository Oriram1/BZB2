import { Fragment, useCallback, useEffect, useState } from "react";
import { isTaskDone, taskVisibilityLabel } from "@/lib/taskStatus";
import { publishStateLabel, type TaskPublishState } from "@/lib/taskPublishState";
import { loadPausedTaskIds } from "@/lib/taskPause";
import { duplicateTaskDraft } from "@/lib/duplicateTask";
import TaskActionsDialog, { type TaskAction } from "@/components/tasks/TaskActionsDialog";
import { ReviewAppeal } from "@/components/reviews/ReviewAppeal";
import { ReviewTags } from "@/components/reviews/ReviewTags";
import ReviewReportsPanel from "@/components/reviews/ReviewReportsPanel";
import { ReviewResponseEditor, type ReviewResponse } from "@/components/reviews/ReviewResponseEditor";
import ReviewDialog from "@/components/reviews/ReviewDialog";
import PendingRatingsCard from "@/components/reviews/PendingRatingsCard";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AddRoleDialog } from "@/components/AddRoleDialog";
import { AvatarPicker } from "@/components/profile/AvatarPicker";
import { supabase } from "@/integrations/supabase/client";
import { logUserActivity } from "@/lib/activityLog";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import PageHeader from "@/components/PageHeader";
import {
  Edit3, Save, X, ClipboardList, TrendingUp, DollarSign, Mail, Star
} from "lucide-react";
import {
  ArrowLeft, Briefcase, CaretLeft, ChatCircle, CheckCircle, ClipboardText, Clock, Coins, DotsThreeVertical, Eye,
  Handshake, Info, Note, Plus, Star as StarIcon, Trophy, Users, Wallet, type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { displayName, formatCurrency, formatDate } from "@/lib/format";
import { GENDER_LABEL, GENDER_OPTIONS, type Gender } from "@shared/gender.ts";
import { geocodeAddress } from "@/lib/geocodeAddress";
import GoogleMapPicker from "@/components/tasks/GoogleMapPicker";
import { PasswordCard } from "@/components/profile/PasswordCard";
import { DeleteAccountCard } from "@/components/profile/DeleteAccountCard";
import { ParentShareLink } from "@/components/profile/ParentShareLink";
import { fetchAllPages } from "@/lib/fetchAllPages";
import { loadBeeStats, loadPublishedTaskCounts, countVisibleOpenTasks, type BeeStats } from "@/lib/profileStats";
import { primaryRoleLabel } from "@/lib/roles";
import { inBatches } from "@/lib/people";
import { PARENT_CONTACT_ERRORS, mapDbError } from "@/lib/errors";
import { useRoles } from "@/hooks/useRoles";
import { useRoleSwitch } from "@/hooks/useRoleSwitch";
import { ROUTES } from "@/lib/routes";
import { functionErrorCode } from "@/lib/invokeFunction";

interface ReviewHistoryRow {
  id: string;
  task_id: string;
  task_name: string;
  rating: number;
  body: string | null;
  created_at: string;
  status: "pending" | "approved" | "rejected";
  published_at: string | null;
  rejection_reason: string | null;
  screening: string;
  tags: string[];
}

/** "250₪" as drawn on this screen: the shared format puts a space before the sign. */
const tightCurrency = (amount: number) => formatCurrency(amount).replace(/\s/g, "");

/** Someone who asked, from the public view page, to be added to the list. */
interface ParentRequest {
  id: string;
  email: string;
  requested_at: string;
}

/** A parent reachable by email, with no account behind it. */
interface ParentContact {
  id: string;
  email: string;
  created_at: string;
  view_token: string;
}

interface TaskStats {
  total: number;
  open: number;
  inProgress: number;
  completed: number;
  cancelled: number;
  totalApplicants: number;
}

interface TaskWithApps {
  id: string;
  name: string;
  short_desc: string;
  status: string;
  publish_state: TaskPublishState;
  screening: string;
  views_count: number;
  payment: number;
  payment_type: string;
  category: string;
  created_at: string;
  applications: {
    id: string;
    status: string;
    applicant_id: string;
  }[];
}

const Profile = () => {
  const { user, profile, roles, activeRole, loading: authLoading, refreshProfile } = useAuth();
  const [roleToAdd, setRoleToAdd] = useState<"bee" | "tasker" | null>(null);
  const navigate = useNavigate();
  const { switching, switchTo } = useRoleSwitch();
  const { isTasker, isBee, isAdmin } = useRoles();
  const [editing, setEditing] = useState(false);
  const [showAllRatings, setShowAllRatings] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [form, setForm] = useState({ first_name: "", last_name: "", age: "", address: "", phone: "", gender: "unspecified" as Gender });
  const [addressPosition, setAddressPosition] = useState<{ lat: number; lng: number } | null>(null);
  const [addressLoading, setAddressLoading] = useState(false);

  const handleAddressBlur = async () => {
    if (!form.address.trim()) return;
    setAddressLoading(true);
    const result = await geocodeAddress(form.address);
    if (result) {
      setForm((current) => ({ ...current, address: result.formattedAddress }));
      setAddressPosition({ lat: result.lat, lng: result.lng });
    }
    setAddressLoading(false);
  };

  const [taskerStats, setTaskerStats] = useState<TaskStats>({ total: 0, open: 0, inProgress: 0, completed: 0, cancelled: 0, totalApplicants: 0 });
  const [taskerStatsError, setTaskerStatsError] = useState(false);
  const [myTasks, setMyTasks] = useState<TaskWithApps[]>([]);
  const [actionsTask, setActionsTask] = useState<TaskWithApps | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [pausedTaskIds, setPausedTaskIds] = useState<Set<string>>(new Set());
  const [pauseSupport, setPauseSupport] = useState<"loading" | "supported" | "unsupported" | "error">("loading");

  const [beeStats, setBeeStats] = useState<BeeStats>({ applied: 0, accepted: 0, completed: 0, totalEarnings: 0, estimatedEarnings: false, missingHours: false });
  const [beeStatsError, setBeeStatsError] = useState(false);
  const [editingReview, setEditingReview] = useState<ReviewHistoryRow | null>(null);
  const [reviewHistory, setReviewHistory] = useState<ReviewHistoryRow[]>([]);
  const [receivedReviews, setReceivedReviews] = useState<Pick<ReviewHistoryRow, "id" | "rating" | "body" | "created_at" | "tags">[]>([]);
  const [receivedResponses, setReceivedResponses] = useState<ReviewResponse[]>([]);
  const [receivedSort, setReceivedSort] = useState("newest");
  const [receivedFilter, setReceivedFilter] = useState("all");
  const [receivedReviewsError, setReceivedReviewsError] = useState(false);
  const [parentContacts, setParentContacts] = useState<ParentContact[]>([]);
  const [parentRequests, setParentRequests] = useState<ParentRequest[]>([]);
  const [decidingRequest, setDecidingRequest] = useState<string | null>(null);
  const [newParentEmail, setNewParentEmail] = useState("");
  const [savingParentContact, setSavingParentContact] = useState(false);

  const [loadingData, setLoadingData] = useState(true);

  const loadParentRequests = useCallback(async () => {
    if (!user) return;
    const { data, error } = await supabase
      .from("parent_contact_requests")
      .select("id, email, requested_at")
      .eq("child_user_id", user.id)
      .order("requested_at", { ascending: true });
    if (error) {
      toast.error("לא הצלחנו לטעון את בקשות ההורים");
      return;
    }
    setParentRequests(data ?? []);
  }, [user]);

  /**
   * Approving reuses add-parent-contact rather than inserting directly, so an
   * approved parent gets the same welcome email and share link as one the child
   * typed in themselves. The request row is cleared only after that succeeds —
   * a dropped request with no contact behind it is a silent loss.
   */
  const decideParentRequest = async (request: ParentRequest, approve: boolean) => {
    setDecidingRequest(request.id);
    try {
      if (approve) {
        const { data, error } = await supabase.functions.invoke<{ error?: string }>(
          "add-parent-contact",
          { body: { email: request.email } },
        );
        const failure = error ? await functionErrorCode(error, "invoke_failed") : data?.error;
        if (failure && failure !== "already_added") {
          toast.error(mapDbError({ message: failure }, { limit_reached: PARENT_CONTACT_ERRORS.limit_reached }, "לא הצלחנו לאשר את הבקשה"));
          return;
        }
      }

      const { error: deleteError } = await supabase
        .from("parent_contact_requests")
        .delete()
        .eq("id", request.id);
      if (deleteError) {
        toast.error("לא הצלחנו לעדכן את הבקשה");
        return;
      }

      setParentRequests((current) => current.filter((row) => row.id !== request.id));
      if (approve) await loadParentContacts();
      toast.success(approve ? "הכתובת אושרה ונוספה 📧" : "הבקשה נדחתה");
    } finally {
      setDecidingRequest(null);
    }
  };

  const loadParentContacts = useCallback(async () => {
    if (!user) return;
    const { data, error } = await supabase
      .from("parent_contacts")
      .select("id, email, created_at, view_token")
      .eq("child_user_id", user.id)
      .order("created_at", { ascending: true });
    if (error) {
      toast.error("לא הצלחנו לטעון את כתובות ההורים");
      return;
    }
    setParentContacts(data ?? []);
  }, [user]);

  const addParentContact = async () => {
    const email = newParentEmail.trim().toLowerCase();
    if (!email) return;
    setSavingParentContact(true);
    try {
      const { data, error } = await supabase.functions.invoke<{
        ok?: boolean;
        emailed?: boolean;
        error?: string;
      }>("add-parent-contact", { body: { email } });

      const failure = error ? await functionErrorCode(error, "invoke_failed") : data?.error;
      if (failure) {
        toast.error(mapDbError({ message: failure }, PARENT_CONTACT_ERRORS, "לא הצלחנו לשמור את הכתובת. כדאי לנסות שוב."));
        return;
      }

      setNewParentEmail("");
      await loadParentContacts();
      toast[data?.emailed ? "success" : "warning"](
        data?.emailed
          ? "הכתובת קושרה, ועדכון נשלח במייל 📧"
          : "הכתובת נשמרה, אבל שליחת המייל נכשלה. כדאי לבדוק את הכתובת.",
      );
    } finally {
      setSavingParentContact(false);
    }
  };

  useEffect(() => {
    if (profile) {
      setForm({
        first_name: profile.first_name || "",
        last_name: profile.last_name || "",
        age: profile.age?.toString() || "",
        address: profile.address || "",
        phone: profile.phone || "",
        gender: profile.gender ?? "unspecified",
      });
      setAvatarUrl(profile.avatar_url);
    }
  }, [profile]);

  const refreshPauseState = useCallback(async (ids: string[]) => {
    setPauseSupport("loading");
    try {
      const result = await loadPausedTaskIds(ids);
      setPausedTaskIds(new Set(result.ids));
      setPauseSupport(result.supported ? "supported" : "unsupported");
      return new Set(result.ids);
    } catch {
      setPauseSupport("error");
      toast.error("לא הצלחנו לטעון את מצב הפרסום. אפשר לנסות שוב.");
      return null;
    }
  }, []);

  const loadTaskerData = useCallback(async () => {
    if (!user) return;
    setTaskerStatsError(false);
    const { data: tasks, error } = await fetchAllPages((from, to) => supabase
      .from("tasks")
      .select("id, name, short_desc, status, publish_state, screening, views_count, payment, payment_type, category, created_at")
      .eq("creator_id", user.id)
      .is("archived_at", null)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to));
    if (error) {
      setTaskerStatsError(true);
      toast.error("לא הצלחנו לטעון את נתוני המטלות שפרסמת");
      return;
    }

    const applications: (TaskWithApps["applications"][number] & { task_id: string })[] = [];
    for (const batch of inBatches(tasks.map((task) => task.id))) {
      const { data: rows, error: appsError } = await fetchAllPages((from, to) => supabase
        .from("task_applications")
        .select("id, status, applicant_id, task_id")
        .in("task_id", batch)
        .is("archived_at", null)
        .order("id")
        .range(from, to));
      if (appsError) {
        setTaskerStatsError(true);
        toast.error("לא הצלחנו לטעון את מספר המועמדויות");
        return;
      }
      applications.push(...rows);
    }

    const pausedIds = tasks.length ? await refreshPauseState(tasks.map((task) => task.id)) : new Set<string>();
    setMyTasks(tasks.map((task) => ({
      ...task,
      applications: applications.filter((application) => application.task_id === task.id),
    })));
    try {
      const totals = await loadPublishedTaskCounts(user.id);
      if (pausedIds === null) { setTaskerStatsError(true); return; }
      setTaskerStats({ ...totals, open: countVisibleOpenTasks(tasks, pausedIds), totalApplicants: applications.length });
    } catch {
      setTaskerStatsError(true);
      toast.error("לא הצלחנו לטעון את נתוני המטלות שפרסמת");
    }
  }, [user, refreshPauseState]);

  const handleTaskAction = async (action: TaskAction) => {
    if (!actionsTask || !user || actionBusy) return;
    const selectedTask = actionsTask;
    if (action === "edit" || action === "delete") {
      setActionsTask(null);
      navigate(`/task/${selectedTask.id}`, { state: action === "edit" ? { openEdit: true } : { openDelete: true } });
      return;
    }
    setActionBusy(true);
    try {
      if (action === "pause") {
        const shouldPause = !pausedTaskIds.has(selectedTask.id);
        const { error } = await supabase.rpc("set_task_paused", { _task_id: selectedTask.id, _paused: shouldPause });
        if (error) throw error;
        setPausedTaskIds((current) => {
          const next = new Set(current);
          if (shouldPause) next.add(selectedTask.id); else next.delete(selectedTask.id);
          return next;
        });
        if (selectedTask.publish_state === "live" && selectedTask.screening === "clean") {
          setTaskerStats((current) => ({ ...current, open: Math.max(0, current.open + (shouldPause ? -1 : 1)) }));
        }
        setActionsTask(null);
        toast.success(shouldPause ? "פרסום המטלה הושהה" : selectedTask.publish_state === "live" && selectedTask.screening === "clean" ? "פרסום המטלה חודש" : "ההשהיה בוטלה. מצב הפרסום האחר של המטלה לא השתנה.");
        return;
      }
      const { data, error } = await supabase.from("tasks")
        .select("category, name, short_desc, full_desc, payment, payment_type, workers_needed, location, latitude, longitude, duration_hours, expiry_hours, notes, tags, scheduled_date, scheduled_time, image_url, insurance")
        .eq("id", selectedTask.id).eq("creator_id", user.id).is("archived_at", null).maybeSingle();
      if (error || !data) throw error ?? new Error("task_not_found");
      setActionsTask(null);
      navigate("/create-task", { state: { duplicateDraft: duplicateTaskDraft(data) } });
    } catch {
      toast.error(action === "pause" ? "לא הצלחנו לשנות את מצב הפרסום. אפשר לנסות שוב." : "לא הצלחנו להעתיק את פרטי המטלה. אפשר לנסות שוב.");
    } finally {
      setActionBusy(false);
    }
  };

  const loadBeeData = useCallback(async () => {
    if (!user) return;
    setBeeStatsError(false);
    try {
      setBeeStats(await loadBeeStats(user.id));
    } catch {
      setBeeStatsError(true);
      toast.error("לא הצלחנו לטעון את נתוני הביצוע וההכנסות");
    }
  }, [user]);

  const loadReceivedReviews = useCallback(async () => {
    if (!user) return;
    const { data, error } = await fetchAllPages((from, to) => supabase.from("reviews")
      .select("id, rating, body, created_at, tags")
      .eq("reviewee_id", user.id).eq("status", "approved").not("published_at", "is", null)
      .order("created_at", { ascending: false }).order("id").range(from, to));
    if (error) { setReceivedReviewsError(true); setReceivedReviews([]); setReceivedResponses([]); return; }
    const reviewIds = data.map((review) => review.id);
    const responseResult = reviewIds.length ? await fetchAllPages((from, to) => supabase.from("review_responses")
      .select("review_id, body, status").in("review_id", reviewIds).order("id").range(from, to)) : { data: [], error: null };
    setReceivedReviewsError(Boolean(responseResult.error));
    setReceivedReviews(data);
    setReceivedResponses(responseResult.error ? [] : responseResult.data);
  }, [user]);

  const loadReviewHistory = useCallback(async () => {
    if (!user) return;
    const { data: reviews, error } = await supabase
      .from("reviews")
      .select("id, task_id, rating, body, created_at, status, published_at, rejection_reason, screening, tags")
      .eq("reviewer_id", user.id)
      .order("created_at", { ascending: false });
    if (error) { toast.error("לא הצלחנו לטעון את היסטוריית הדירוגים"); return; }
    const taskIds = [...new Set((reviews ?? []).map((review) => review.task_id))];
    const { data: tasks, error: tasksError } = taskIds.length
      ? await fetchAllPages((from, to) => supabase.from("tasks").select("id, name")
        .in("id", taskIds).is("archived_at", null).order("id").range(from, to))
      : { data: [], error: null };
    if (tasksError) { toast.error("לא הצלחנו לטעון את היסטוריית הדירוגים"); return; }
    const names = new Map((tasks ?? []).map((task) => [task.id, task.name]));
    const rows = (reviews ?? []).map((review) => ({
      ...review, task_name: names.get(review.task_id) ?? "מטלה שהושלמה",
    }));
    setReviewHistory(rows);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const load = async () => {
      setLoadingData(true);
      await Promise.all([loadTaskerData(), loadBeeData(), loadReviewHistory(), loadReceivedReviews()]);
      if (isBee) await Promise.all([loadParentContacts(), loadParentRequests()]);
      setLoadingData(false);
    };
    void load();
  // isTasker is not read here: switching roles changes what these loaders must show, so it re-runs them.
  }, [user, isTasker, isBee, loadTaskerData, loadBeeData, loadReviewHistory, loadReceivedReviews, loadParentContacts, loadParentRequests]);

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    const { error } = await supabase
      .from("profiles")
      .update({
        first_name: form.first_name,
        last_name: form.last_name,
        address: form.address || null,
        phone: form.phone || null,
        gender: form.gender,
      })
      .eq("user_id", user.id);

    if (error) {
      toast.error("שגיאה בשמירת הפרופיל");
    } else {
      logUserActivity(user.id, "profile_updated", { entityType: "profile", entityId: user.id });
      await refreshProfile();
      toast.success("הפרופיל עודכן בהצלחה!");
      setEditing(false);
    }
    setSaving(false);
  };

  if (authLoading) {
    return <div className="figma min-h-screen bg-background flex items-center justify-center"><p className="text-muted-foreground">טוען...</p></div>;
  }

  if (!user) {
    return (
      <div className="figma min-h-screen bg-background flex items-center justify-center" dir="rtl">
        <div className="text-center">
          <p className="text-xl font-bold text-foreground mb-4">כדי לצפות בפרופיל צריך להתחבר או להירשם</p>
          <Button className="bg-primary text-primary-foreground hover:bg-primary/90 rounded-full font-semibold" asChild>
<Link to={ROUTES.auth}>התחברות או הרשמה 🐝</Link>
</Button>
        </div>
      </div>
    );
  }

  /* "מבט מהיר" of someone performing tasks is their own numbers with the rating
     under them; in publishing mode the same cards sit lower, rating first. */
  const isBeeMode = activeRole === "bee";
  const showPerformance = isBee || isTasker || beeStats.applied > 0 || beeStatsError;
  const ratings = receivedReviews.map((review) => review.rating);
  const average = ratings.length ? ratings.reduce((sum, value) => sum + value, 0) / ratings.length : null;
  const ratingCard = (
    <div className="flex flex-col gap-2.5 rounded-[8px] border border-[#E86E40]/[.14] bg-[#FFF2EE] p-3.5 text-start">
      <div className="flex items-center justify-between gap-3.5">
        <div>
          <p className="flex items-center gap-1 text-[15px] font-semibold leading-5 text-foreground">הדירוג שלך<Info size={16} className="text-foreground/80" aria-hidden="true" /></p>
          <p className="mt-px flex items-baseline gap-2 text-xl font-semibold leading-[23px] text-primary tabular-nums">
            {loadingData ? "…" : average === null ? "-" : average.toFixed(1)}
            {average !== null && <span className="text-xs font-normal leading-none text-[#63636B]">מתוך 5</span>}
          </p>
        </div>
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-[#E86E40]/25 text-primary"><Trophy size={20} aria-hidden="true" /></span>
      </div>
      <hr className="border-t-[0.8px] border-[#151515]/10" />
      <p className="text-xs leading-[18px] text-foreground">הדירוג שלך משקף את שביעות הרצון מהעבודה איתך</p>
    </div>
  );
  const performanceTiles = (
    <div className="grid grid-cols-2 gap-2">
      <StatCard icon={Handshake} iconColor="text-[#8874BA]" label="מועמדויות" value={loadingData ? "…" : beeStatsError ? "-" : beeStats.applied} to="/my-tasks?tab=performing" />
      <StatCard icon={CheckCircle} iconColor="text-[#4C996E]" label="מטלות שהושלמו" value={loadingData ? "…" : beeStatsError ? "-" : beeStats.completed} to={ROUTES.myCompletedTasks} />
      <StatCard icon={Wallet} iconColor="text-[#5586C6]" label="הכנסות" value={loadingData ? "…" : beeStatsError ? "-" : tightCurrency(beeStats.totalEarnings)} />
      <StatCard icon={StarIcon} iconColor="text-[#E88058]" label="דירוג ממוצע" value={loadingData || average === null ? "-" : average.toFixed(1)} suffix={average === null ? undefined : "מתוך 5"} />
    </div>
  );
  const performanceSection = (
    <section aria-labelledby="performance-heading" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 id="performance-heading" className="text-lg font-semibold leading-6 text-foreground">{isBeeMode ? "במבט מהיר" : "הביצועים שלי"}</h2>
        <Link to="/my-tasks?tab=performing" className="flex items-center gap-2 text-xs font-medium leading-4 text-primary">לכל הפעילות<ArrowLeft size={16} aria-hidden="true" /></Link>
      </div>
      <div className="flex flex-col gap-6 rounded-[10px] border-[1.2px] border-[#E6E6E8] bg-card p-3.5 shadow-card">
        {isBeeMode ? <>{performanceTiles}{ratingCard}</> : <>{ratingCard}{performanceTiles}</>}
      </div>
      {beeStatsError && <p role="alert" className="text-sm text-destructive">נתוני הביצוע וההכנסות לא נטענו. יש לרענן ולנסות שוב.</p>}
      {!beeStatsError && (beeStats.estimatedEarnings || beeStats.missingHours) && (
        <p className="text-xs text-muted-foreground">
          הסכום כולל רק משימות שהושלמו. תשלום שעתי מחושב לפי משך המשימה המשוער.
          {beeStats.missingHours && " משימות שעתיות ללא משך אינן כלולות בסכום."}
        </p>
      )}
    </section>
  );

  const name = displayName(form, user.email || "משתמש");
  const roleLabel = primaryRoleLabel(roles);

  return (
    <div className="figma min-h-screen bg-background relative" dir="rtl">
      {/* "האיזור שלי" frame: back / centred title / menu, grey page, white cards. */}
      <TaskActionsDialog open={!!actionsTask} onOpenChange={(open) => { if (!open && !actionBusy) setActionsTask(null); }}
        onAction={(action) => void handleTaskAction(action)} paused={!!actionsTask && pausedTaskIds.has(actionsTask.id)}
        pauseAvailable={pauseSupport === "supported" && !!actionsTask && !isTaskDone(actionsTask.status) && (pausedTaskIds.has(actionsTask.id) || (actionsTask.status === "open" && actionsTask.publish_state === "live" && actionsTask.screening === "clean"))}
        resumeWillPublish={!!actionsTask && actionsTask.publish_state === "live" && actionsTask.screening === "clean"}
        pauseUnavailableMessage={pauseSupport === "loading" ? "בודקים את מצב הפרסום..." : pauseSupport === "error" ? "לא הצלחנו לבדוק את מצב הפרסום" : pauseSupport === "unsupported" ? "האפשרות עדיין לא זמינה" : "אפשר להשהות מטלה פתוחה ומפורסמת"}
        editable={!!actionsTask && !isTaskDone(actionsTask.status)} busy={actionBusy} />
      <PageHeader
        variant="figma"
        centerTitle
        title="האיזור שלי"
        titleIsPageHeading
        action={
          <Button size="sm" className="rounded-full bg-card text-foreground font-medium border border-border" asChild>
<Link to="/tasks">מטלות זמינות</Link>
</Button>
        }
      />

      {roleToAdd && activeRole && (
        <AddRoleDialog current={activeRole} target={roleToAdd} onCancel={() => setRoleToAdd(null)} onDone={() => setRoleToAdd(null)} />
      )}

      <div className="max-w-3xl mx-auto pt-3.5 pb-6 px-4 relative z-10 flex flex-col gap-6">
        <PendingRatingsCard />
        {/* Identity as drawn: avatar and greeting centred, the publish / perform
            switch, the one orange call to action, then a thin rule. */}
        <section className="flex flex-col items-center text-center">
          <AvatarPicker userId={user.id} currentAvatarUrl={avatarUrl} onAvatarChange={setAvatarUrl} />
          <p className="mt-2 text-[22px] font-semibold leading-6 text-foreground">שלום {form.first_name || name} 👋</p>
          <p className="mt-1 text-[13px] leading-[18px] text-[#565658]/65">כאן אפשר לנהל את המטלות והפעילות שלך</p>
          <div role="group" aria-label="מצב עבודה" className="mt-[22px] grid h-11 w-[259px] grid-cols-2 rounded-full border border-[#E3E3E3] bg-[#F3F2F1] p-[3px]">
            {([
              { role: "tasker" as const, label: "פרסום מטלות", Icon: Note },
              { role: "bee" as const, label: "ביצוע מטלות", Icon: Briefcase },
            ]).map(({ role, label, Icon }) => {
              const on = activeRole === role;
              return (
                <button
                  key={role}
                  type="button"
                  aria-pressed={on}
                  disabled={switching}
                  onClick={() => {
                    if (on) return;
                    if (roles.includes(role)) void switchTo(role);
                    else setRoleToAdd(role);
                  }}
                  className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? "bg-card font-medium text-[#242129] shadow-card" : "text-[#85838C]"}`}
                >
                  <Icon size={18} aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </div>
          {isTasker && (
            <Button className="mt-3.5 h-12 w-full max-w-[328px] rounded-full bg-primary text-sm text-primary-foreground font-medium hover:bg-primary/90 gap-2 sm:max-w-none [&_svg]:size-[18px]" asChild>
              <Link to="/create-task">פרסום מטלה חדשה<Plus size={18} aria-hidden="true" /></Link>
            </Button>
          )}
          <hr className="mt-6 w-full border-t-[0.8px] border-[#E9E9EB]" />
        </section>

        {isBeeMode && showPerformance && performanceSection}

        {(isTasker || taskerStats.total > 0 || taskerStatsError) && (
          <>
            {!isBeeMode && (
              <section aria-labelledby="overview-heading" className="flex flex-col gap-3">
                <h2 id="overview-heading" className="text-lg font-semibold leading-6 text-foreground">במבט מהיר</h2>
                <div className="grid grid-cols-2 gap-2 rounded-[10px] border-[1.2px] border-[#E6E6E8] bg-card p-3.5 shadow-card">
                  <StatCard icon={ClipboardText} iconColor="text-[#5586C6]" label="סה״כ מטלות" value={loadingData ? "…" : taskerStatsError ? "-" : taskerStats.total} to="/my-tasks?tab=published" />
                  <StatCard icon={Clock} iconColor="text-[#4C996E]" label="מטלות פתוחות" value={loadingData ? "…" : taskerStatsError ? "-" : taskerStats.open} to="/my-tasks?tab=published" />
                  <StatCard icon={Users} iconColor="text-[#8874BA]" label="נרשמים" value={loadingData ? "…" : taskerStatsError ? "-" : taskerStats.totalApplicants} to="/my-tasks?tab=published" />
                  <StatCard icon={CheckCircle} iconColor="text-[#E88058]" label="מטלות שהושלמו" value={loadingData ? "…" : taskerStatsError ? "-" : taskerStats.completed} to="/my-tasks?tab=published" />
                </div>
                {taskerStatsError && <p role="alert" className="text-sm text-destructive">נתוני המטלות לא נטענו. יש לרענן ולנסות שוב.</p>}
              </section>
            )}

            <section aria-labelledby="published-heading" className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 id="published-heading" className="text-lg font-semibold leading-6 text-foreground">המטלות שפרסמתי</h2>
              <Link to="/my-tasks?tab=published" className="flex items-center gap-2 text-xs font-medium leading-4 text-primary">לכל המטלות<ArrowLeft size={16} aria-hidden="true" /></Link>
            </div>
            {loadingData ? (
              <p className="py-4 text-center text-muted-foreground">טוען...</p>
            ) : myTasks.length === 0 ? (
              <div className="rounded-2xl bg-card p-6 text-center shadow-card">
                <p className="mb-3 text-muted-foreground">עדיין לא פרסמת מטלות</p>
                <Button className="rounded-full bg-primary text-primary-foreground hover:bg-primary/90 font-semibold" asChild>
                  <Link to="/create-task">פרסם מטלה</Link>
                </Button>
              </div>
            ) : (() => {
              /* The design shows the latest published task only; the rest are behind "לכל המטלות". */
              const task = myTasks[0];
              const published = !isTaskDone(task.status) && task.publish_state === "live" && task.screening === "clean" && !pausedTaskIds.has(task.id);
              return (
                <article className="rounded-[10px] border-[1.2px] border-[#E6E6E8] bg-card p-3.5 shadow-card">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[13px] leading-[18px] text-[#565658]/65">המטלה שלי</p>
                    <Badge variant="outline" className={`h-[25px] rounded-[15px] px-2.5 py-1 text-xs font-normal leading-4 ${published ? "border-[#1A8A1E] bg-[#E2F7DF] text-[#1A8A1E]/85" : "border-border bg-muted text-muted-foreground"}`}>{published && task.status === "open" && pauseSupport !== "error" ? publishStateLabel.live : taskVisibilityLabel(task.status, task.publish_state, task.screening, pauseSupport === "error" ? null : pausedTaskIds.has(task.id))}</Badge>
                  </div>
                  <Link to={`/task/${task.id}`} className="mt-3.5 block rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <h3 className="text-xl font-semibold leading-[22px] text-foreground">{task.name}</h3>
                    <p className="mt-1 text-[13px] leading-[18px] text-[#565658]/65">{task.short_desc}</p>
                  </Link>
                  <dl className="mt-6 flex items-center justify-between px-2.5">
                    {[
                      { Icon: Coins, label: "תקציב", value: tightCurrency(task.payment) },
                      { Icon: Eye, label: "צפיות", value: String(task.views_count) },
                      { Icon: Users, label: "נרשמו", value: String(task.applications.length) },
                    ].map(({ Icon, label, value }, index) => (
                      <Fragment key={label}>
                        {index > 0 && <div role="presentation" className="h-[46px] w-px bg-[#E9E9EB]" />}
                        <div className="flex flex-col items-start gap-2">
                          <span className="grid size-[22px] place-items-center rounded-full bg-[#655FB6]/25 text-[#655FB6]"><Icon size={12} aria-hidden="true" /></span>
                          <div className="flex items-baseline gap-1"><dt className="order-2 text-xs leading-[15px] text-[#62636B]/80">{label}</dt><dd className="text-sm font-medium leading-5 text-foreground tabular-nums">{value}</dd></div>
                        </div>
                      </Fragment>
                    ))}
                  </dl>
                  <hr className="my-6 border-t-[0.8px] border-[#E9E9EB]" />
                  <div className="flex items-center justify-between">
                    <button type="button" onClick={() => { setActionsTask(task); void refreshPauseState(myTasks.map((item) => item.id)); }} aria-label="עוד אפשרויות" className="relative grid size-7 place-items-center rounded-full text-foreground after:absolute after:-inset-2 after:content-[''] hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><DotsThreeVertical size={24} aria-hidden="true" /></button>
                    <Link to={`/task/${task.id}`} className="flex items-center gap-2 text-sm font-medium leading-4 text-primary/80">לפרטי המטלה<ArrowLeft size={18} aria-hidden="true" /></Link>
                  </div>
                </article>
              );
            })()}
            </section>
          </>
        )}

        {showPerformance && (
          <>
            {!isBeeMode && performanceSection}

            <div className="flex flex-col gap-3.5 rounded-[10px] border-[1.2px] border-[#E6E6E8] bg-card p-3.5 shadow-card">
              <h2 className="text-[15px] font-semibold leading-6 text-foreground">המטלות שלי</h2>
              <nav aria-label="המטלות שלי" className="flex flex-col gap-2">
                {[
                  { to: "/my-tasks?tab=applications", label: "מועמדויות" },
                  { to: "/my-tasks?tab=published", label: "מטלות פתוחות" },
                  { to: ROUTES.myCompletedTasks, label: "מטלות שביצעתי" },
                  { to: "/tasks", label: "חיפוש מטלות", filled: true },
                ].map((row) => (
                  <Link key={row.label} to={row.to} className={`flex h-9 items-center justify-between rounded-[4px] border px-2.5 text-xs leading-6 text-foreground transition-colors hover:bg-[#F0EFF5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${row.filled ? "border-transparent bg-[#F0EFF5]" : "border-[#F0EFF5]"}`}>
                    <span>{row.label}</span>
                    <CaretLeft size={14} aria-hidden="true" />
                  </Link>
                ))}
              </nav>
            </div>
          </>
        )}

        <Card className="rounded-[10px] border-[1.2px] border-[#E6E6E8] shadow-card">
          <div className="flex items-center gap-2.5 p-3.5">
            <ChatCircle size={20} className="shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h2 className="text-[15px] font-semibold leading-6 text-foreground">הביקורות שקיבלת</h2>
              <p className="mt-0.5 max-w-[190px] text-xs leading-[18px] [text-wrap:wrap] text-[#565658]/65 sm:max-w-none">חוות דעת של משתמשים שעבדו איתך ושיתפו את החוויה שלהם</p>
            </div>
            <Button type="button" variant="outline" size="sm" aria-expanded={showAllRatings} onClick={() => setShowAllRatings((v) => !v)} className="h-9 min-w-[98px] shrink-0 rounded-full border-[#62636B]/25 bg-card px-3.5 text-xs font-medium text-[#62636B]/80 hover:bg-muted">
              לכל הביקורות
            </Button>
          </div>
          {(showAllRatings || receivedReviewsError) && (
          <CardContent className="pt-0">
            {loadingData ? <p className="text-sm text-muted-foreground">טוענים ביקורות...</p> : receivedReviewsError ? (
              <p role="alert" className="text-sm text-destructive">לא הצלחנו לטעון את הביקורות. יש לרענן ולנסות שוב.</p>
            ) : receivedReviews.length === 0 ? (
              <p className="text-sm text-muted-foreground">עדיין אין ביקורות שאושרו.</p>
            ) : (
              <>
              <div className="mb-4 space-y-1" aria-label="התפלגות הדירוגים שקיבלתי">
                {[5, 4, 3, 2, 1].map((stars) => {
                  const count = receivedReviews.filter((review) => review.rating === stars).length;
                  return <div key={stars} className="flex items-center gap-2 text-xs text-muted-foreground"><span className="w-3">{stars}</span><Star size={12} className="fill-yellow-400 text-yellow-500" aria-hidden="true" /><div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-yellow-400" style={{ width: `${count / receivedReviews.length * 100}%` }} /></div><span className="w-5 text-end tabular-nums">{count}</span></div>;
                })}
              </div>
              <div className="mb-4 flex flex-wrap gap-3 text-sm">
                <label>מיון <select value={receivedSort} onChange={(event) => setReceivedSort(event.target.value)} className="rounded-lg border border-border bg-background px-2 py-1"><option value="newest">החדשות ביותר</option><option value="highest">הגבוהות ביותר</option><option value="lowest">הנמוכות ביותר</option></select></label>
                <label>סינון <select value={receivedFilter} onChange={(event) => setReceivedFilter(event.target.value)} className="rounded-lg border border-border bg-background px-2 py-1"><option value="all">כל הדירוגים</option>{[5, 4, 3, 2, 1].map((stars) => <option key={stars} value={stars}>{stars} כוכבים</option>)}</select></label>
              </div>
              <ul className="space-y-3">
                {[...receivedReviews].filter((review) => receivedFilter === "all" || review.rating === Number(receivedFilter)).sort((a, b) => receivedSort === "highest" ? b.rating - a.rating : receivedSort === "lowest" ? a.rating - b.rating : new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).map((review) => (
                  <li key={review.id} className="rounded-2xl bg-muted/50 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-amber-500" aria-label={`${review.rating} מתוך 5 כוכבים`}>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</span>
                      <time className="text-xs text-muted-foreground" dateTime={review.created_at}>{formatDate(review.created_at)}</time>
                    </div>
                    {review.body && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-foreground">{review.body}</p>}
                    <ReviewTags tags={review.tags} />
                    <ReviewResponseEditor key={`${review.id}:${receivedResponses.find((response) => response.review_id === review.id)?.body ?? ""}`} reviewId={review.id} response={receivedResponses.find((response) => response.review_id === review.id)} onSaved={() => void loadReceivedReviews()} />
                  </li>
                ))}
              </ul>
              </>
            )}
          </CardContent>
          )}
        </Card>

        {!isAdmin && <DeleteAccountCard />}
        {/* The design ends here; the rest opens from "אפשרויות נוספות". */}
        <Button type="button" variant="outline" aria-expanded={showMore} onClick={() => setShowMore((v) => !v)} className="h-12 w-full rounded-full border-[1.2px] border-[#E6E6E8] bg-card text-sm font-medium text-foreground">
          {showMore ? "הסתרת אפשרויות נוספות" : "אפשרויות נוספות"}
        </Button>
        {showMore && <>
        <Card className="border-border overflow-hidden shadow-card">
          <div className="flex justify-end px-4 pt-4">
            {!editing ? (
              <Button size="sm" variant="outline" onClick={() => setEditing(true)} className="rounded-full font-medium px-3">
                <Edit3 className="w-4 h-4 ml-1" /> עריכה
              </Button>
            ) : (
              <div className="flex gap-2">
                <Button size="sm" onClick={handleSave} disabled={saving} className="rounded-full font-medium">
                  <Save className="w-4 h-4 ml-1" /> {saving ? "שומר..." : "שמור"}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setEditing(false)} className="rounded-full" aria-label="ביטול עריכה">
                  <X className="w-4 h-4" />
                </Button>
              </div>
            )}
          </div>

          <CardContent className="pt-3 pb-5">

            {editing ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="profile-first-name" className="text-xs text-muted-foreground">שם פרטי</Label>
                  <Input id="profile-first-name" autoComplete="given-name" value={form.first_name} onChange={e => setForm(p => ({ ...p, first_name: e.target.value }))} />
                </div>
                <div>
                  <Label htmlFor="profile-last-name" className="text-xs text-muted-foreground">שם משפחה</Label>
                  <Input id="profile-last-name" autoComplete="family-name" value={form.last_name} onChange={e => setForm(p => ({ ...p, last_name: e.target.value }))} />
                </div>
                <p className="col-span-2 text-xs text-muted-foreground">לתיקון תאריך הלידה אפשר לפנות לתמיכה.</p>
                <div className="col-span-2">
                  <Label id="profile-gender-label" className="text-xs text-muted-foreground">מין</Label>
                  {/* Drives how every email and notification addresses this
                      person. "מעדיפ/ה לא לציין" reads in the plural. */}
                  <div role="radiogroup" aria-labelledby="profile-gender-label" className="mt-1 grid grid-cols-3 gap-2">
                    {GENDER_OPTIONS.map((option) => (
                      <button
                        key={option}
                        type="button"
                        role="radio"
                        aria-checked={form.gender === option}
                        onClick={() => setForm(p => ({ ...p, gender: option }))}
                        className={`h-10 rounded-xl border-2 px-2 text-sm font-bold transition-colors ${
                          form.gender === option
                            ? "border-primary bg-primary/10 text-foreground"
                            : "border-border bg-background text-muted-foreground hover:border-primary/40"
                        }`}
                      >
                        {GENDER_LABEL[option]}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <Label htmlFor="profile-phone" className="text-xs text-muted-foreground">טלפון</Label>
                  <Input id="profile-phone" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={e => setForm(p => ({ ...p, phone: e.target.value }))} dir="ltr" />
                </div>
                <div className="col-span-2">
                  <Label htmlFor="profile-address" className="text-xs text-muted-foreground">כתובת</Label>
                  <Input id="profile-address" autoComplete="street-address" value={form.address} onChange={e => setForm(p => ({ ...p, address: e.target.value }))} onBlur={handleAddressBlur} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void handleAddressBlur(); } }} />
                  {addressLoading && <p className="mt-1 text-xs text-muted-foreground">מאתר את הכתובת...</p>}
                  <div className="mt-3">
                    <GoogleMapPicker
                      lat={addressPosition?.lat ?? null}
                      lng={addressPosition?.lng ?? null}
                      onLocationSelect={(lat, lng) => setAddressPosition({ lat, lng })}
                      onAddressFound={(address) => setForm((current) => ({ ...current, address }))}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 text-sm">
                {form.age && <div><span className="text-muted-foreground">גיל:</span> <span className="font-semibold">{form.age}</span></div>}
                {form.phone && <div><span className="text-muted-foreground">טלפון:</span> <span className="font-semibold" dir="ltr">{form.phone}</span></div>}
                {form.address && <div className="col-span-2"><span className="text-muted-foreground">כתובת:</span> <span className="font-semibold">{form.address}</span></div>}
                <div className="col-span-2"><span className="text-muted-foreground">אימייל:</span> <span className="font-semibold" dir="ltr">{user.email}</span></div>
              </div>
            )}
          </CardContent>
        </Card>

        {isBee && (
          <Card className="overflow-hidden border-border shadow-card">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base font-bold">
                <Mail className="h-5 w-5 text-primary-ink" />
                עדכונים להורה
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                מוסיפים את המייל של ההורה, והוא/היא יקבלו עדכון בכל התחברות שלך. ההורה לא צריך/ה
                להירשם או לפתוח חשבון. אפשר עד 3 כתובות, ולהסיר בכל רגע.
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              {/* Someone holding your share link asked to be added. Nothing was
                  sent to them and nothing will be until you say so. */}
              {parentRequests.length > 0 && (
                <ul className="space-y-2">
                  {parentRequests.map((request) => (
                    <li
                      key={request.id}
                      className="rounded-xl border-2 border-primary/40 bg-primary/5 px-3 py-2 space-y-2"
                    >
                      <div>
                        <p className="text-sm font-bold text-foreground">בקשה לקבל עדכונים</p>
                        <p dir="ltr" className="truncate text-sm text-muted-foreground">
                          {request.email}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          disabled={decidingRequest === request.id}
                          onClick={() => void decideParentRequest(request, true)}
                          className="rounded-full font-bold"
                        >
                          אישור
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={decidingRequest === request.id}
                          onClick={() => void decideParentRequest(request, false)}
                          className="rounded-full font-bold text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          דחייה
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {parentContacts.length > 0 && (
                <ul className="space-y-2">
                  {parentContacts.map((contact) => (
                    <li
                      key={contact.id}
                      className="rounded-xl border border-border bg-muted/50 px-3 py-2 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span dir="ltr" className="truncate text-sm font-semibold">{contact.email}</span>
                      </div>
                      <ParentShareLink viewToken={contact.view_token} />
                    </li>
                  ))}
                </ul>
              )}

              {parentContacts.length < 3 ? (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    id="new-parent-email"
                    type="email"
                    dir="ltr"
                    value={newParentEmail}
                    onChange={(e) => setNewParentEmail(e.target.value)}
                    placeholder="parent@example.com"
                    className="h-11 rounded-xl"
                  />
                  <Button
                    type="button"
                    disabled={savingParentContact || !newParentEmail.trim()}
                    onClick={() => void addParentContact()}
                    className="min-h-11 shrink-0 rounded-xl font-bold"
                  >
                    <Mail className="h-4 w-4" />
                    {savingParentContact ? "שומר..." : "הוספת הורה"}
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  הגעת למקסימום של 3 כתובות. כדי להוסיף אחרת, צריך להסיר אחת קודם.
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {reviewHistory.length > 0 && (
          <Card className="border-border shadow-card">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base font-bold">
                <Star className="h-5 w-5 fill-yellow-400 text-yellow-500" />
                הדירוגים שנתתי
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {reviewHistory.map((review) => (
                <div key={review.id} className="rounded-2xl bg-muted/50 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-bold">{review.task_name}</span>
                    <span className="text-amber-500" aria-label={`${review.rating} מתוך 5 כוכבים`}>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</span>
                  </div>
                  {review.body && <p className="mt-1 text-sm text-muted-foreground">{review.body}</p>}
                  <p className="mt-1 text-xs text-muted-foreground">{review.status === "pending" ? (review.screening === "pending_ai" ? "נבדקת אוטומטית" : "ממתינה לבדיקה של אדם") : review.status === "rejected" ? "לא אושר" : review.published_at ? "פורסם" : "אושר וממתין לפרסום הדדי"}</p>
                  {review.status === "rejected" && review.rejection_reason && <p className="mt-1 text-sm text-muted-foreground">סיבת ההחלטה: {review.rejection_reason}</p>}
                  {review.status === "rejected" && <ReviewAppeal reviewId={review.id} />}
                  {!review.published_at && <Button type="button" variant="outline" size="sm" className="mt-2 rounded-full" onClick={() => setEditingReview(review)}>עריכת הדירוג</Button>}
                </div>
              ))}
            </CardContent>
          </Card>
        )}
        {editingReview && <ReviewDialog open onClose={() => setEditingReview(null)} onSubmitted={() => void loadReviewHistory()}
          taskId={editingReview.task_id} taskName={editingReview.task_name} revieweeId="" revieweeName=""
          initialReview={{ id: editingReview.id, rating: editingReview.rating, body: editingReview.body, tags: editingReview.tags }} />}
        <ReviewReportsPanel />
        <PasswordCard />
        </>}
      </div>
    </div>
  );
};

function StatCard({ icon: Icon, iconColor, label, value, suffix, to }: { icon: PhosphorIcon; iconColor?: string; label: string; value: string | number; suffix?: string; to?: string }) {
  /* Tile as drawn on "האיזור שלי": soft lilac-grey tile, label at the start and a
     thin line icon at the end, the number large underneath. */
  const card = (
    <div className={`h-full min-h-[73px] rounded-[8px] bg-[#F0EFF5] px-3.5 py-2.5 text-start ${to ? "transition-colors hover:bg-muted" : ""}`}>
      <div className="flex items-center justify-between gap-2 text-xs leading-none text-[#63636B]">
        <span>{label}</span>
        <Icon size={20} className={iconColor} aria-hidden="true" />
      </div>
      <p className="mt-2.5 flex items-baseline gap-2 text-xl font-semibold leading-[23px] text-foreground tabular-nums">
        {value}
        {suffix && <span className="text-xs font-normal leading-none text-[#63636B]">{suffix}</span>}
      </p>
    </div>
  );

  // A number the person cannot act on is a dead end; where the figure has a
  // page behind it, the tile is the way in.
  return to ? (
    <Link to={to} className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {card}
    </Link>
  ) : (
    card
  );
}

export default Profile;
