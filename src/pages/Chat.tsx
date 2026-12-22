import { CompletionPayment, validPayment } from "@/components/CompletionPayment";
import { isTaskClosed } from "@/lib/taskStatus";
import { completeTask as completeTaskAction } from "@/lib/taskActions";
import { useState, useRef, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
import { ArrowRight, Camera, Check, Mic, Phone, MoreVertical, Star } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import ChatComposer, { type OutgoingMessage } from "@/components/chat/ChatComposer";
import VoiceNoteBubble from "@/components/chat/VoiceNoteBubble";
import ReviewDialog from "@/components/reviews/ReviewDialog";
import { thumbHashToUrl } from "@/lib/thumbhash";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useViewportHeight } from "@/hooks/useViewportHeight";
import { logUserActivity } from "@/lib/activityLog";
import { toast } from "sonner";
import { reviewWindowOpen } from "@/lib/reviewWindow";
import { useNotifications } from "@/hooks/useNotifications";
import { fetchAllPages } from "@/lib/fetchAllPages";
import { ROUTES } from "@/lib/routes";

const MEDIA_BUCKET = "chat-media";
/** Signed URLs are re-minted on every visit, so an hour is plenty. */
const SIGNED_URL_TTL_SECONDS = 60 * 60;

interface Conversation {
  id: string;
  participant_1: string;
  participant_2: string;
  task_id: string | null;
  taskCreatorId: string | null;
  otherId: string;
  otherPhone: string | null;
  otherName: string;
  taskName: string;
  lastMessage: string;
  lastTime: string;
  unread: number;
}

interface Message {
  id: string;
  sender_id: string;
  content: string;
  created_at: string;
  attachment_path: string | null;
  attachment_type: "image" | "audio" | null;
  attachment_duration: number | null;
  attachment_thumbhash?: string | null;
  screening?: "unchecked" | "clean" | "flagged" | "removed" | string;
}

/** A finished task whose other side this user has not rated yet. */
interface ReviewTarget {
  taskId: string;
  taskName: string;
  revieweeId: string;
  revieweeName: string;
}

/** What a conversation row shows when the last message was a photo or a voice note. */
const previewOf = (message: { content: string; attachment_type: string | null; screening: string }) => {
  if (message.screening === "unchecked") return "ההודעה בבדיקה";
  if (message.screening === "flagged") return "ממתינה לבדיקת הצוות";
  if (message.screening === "removed") return "ההודעה לא נמסרה";
  if (message.content) return message.content;
  if (message.attachment_type === "image") return "📷 תמונה";
  if (message.attachment_type === "audio") return "🎤 הודעה קולית";
  return "";
};

