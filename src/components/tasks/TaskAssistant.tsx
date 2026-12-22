import { useEffect, useRef, useState } from "react";
import { type AssistantFields } from "@/lib/taskForm";
import { addDays, format } from "date-fns";
import { Send, Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { categories } from "@/lib/categories";
import { formatNis } from "@/lib/format";
import { toast } from "sonner";
import idleBee from "@/assets/assistant/bee-idle.webp";
import figmaBee from "@/assets/assistant/figma-bee.png";
import thinkingBee from "@/assets/assistant/bee-thinking.webp";
import "./TaskAssistantBee.css";
import AssistantLocation, { type ConfirmedTaskLocation } from "./AssistantLocation";

export type MissingField = "category" | "taskName" | "shortDesc" | "payment" | "location" | "date" | "time";

interface Message { role: "user" | "assistant"; text: string; }

/** The server decides what is missing; asking about it is worded here, never by the model. */
const questionFor: Record<MissingField, string> = {
  category: "לאיזה תחום המטלה שייכת?",
  taskName: "מה בדיוק צריך לעשות?",
  shortDesc: "מה בדיוק צריך לעשות?",
  payment: "מה התקציב למטלה? אפשר לציין סכום כולל או מחיר לשעה.",
  location: "באיזו כתובת או עיר?",
  date: "באיזה תאריך?",
  time: "באיזו שעה?",
};

const GREETING = "אפשר לספר לי בהרחבה מה צריך לעשות, איפה ומתי, ומה התקציב למטלה. אפשר גם לציין כמה עובדים צריך ולכמה זמן. אשאל על מה שחסר.";
const MAX_CHARS = 1_000;

const askAbout = (missing: MissingField[]) => questionFor[missing[0]];

/** Safari records MP4 and cannot play WebM; Chromium and Firefox prefer WebM. Check at runtime. */
const pickAudioMimeType = () => {
  const candidates = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
  return candidates.find((type) => MediaRecorder.isTypeSupported?.(type)) ?? "";
};

const blobToBase64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

function quickReplies(field: MissingField | undefined): string[] {
  const today = new Date();
  if (field === "date") return [
    `היום (${format(today, "dd/MM")})`, `מחר (${format(addDays(today, 1), "dd/MM")})`, `בעוד שבוע (${format(addDays(today, 7), "dd/MM")})`,
  ];
  if (field === "time") return ["09:00", "14:00", "18:00"];
  if (field === "category") return categories.map((category) => category.label);
  return [];
}

interface TaskAssistantProps {
  /** Opens review after all required fields and the meeting point are confirmed. */
  onApply: (fields: AssistantFields, missing: MissingField[], location?: ConfirmedTaskLocation) => void;
  onManual: () => void;
  /** Hidden assistants retain draft text but must not retain microphone access. */
  active?: boolean;
}

function Bee({ thinking = false, className = "size-14" }: { thinking?: boolean; className?: string }) {
  return (
    <span className={`relative block shrink-0 ${className}`} aria-hidden="true">
      <span className="task-assistant-bee absolute inset-0" data-state="idle" data-active={!thinking}
        style={{ backgroundImage: `url("${idleBee}")` }} />
      <span className="task-assistant-bee absolute inset-0" data-state="thinking" data-active={thinking}
        style={{ backgroundImage: `url("${thinkingBee}")` }} />
    </span>
  );
}

function BusyReply({ text, thinking = false }: { text: string; thinking?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <Bee thinking={thinking} />
      <div className="min-w-0 pt-1">
        <span className="text-xs font-bold text-muted-foreground">ביזי</span>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-7 text-foreground">{text}</p>
      </div>
    </div>
  );
}

export default function TaskAssistant({ onApply, onManual, active = true }: TaskAssistantProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ fields: AssistantFields; missing: MissingField[] } | null>(null);
  const [confirmedLocation, setConfirmedLocation] = useState<ConfirmedTaskLocation | null>(null);
  const locationConfirmed = !!confirmedLocation && confirmedLocation.query === result?.fields.location;
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const chunksRef = useRef<Blob[]>([]);
  /** A recording's onstop outlives the render that started it, so it calls the latest send through this ref. */
  const sendRef = useRef<(raw: string) => Promise<void>>(async () => {});
  const endRef = useRef<HTMLDivElement>(null);
  const userTurns = messages.filter((message) => message.role === "user").length;

  useEffect(() => { endRef.current?.scrollIntoView?.({ block: "nearest" }); }, [messages, loading]);

  useEffect(() => {
    if (active || !recorderRef.current) return;
    const recorder = recorderRef.current;
    recorderRef.current = null;
    recorder.onstop = null;
    recorder.stream.getTracks().forEach((track) => track.stop());
    if (recorder.state !== "inactive") recorder.stop();
    setRecording(false);
  }, [active]);

  // Leaving the page must release the microphone light.
  useEffect(() => () => {
    recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
    recorderRef.current = null;
  }, []);

  const send = async (raw: string) => {
    const text = raw.trim().slice(0, MAX_CHARS);
    if (!text || loading) return;
    const next = [...messages, { role: "user" as const, text }];
    setMessages(next);
    setInput("");
    setLoading(true);
    const { data, error } = await supabase.functions.invoke("task-assistant", { body: { messages: next } });
    setLoading(false);

    if (error || !data?.fields || !Array.isArray(data.missing)) {
      const status = (error as { context?: Response } | null)?.context?.status;
      // 503 is the switch or the daily budget: sending again will not help today.
      toast.error(status === 429 ? "הגעת למגבלת השימוש בעוזר. אפשר להמשיך בטופס"
        : status === 503 ? "העוזר לא זמין כרגע. אפשר למלא את הטופס ידנית"
        : "העוזר לא הצליח לענות. אפשר לשלוח שוב או למלא את הטופס ידנית");
      // Keep what they typed: the next attempt resends the whole conversation.
      setMessages(messages);
      setInput(text);
      return;
    }

    const found = { fields: data.fields as AssistantFields, missing: data.missing as MissingField[] };
    setResult(found);
    if (found.missing.length === 0) {
      setMessages([...next, { role: "assistant", text: confirmedLocation?.query === found.fields.location ? "הטיוטה מוכנה. אפשר לבדוק את הפרטים לפני הפרסום." : "נשאר לאשר את נקודת המפגש במפה לפני בדיקת המטלה." }]);
      return;
    }
    setMessages([...next, { role: "assistant", text: askAbout(found.missing) }]);
  };

  sendRef.current = send;

  /** Voice note → text on the server → sent as the user's turn, so the transcript shows in the chat. */
  const transcribe = async (blob: Blob) => {
    setTranscribing(true);
    let transcript = "";
    try {
      const data = await blobToBase64(blob);
      const { data: reply, error } = await supabase.functions.invoke("task-assistant", {
        body: { audio: { mimeType: blob.type, data } },
      });
      const status = (error as { context?: Response } | null)?.context?.status;
      if (error || typeof reply?.transcript !== "string") {
        toast.error(status === 429 ? "הגעת למגבלת השימוש בעוזר. אפשר להמשיך בטופס" : "לא הצלחתי לתמלל את ההקלטה. אפשר לכתוב במקום");
      } else {
        transcript = reply.transcript.trim();
        if (!transcript) toast.error("לא זיהיתי דיבור בהקלטה. אפשר לנסות שוב או לכתוב");
      }
    } catch {
      toast.error("לא הצלחתי לתמלל את ההקלטה. אפשר לכתוב במקום");
    } finally {
      setTranscribing(false);
    }
    if (transcript) await sendRef.current(transcript.slice(0, MAX_CHARS));
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast.error("הדפדפן הזה לא תומך בהקלטה קולית. אפשר לכתוב");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!activeRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      const mimeType = pickAudioMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        if (chunksRef.current.length === 0) return;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || "audio/webm" });
        void transcribe(blob);
      };
      recorder.start();
      recorderRef.current = recorder;
      setRecording(true);
    } catch {
      toast.error("אין גישה למיקרופון. אפשר לאשר אותה בהגדרות הדפדפן");
    }
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    recorderRef.current = null;
  };

  const busy = loading || transcribing;
  const replies = !loading && result ? quickReplies(result.missing[0]) : [];
  /** One question at a time: the map is the answer only once every other detail is in. */
  const askingForPlace = !!result?.fields.location && result.missing.length === 0 && !locationConfirmed && !loading;

  return (
    <section className="flex flex-col gap-4" aria-label="עוזר פרסום מטלה">
      {messages.length === 0 && !loading ? (
        /* First screen, as drawn: the bee large and centred over the title and the brief. */
        <div className="flex flex-col items-center gap-3 text-center">
          <img src={figmaBee} alt="" aria-hidden="true" className="size-[71px] object-contain" />
          <h2 className="text-xl font-semibold leading-6 text-[#151515]">לספר לביזי מה צריך</h2>
          <p className="text-[13px] leading-[18px] text-[#565658]/65">{GREETING}</p>
        </div>
      ) : (<>
      <h2 className="text-xl font-bold text-foreground">לספר לביזי מה צריך</h2>

      <div className="flex max-h-[45vh] flex-col gap-5 overflow-y-auto overscroll-contain pe-1" role="log" aria-label="השיחה עם ביזי" aria-live="polite" aria-busy={loading}>
        <BusyReply text={GREETING} />
        {messages.map((message, index) => message.role === "assistant" ? (
          <BusyReply key={index} text={message.text} />
        ) : (
          <p key={index} dir="auto"
            className="max-w-[85%] self-end whitespace-pre-wrap break-words rounded-2xl rounded-ee-sm bg-primary/15 px-4 py-3 text-sm leading-7 text-foreground">
            {message.text}
          </p>
        ))}
        {loading && <BusyReply thinking text="ממלא את הטופס…" />}
        <div ref={endRef} />
      </div>

      </>)}

      {askingForPlace && result?.fields.location && (
        <AssistantLocation key={result.fields.location} query={result.fields.location} onConfirm={setConfirmedLocation} />
      )}

      {result && result.missing.length === 0 && locationConfirmed && (
        <div className="rounded-2xl border border-primary/25 bg-primary/5 p-4" aria-label="טיוטת המטלה">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-foreground">טיוטת המטלה</h3>
            <span className="text-xs text-muted-foreground">מוכנה לבדיקה</span>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            {[
              ["המטלה", result.fields.taskName || result.fields.shortDesc],
              ["תחום", categories.find((category) => category.value === result.fields.category)?.label],
              ["מיקום", confirmedLocation?.formattedAddress],
              ["מועד", [result.fields.date, result.fields.time].filter(Boolean).join(" · ")],
              ["תשלום", result.fields.payment != null ? `${formatNis(result.fields.payment)}${result.fields.paymentType === "hour" ? " לשעה" : ""}` : null],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="mb-1 text-xs text-muted-foreground">{label}</dt>
                <dd className="break-words font-medium text-foreground"><bdi>{value || "עוד לא צוין"}</bdi></dd>
              </div>
            ))}
          </dl>
          <Button type="button" disabled={loading} className="mt-4 w-full rounded-xl"
            onClick={() => onApply(result.fields, result.missing, confirmedLocation ?? undefined)}>
            בדיקת המטלה
          </Button>
        </div>
      )}

      {replies.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="תשובות מהירות">
          {replies.map((reply) => (
            <Button key={reply} type="button" variant="outline" size="sm" className="rounded-full" onClick={() => void send(reply)}>
              <span dir="auto">{reply}</span>
            </Button>
          ))}
        </div>
      )}

      {/* While the map is the question, it is also the answer: no second box under it. */}
      {!askingForPlace && <form className="sticky bottom-0 flex items-center gap-2 rounded-[8px] border border-[#E0DCF2] bg-[#F3F2FA] p-2 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2"
        onSubmit={(event) => { event.preventDefault(); void send(input); }}>
        {/* The box is as tall as its text (or the example in it) and sits in the
            middle of the row. A browser that cannot size it that way gets the
            height of the example's three lines. The label widens the tap area. */}
        <label className={`flex min-h-[48px] min-w-0 flex-1 cursor-text items-center ${userTurns === 0 ? "max-sm:min-h-[68px]" : ""}`}>
        <Textarea
          aria-label="תיאור המטלה"
          value={input}
          maxLength={MAX_CHARS}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send(input);
            }
          }}
          placeholder={userTurns === 0 ? "למשל: היי, צריך שניים שינקו לי את הדירה מחר בבוקר ברמת גן, כ-3 שעות, 300 שקל..." : "התשובה שלך…"}
          className={`max-h-32 min-h-[28px] py-1 [field-sizing:content] resize-none placeholder:text-[13px] placeholder:text-[#151515]/50 ${userTurns === 0 ? "max-sm:[@supports_not_(field-sizing:content)]:min-h-[68px]" : ""} border-0 bg-transparent text-[13px] leading-5 shadow-none focus-visible:ring-0 focus-visible:ring-offset-0`}
          rows={1}
          disabled={loading}
        />
        </label>
        <Button type="button" size="icon" variant="ghost"
          aria-label={recording ? "עצירת ההקלטה ושליחה" : "הקלטה קולית"}
          aria-pressed={recording}
          disabled={busy && !recording}
          onClick={() => (recording ? stopRecording() : void startRecording())}
          className={`h-12 w-12 shrink-0 rounded-full ${recording ? "bg-destructive/15 text-destructive hover:bg-destructive/20" : "text-[#655FB6]"}`}>
          {recording ? <Square size={18} fill="currentColor" /> : <Mic size={20} />}
        </Button>
        <Button type="submit" size="icon" aria-label="שליחה" disabled={busy || !input.trim()}
          className="h-11 w-11 shrink-0 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 disabled:bg-[#655FB6]/25 disabled:text-[#655FB6] disabled:opacity-100">
          <Send size={20} strokeWidth={1.5} />
        </Button>
      </form>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* As drawn: the manual route is the one big orange pill. */}
        <Button type="button" className="h-12 w-full gap-1.5 rounded-full bg-primary text-primary-foreground font-medium hover:bg-primary/90" onClick={onManual}>
          אמלא בעצמי
        </Button>

      </div>
    </section>
  );
}