const Chat = () => {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedConversation = searchParams.get("conversation");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeChat, setActiveChat] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [showSidebar, setShowSidebar] = useState(true);
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [toRate, setToRate] = useState<ReviewTarget[]>([]);
  const [reviewTarget, setReviewTarget] = useState<ReviewTarget | null>(null);
  const [paidEach, setPaidEach] = useState("");
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [completing, setCompleting] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // The chat is the one screen that must fit the device exactly instead of
  // scrolling as a document — see the hook for what `100vh` gets wrong here.
  useViewportHeight();
  const { markConversationNotificationsRead } = useNotifications();

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    let loadVersion = 0;
    let requestedHandled = false;
    const fetchConversations = async () => {
      const version = ++loadVersion;
      const { data, error } = await supabase
        .from("conversations")
        .select("id, participant_1, participant_2, task_id")
        .or(`participant_1.eq.${user.id},participant_2.eq.${user.id}`)
        .order("updated_at", { ascending: false });

      if (error) {
        toast.error("לא הצלחנו לטעון את השיחות");
        return;
      }
      if (!data) return;

      // Keep URLs bounded while combining repeated task and profile lookups.
      const taskIds = [...new Set(data.flatMap((conversation) => conversation.task_id ? [conversation.task_id] : []))];
      const otherIds = [...new Set(data.map((conversation) =>
        conversation.participant_1 === user.id ? conversation.participant_2 : conversation.participant_1))];
      const batches = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / 100) }, (_, index) => ids.slice(index * 100, (index + 1) * 100));
      const [reviewsResult, taskPages, profilePages] = await Promise.all([
        supabase.from("reviews").select("task_id, reviewee_id").eq("reviewer_id", user.id),
        Promise.all(batches(taskIds).map((ids) => fetchAllPages((from, to) => supabase.from("tasks")
          .select("id, name, status, archived_at, creator_id, review_window_started_at")
          .in("id", ids).order("id").range(from, to)))),
        Promise.all(batches(otherIds).map((ids) => fetchAllPages((from, to) => supabase.from("profiles")
          .select("user_id, first_name, last_name, phone").in("user_id", ids).order("user_id").range(from, to)))),
      ]);
      if (taskPages.some((page) => page.error)) toast.error("לא הצלחנו לבדוק את מצב המשימה של השיחה");
      const taskById = new Map(taskPages.flatMap((page) => page.data).map((task) => [task.id, task]));
      const profileById = new Map(profilePages.flatMap((page) => page.data).map((profile) => [profile.user_id, profile]));
      const reviewed = new Set((reviewsResult.data ?? []).map((review) => `${review.task_id}:${review.reviewee_id}`));

      const results = await Promise.all(data.map(async (c): Promise<{ conversation?: Conversation; rating?: ReviewTarget } | null> => {
        const otherId = c.participant_1 === user.id ? c.participant_2 : c.participant_1;
        let taskName = "";
        let taskCreatorId: string | null = null;
        let completed = false;
        if (c.task_id) {
          const task = taskById.get(c.task_id);
          if (!task || task.status === "cancelled" || task.archived_at) return null;
          // A finished task closes its chat, but the other side still waits to be rated.
          if (task.status === "completed") {
            if (reviewed.has(`${c.task_id}:${otherId}`) || !reviewWindowOpen(task.review_window_started_at)) return null;
            completed = true;
          }
          taskName = task.name;
          taskCreatorId = task.creator_id;
        }

        const profile = profileById.get(otherId);
        const otherName = profile ? `${profile.first_name} ${profile.last_name}`.trim() : "משתמש";

        if (completed && c.task_id) {
          return { rating: { taskId: c.task_id, taskName, revieweeId: otherId, revieweeName: otherName } };
        }

        const [lastMessageResult, unreadResult] = await Promise.all([
          supabase.from("messages").select("content, created_at, attachment_type, screening")
            .or(`sender_id.eq.${user.id},screening.eq.clean`)
            .eq("conversation_id", c.id).order("created_at", { ascending: false }).limit(1),
          supabase.from("messages").select("id", { count: "exact", head: true })
            .eq("screening", "clean").eq("conversation_id", c.id).eq("read", false).neq("sender_id", user.id),
        ]);
        const lastMsg = lastMessageResult.data;
        const count = unreadResult.count;

        return { conversation: {
          id: c.id,
          participant_1: c.participant_1,
          participant_2: c.participant_2,
          task_id: c.task_id,
          taskCreatorId,
          otherId,
          otherPhone: profile?.phone ?? null,
          otherName,
          taskName,
          lastMessage: lastMsg?.[0] ? previewOf(lastMsg[0]) : "",
          lastTime: lastMsg?.[0]?.created_at
            ? new Date(lastMsg[0].created_at).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })
            : "",
          unread: count || 0,
        } };
      }));
      const convs = results.flatMap((result) => result?.conversation ? [result.conversation] : []);
      const pendingRatings = results.flatMap((result) => result?.rating ? [result.rating] : []);
      if (cancelled || version !== loadVersion) return;
      setConversations(convs);
      setToRate(pendingRatings);
      if (!requestedHandled && requestedConversation && convs.some((conversation) => conversation.id === requestedConversation)) {
        setActiveChat(requestedConversation);
        setShowSidebar(false);
      } else {
        const fallback = !requestedHandled && !requestedConversation ? convs[0]?.id ?? null : null;
        setActiveChat((current) => convs.some((conversation) => conversation.id === current) ? current : fallback);
      }
      requestedHandled = true;
    };
    void fetchConversations();
    const channel = supabase.channel(`chat-tasks-${user.id}-${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "tasks" }, () => void fetchConversations())
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, () => void fetchConversations())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages" }, ({ new: row }) => {
        if (!row.read) void fetchConversations();
      })
      .subscribe();
    const refresh = () => { if (document.visibilityState === "visible") void fetchConversations(); };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    // Poll too: realtime can disconnect and completion must still close the chat.
    const timer = window.setInterval(refresh, 30000);
    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
      window.clearInterval(timer);
    };
  }, [requestedConversation, user]);

  useEffect(() => {
    if (!activeChat || !user) {
      setMessages([]);
      setShowSidebar(true);
      return;
    }
    let cancelled = false;
    let version = 0;
    const fetchMessages = async () => {
      const request = ++version;
      const { data, error } = await supabase
        .from("messages")
        .select("id, sender_id, content, created_at, attachment_path, attachment_type, attachment_duration, attachment_thumbhash, screening")
        .eq("conversation_id", activeChat)
        .or(`sender_id.eq.${user.id},screening.eq.clean`)
        .order("created_at", { ascending: true });
      if (cancelled || request !== version) return;
      if (error) {
        toast.error("לא הצלחנו לטעון את ההודעות. ננסה שוב.");
        return;
      }
      setMessages(data as Message[]);

      // Goes through an RPC because messages has no UPDATE policy: a direct
      // update() here matched zero rows and the badge silently came back on reload.
      await supabase.rpc("mark_conversation_messages_read", {
        p_conversation_id: activeChat,
      });

      setConversations((prev) =>
        prev.map((c) => c.id === activeChat ? { ...c, unread: 0 } : c),
      );

      markConversationNotificationsRead(activeChat);
    };
    fetchMessages();

    // Subscribe to realtime messages. Dedup by id: our own sends are appended
    // optimistically in sendMessage, so the INSERT echo for those would
    // otherwise show the same message twice.
    const channel = supabase
      .channel(`messages-${activeChat}`)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "messages",
        filter: `conversation_id=eq.${activeChat}`,
      }, (payload) => {
        if (cancelled) return;
        const incoming = payload.new as Message;
        if (incoming.sender_id !== user.id) {
          if (incoming.screening === "clean") void fetchMessages();
          return;
        }
        setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
      })
      // For the recipient the first visible event is usually UPDATE, not INSERT.
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "messages",
        filter: `conversation_id=eq.${activeChat}`,
      }, (payload) => {
        if (cancelled) return;
        if (!payload.new.read) void fetchMessages();
      })
      .subscribe();
    // Recover missed approvals when a realtime connection drops.
    const screenTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchMessages();
    }, 20000);

    // Realtime delivery isn't guaranteed once the socket drops — a locked
    // phone or backgrounded tab misses INSERT events with no replay. Refetch
    // on return so anything sent during that gap still shows up.
    const handleVisibility = () => {
      if (document.visibilityState === "visible") fetchMessages();
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
      window.clearInterval(screenTimer);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [activeChat, markConversationNotificationsRead, user]);

  // Attachments live in a private bucket, so each one needs a signed URL. They
  // are minted in one batch per render pass rather than one request per bubble.
  useEffect(() => {
    const missing = messages
      .map((message) => message.attachment_path)
      .filter((path): path is string => Boolean(path) && !mediaUrls[path as string]);

    if (missing.length === 0) return;

    let cancelled = false;
    supabase.storage
      .from(MEDIA_BUCKET)
      .createSignedUrls(missing, SIGNED_URL_TTL_SECONDS)
      .then(({ data }) => {
        if (cancelled || !data) return;
        setMediaUrls((prev) => {
          const next = { ...prev };
          for (const entry of data) {
            if (entry.path && entry.signedUrl) next[entry.path] = entry.signedUrl;
          }
          return next;
        });
      });

    return () => { cancelled = true; };
  }, [messages, mediaUrls]);

  const sendMessage = async ({ text, file, kind, duration }: OutgoingMessage) => {
    if (!user || !activeChat) return;

    const conversation = conversations.find((item) => item.id === activeChat);
    if (!conversation) throw new Error("השיחה נסגרה");
    if (conversation.task_id) {
      const { data: task, error } = await supabase.from("tasks")
        .select("status, archived_at").eq("id", conversation.task_id).maybeSingle();
      if (error) throw error;
      if (!task || isTaskClosed(task)) {
        setConversations((current) => current.filter((item) => item.id !== activeChat));
        setActiveChat(null);
        setShowSidebar(true);
        throw new Error("המשימה הסתיימה והשיחה נסגרה");
      }
    }

    let attachmentPath: string | null = null;
    if (file && kind) {
      const ALLOWED_IMAGE = ["image/jpeg", "image/png", "image/gif", "image/webp"];
      const ALLOWED_AUDIO = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg"];
      const allowed = kind === "image" ? ALLOWED_IMAGE : ALLOWED_AUDIO;
      if (!allowed.includes(file.type)) {
        throw new Error("סוג קובץ לא נתמך");
      }
      // The conversation id is the first path segment — that is what the storage
      // policy checks to decide who may read the file.
      const extension = file.type.split("/")[1];
      const path = `${activeChat}/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from(MEDIA_BUCKET)
        .upload(path, file, { contentType: file.type || undefined });
      if (uploadError) throw uploadError;
      attachmentPath = path;
    }

    const { data, error } = await supabase
      .from("messages")
      .insert({
        conversation_id: activeChat,
        sender_id: user.id,
        content: text,
        attachment_path: attachmentPath,
        attachment_type: attachmentPath ? kind ?? null : null,
        attachment_duration: kind === "audio" ? duration ?? null : null,
      })
      .select()
      .single();
    if (error) throw error;

    // Show it immediately rather than waiting for the realtime echo — that
    // channel can be down (backgrounded tab, dropped socket) with no signal
    // that it's down, which is what left senders' own messages invisible.
    const sent = data as Message;
    setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
  };

  const activeConv = conversations.find((c) => c.id === activeChat);
  /** Only the publisher may close a task — see complete_task. */
  const canComplete = Boolean(activeConv?.task_id && activeConv.taskCreatorId === user?.id);

  const completeTask = async () => {
    if (!activeConv?.task_id || completing) return;
    setCompleting(true);
    const refusal = await completeTaskAction(activeConv.task_id, paidEach);
    setCompleting(false);
    if (refusal) {
      toast.error(refusal);
      return;
    }
    logUserActivity(user?.id, "task_completed", { entityType: "task", entityId: activeConv.task_id, details: { name: activeConv.taskName } });
    toast.success("המטלה סומנה כהושלמה");

    // The chat closes with the task; rating the worker is the natural next step.
    const target = { taskId: activeConv.task_id, taskName: activeConv.taskName, revieweeId: activeConv.otherId, revieweeName: activeConv.otherName };
    setConversations((current) => current.filter((item) => item.task_id !== activeConv.task_id));
    setToRate((current) => [target, ...current.filter((item) => !(item.taskId === target.taskId && item.revieweeId === target.revieweeId))]);
    setActiveChat(null);
    setShowSidebar(true);
    setReviewTarget(target);
  };

  if (!user) {
    return (
      <div className="flex h-[var(--app-height)] items-center justify-center bg-muted" dir="rtl">
        <div className="text-center">
          <p className="text-xl font-bold text-foreground mb-4">כדי לצפות בהודעות צריך להתחבר או להירשם</p>
          <Button className="gradient-honey text-primary-foreground rounded-full font-bold" asChild>
<Link to={ROUTES.auth}>התחברות או הרשמה 🐝</Link>
</Button>
        </div>
      </div>
    );
  }

  return (
    /* One screen, exactly: the height comes from the visible viewport and the
       bottom bar's strip is reserved with padding, so nothing here can push the
       message box out of sight. Everything that grows scrolls internally.
       Fixed and offset by --app-offset because iOS scrolls the document out from
       under a focused field and never scrolls it back; anchored to the visible
       viewport instead, the composer stays on screen while typing. */
    <div
      className="fixed inset-x-0 top-[var(--app-offset)] flex h-[var(--app-height)] flex-col overflow-hidden bg-muted pb-[var(--bottom-nav-height)]"
      dir="rtl"
    >
      <PageHeader title="הודעות" titleIsPageHeading className="shrink-0" />

      <div className="mx-auto flex w-full min-h-0 max-w-6xl flex-1 overflow-hidden">
        <div className={`${showSidebar ? "flex" : "hidden"} md:flex min-h-0 w-full flex-col border-l border-border bg-card md:w-72 lg:w-80`}>
          <div className="shrink-0 border-b border-border p-3">
            <Input placeholder="חפש שיחה..." className="rounded-2xl h-10 text-sm" />
          </div>
          <div className="min-h-0 flex-1 divide-y divide-border overflow-y-auto overscroll-contain">
            {toRate.length > 0 && (
              <section className="bg-primary/5 p-3 space-y-2" aria-label="מטלות שהושלמו וממתינות לדירוג">
                <p className="text-xs font-bold text-foreground">מטלות שהושלמו — ממתינות לדירוג</p>
                {toRate.map((item) => (
                  <div key={`${item.taskId}:${item.revieweeId}`} className="flex items-center gap-2 rounded-2xl bg-card p-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-foreground">{item.revieweeName}</p>
                      <p className="truncate text-xs text-muted-foreground">{item.taskName}</p>
                    </div>
                    <Button size="sm" className="rounded-full gradient-honey text-primary-foreground font-bold gap-1 shrink-0"
                      onClick={() => setReviewTarget(item)}>
                      <Star size={14} /> דרג
                    </Button>
                  </div>
                ))}
              </section>
            )}
            {conversations.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground text-sm">
                אין שיחות עדיין
              </div>
            ) : conversations.map((conv) => (
              <button
                key={conv.id}
                onClick={() => { setActiveChat(conv.id); setShowSidebar(false); }}
                className={`w-full p-4 flex items-center gap-3 text-right transition-colors ${
                  activeChat === conv.id ? "bg-primary/5" : "hover:bg-muted/50"
                }`}
              >
                <div className="w-11 h-11 rounded-full bg-muted flex items-center justify-center text-xl shrink-0">
                  👤
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-foreground text-sm">{conv.otherName}</span>
                    <span className="text-[10px] text-muted-foreground">{conv.lastTime}</span>
                  </div>
                  <p className="text-xs text-muted-foreground truncate">{conv.taskName}</p>
                  <p className="text-xs text-muted-foreground truncate mt-0.5">{conv.lastMessage}</p>
                </div>
                {conv.unread > 0 && (
                  <Badge className="gradient-honey text-primary-foreground border-none rounded-full w-5 h-5 flex items-center justify-center text-[10px] font-bold p-0 shrink-0">
                    {conv.unread}
                  </Badge>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className={`${!showSidebar ? "flex" : "hidden"} md:flex min-h-0 flex-1 flex-col bg-card`}>
          {activeConv ? (
            <>
              <div className="flex shrink-0 items-center gap-3 border-b border-border p-2.5 sm:p-3">
                <button onClick={() => setShowSidebar(true)} className="md:hidden" aria-label="חזרה לרשימת השיחות">
                  <ArrowRight size={20} className="text-foreground" />
                </button>
                <div className="w-9 h-9 rounded-full bg-muted flex items-center justify-center text-lg shrink-0">👤</div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold text-foreground text-sm">{activeConv.otherName}</p>
                  {activeConv.taskName && (
                    <p className="truncate text-[10px] text-muted-foreground">מטלה: {activeConv.taskName}</p>
                  )}
                </div>
                <div className="relative flex items-center gap-1">
                  {canComplete && (
                    <Button
                      size="sm"
                      onClick={() => { setPaidEach(""); setConfirmComplete(true); }}
                      disabled={completing}
                      className="rounded-full gradient-honey text-primary-foreground font-bold gap-1 h-8 px-3 text-xs"
                    >
                      <Check size={14} /> הושלמה
                    </Button>
                  )}
                  <Button
                    asChild={Boolean(activeConv.otherPhone)}
                    size="icon"
                    variant="ghost"
                    className="rounded-full w-8 h-8"
                    aria-label={activeConv.otherPhone ? "חיוג" : "אין מספר טלפון זמין"}
                    disabled={!activeConv.otherPhone}
                  >
                    {activeConv.otherPhone ? (
                      <a href={`tel:${activeConv.otherPhone}`} dir="ltr">
                        <Phone size={16} />
                      </a>
                    ) : (
                      <Phone size={16} />
                    )}
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="rounded-full w-8 h-8"
                    aria-label="אפשרויות נוספות"
                    aria-expanded={moreOpen}
                    onClick={() => setMoreOpen((open) => !open)}
                  >
                    <MoreVertical size={16} />
                  </Button>
                  {moreOpen && (
                    <div className="absolute end-0 top-10 z-50 min-w-44 rounded-xl border border-border bg-background p-1 shadow-lg" role="menu">
                      <Link
                        to={`/profile/${activeConv.otherId}`}
                        onClick={() => setMoreOpen(false)}
                        className="block rounded-lg px-3 py-2 text-right text-sm font-semibold hover:bg-muted"
                        role="menuitem"
                      >
                        צפייה בפרופיל
                      </Link>
                    </div>
                  )}
                </div>
              </div>

              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3 sm:p-4" style={{
                backgroundImage: `url("data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M30 0l25.98 15v30L30 60 4.02 45V15z' fill='none' stroke='%23f59e0b' stroke-width='0.3' opacity='0.05'/%3E%3C/svg%3E")`,
              }}>
                <div className="text-center">
                  <Badge variant="secondary" className="rounded-full text-[10px] font-semibold px-3">
                    השיחה נפתחה לאחר קבלה למטלה
                  </Badge>
                </div>
                {messages.map((msg) => {
                  const outgoing = msg.sender_id === user.id;
                  const mediaUrl = msg.attachment_path ? mediaUrls[msg.attachment_path] : undefined;

                  return (
                    <div key={msg.id} className={`flex ${outgoing ? "justify-start" : "justify-end"}`}>
                      <div className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-2.5 py-2 sm:px-4 sm:py-2.5 ${
                        outgoing
                          ? "gradient-honey text-primary-foreground rounded-bl-md"
                          : "bg-muted text-foreground rounded-br-md"
                      }`}>
                        {msg.attachment_type === "image" && (
                          <button
                            type="button"
                            onClick={() => mediaUrl && setLightbox(mediaUrl)}
                            className="mb-1 block w-full"
                            aria-label="הגדלת התמונה"
                          >
                            {mediaUrl ? (
                              <div
                                className="rounded-xl bg-muted bg-cover"
                                style={{ backgroundImage: thumbHashToUrl(msg.attachment_thumbhash) ? `url(${thumbHashToUrl(msg.attachment_thumbhash)})` : undefined }}
                              >
                              <img
                                src={mediaUrl}
                                alt={msg.content || "תמונה בצ׳אט"}
                                loading="lazy"
                                decoding="async"
                                width={256}
                                height={256}
                                className="aspect-square max-h-64 w-full rounded-xl object-cover"
                              />
                              </div>
                            ) : (
                              <div
                                className="flex h-32 w-48 max-w-full items-center justify-center rounded-xl bg-foreground/10 bg-cover"
                                style={{ backgroundImage: thumbHashToUrl(msg.attachment_thumbhash) ? `url(${thumbHashToUrl(msg.attachment_thumbhash)})` : undefined }}
                              >
                                <Camera size={22} className="opacity-60" aria-hidden="true" />
                              </div>
                            )}
                          </button>
                        )}

                        {msg.attachment_type === "audio" && (
                          <VoiceNoteBubble src={mediaUrl} duration={msg.attachment_duration} outgoing={outgoing} />
                        )}

                        {outgoing && msg.screening === "unchecked" && (
                          <p role="status" className="mb-1 text-xs font-bold">בבדיקה - ההודעה עדיין לא נמסרה</p>
                        )}
                        {outgoing && (msg.screening === "flagged" || msg.screening === "removed") && (
                          <p role="status" className="mb-1 text-xs font-bold opacity-80">
                            {msg.screening === "flagged" ? "ממתינה לבדיקת הצוות - ההודעה עדיין לא נמסרה" : "הצוות לא אישר את ההודעה והיא לא נמסרה"}
                          </p>
                        )}
                        {msg.content && (
                          <p className="whitespace-pre-wrap break-words text-sm">{msg.content}</p>
                        )}

                        <p className={`text-[10px] mt-1 flex items-center gap-1 ${outgoing ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
                          {msg.attachment_type === "audio" && !msg.content && (
                            <Mic size={10} aria-hidden="true" />
                          )}
                          {new Date(msg.created_at).toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" })}
                        </p>
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              <ChatComposer onSend={sendMessage} />
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-muted-foreground">
              <p>בחר שיחה כדי להתחיל</p>
            </div>
          )}
        </div>
      </div>

      <Dialog open={Boolean(lightbox)} onOpenChange={(open) => !open && setLightbox(null)}>
        <DialogContent className="max-w-[95vw] border-none bg-transparent p-0 shadow-none sm:max-w-3xl">
          {/* Radix needs a title to name the dialog; the image is the whole
              content, so the name belongs to the screen reader only. */}
          <DialogHeader className="sr-only">
            <DialogTitle>תצוגה מוגדלת של התמונה</DialogTitle>
          </DialogHeader>
          {lightbox && (
            <img src={lightbox} alt="תמונה בצ׳אט" className="max-h-[85dvh] w-full rounded-xl object-contain" />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmComplete} onOpenChange={setConfirmComplete}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>לסמן את &ldquo;{activeConv?.taskName}&rdquo; כהושלמה?</AlertDialogTitle>
            <AlertDialogDescription>
              הצ׳אט ייסגר ואפשר יהיה לדרג אחד את השני.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <CompletionPayment value={paidEach} onChange={setPaidEach} />
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel>ביטול</AlertDialogCancel>
            <AlertDialogAction disabled={!validPayment(paidEach)} onClick={() => { setConfirmComplete(false); void completeTask(); }}>
              כן, המטלה הושלמה
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {reviewTarget && (
        <ReviewDialog
          open
          onClose={() => setReviewTarget(null)}
          onSubmitted={() => setToRate((current) => current.filter((item) =>
            !(item.taskId === reviewTarget.taskId && item.revieweeId === reviewTarget.revieweeId)))}
          taskId={reviewTarget.taskId}
          taskName={reviewTarget.taskName}
          revieweeId={reviewTarget.revieweeId}
          revieweeName={reviewTarget.revieweeName}
        />
      )}
    </div>
  );
};

export default Chat;
