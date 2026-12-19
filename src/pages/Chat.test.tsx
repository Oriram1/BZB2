import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Chat from "./Chat";

const state = vi.hoisted(() => ({
  user: { id: "me" },
  markRead: () => {},
  completed: false,
  taskChanged: undefined as (() => void) | undefined,
  messageArrived: undefined as (() => void) | undefined,
  messageChanged: undefined as ((payload: { new: { read: boolean } }) => void) | undefined,
  messages: [] as { id: string; sender_id: string; content: string; screening: string; created_at: string }[],
  showNewChat: false,
  messageReads: [] as string[],
  reviewed: [] as { task_id: string; reviewee_id: string }[],
  creator: "other",
  reads: { tasks: 0, profiles: 0 },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock("@/hooks/useNotifications", () => ({ useNotifications: () => ({ markConversationNotificationsRead: state.markRead }) }));
vi.mock("@/hooks/useViewportHeight", () => ({ useViewportHeight: () => {} }));
vi.mock("@/components/PageHeader", () => ({ default: () => <header>שיחות</header> }));
vi.mock("@/components/chat/ChatComposer", () => ({ default: () => <div data-testid="composer">כתיבת הודעה</div> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: vi.fn(async () => ({ error: null })),
  removeChannel: vi.fn(),
  channel: () => {
    const channel = { on: (_event: string, filter: {table: string; event: string}, callback: () => void) => {
      if (filter.table === "tasks") state.taskChanged = callback;
      if (filter.table === "messages" && filter.event === "INSERT" && !("filter" in filter)) state.messageArrived = callback;
      if (filter.table === "messages" && filter.event === "UPDATE" && "filter" in filter) state.messageChanged = callback;
      return channel;
    }, subscribe: () => channel };
    return channel;
  },
  from: (table: string) => {
    if (table === "tasks" || table === "profiles") state.reads[table]++;
    let id = "";
    const result = () => {
      if (table === "conversations") return { data: [
        ...(state.showNewChat ? [{ id: "new-chat", task_id: "open-task", participant_1: "me", participant_2: "other" }] : []),
        { id: "open-chat", task_id: "open-task", participant_1: "me", participant_2: "other" },
        { id: "closed-chat", task_id: "closed-task", participant_1: "me", participant_2: "other" },
      ], error: null };
      if (table === "tasks") return { data: ["open-task", "closed-task"].map((taskId) => ({ id: taskId, name: taskId === "open-task" ? "משימה פעילה" : "משימה שהסתיימה", status: taskId === "closed-task" || state.completed ? "completed" : "open", archived_at: null, creator_id: state.creator })), error: null };
      if (table === "reviews") return { data: state.reviewed, error: null };
      if (table === "profiles") return { data: [{ user_id: "other", first_name: "שותף", last_name: "למשימה", phone: null }], error: null };
      if (table === "messages") { state.messageReads.push(id); return { data: id === "open-chat" ? state.messages : [], count: 0, error: null }; }
      throw new Error(table);
    };
    const query = {
      select: () => query, or: () => query, order: () => query,
      eq: (_key: string, value: string) => { id = value; return query; },
      neq: () => query, limit: () => query, in: () => query, range: () => query,
      single: async () => result(), maybeSingle: async () => result(),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
    };
    return query;
  },
} }));

beforeEach(() => {
  state.messages = []; state.messageChanged = undefined;
  state.completed = false; state.taskChanged = undefined; state.messageArrived = undefined; state.showNewChat = false; state.messageReads = [];
  state.reviewed = []; state.creator = "other"; state.reads = { tasks: 0, profiles: 0 };
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);
const ratingList = () => screen.queryByRole("region", { name: "מטלות שהושלמו וממתינות לדירוג" });

it("hides completed conversations even when opened through a direct link", async () => {
  render(<MemoryRouter initialEntries={["/chat?conversation=closed-chat"]}><Chat /></MemoryRouter>);
  await screen.findByText("משימה פעילה");
  expect(screen.queryByTestId("composer")).not.toBeInTheDocument();
  expect(state.messageReads).not.toContain("closed-chat");
  // The finished task stays only as a rating prompt, not as a chat.
  expect(ratingList()).toHaveTextContent("משימה שהסתיימה");
});
it("closes an already-open conversation when the task completes", async () => {
  render(<MemoryRouter initialEntries={["/chat?conversation=open-chat"]}><Chat /></MemoryRouter>);
  await screen.findByTestId("composer");
  await act(async () => { state.completed = true; state.taskChanged?.(); });
  await waitFor(() => expect(screen.queryByTestId("composer")).not.toBeInTheDocument());
  expect(ratingList()).toHaveTextContent("משימה פעילה");
});
it("drops a finished task from the rating list once it was rated", async () => {
  state.reviewed = [{ task_id: "closed-task", reviewee_id: "other" }];
  render(<MemoryRouter initialEntries={["/chat"]}><Chat /></MemoryRouter>);
  await screen.findByText("משימה פעילה");
  expect(ratingList()).not.toBeInTheDocument();
});
it("offers completion only to the task's publisher", async () => {
  render(<MemoryRouter initialEntries={["/chat?conversation=open-chat"]}><Chat /></MemoryRouter>);
  await screen.findByTestId("composer");
  expect(screen.queryByRole("button", { name: "הושלמה" })).not.toBeInTheDocument();
  cleanup();
  state.creator = "me";
  render(<MemoryRouter initialEntries={["/chat?conversation=open-chat"]}><Chat /></MemoryRouter>);
  await screen.findByTestId("composer");
  expect(screen.getByRole("button", { name: "הושלמה" })).toBeInTheDocument();
});

it("refreshes the conversation list when a message arrives", async () => {
  render(<MemoryRouter initialEntries={["/chat"]}><Chat /></MemoryRouter>);
  await screen.findByText("משימה פעילה");
  state.showNewChat = true;
  await act(async () => { state.messageArrived?.(); });
  await waitFor(() => expect(screen.getAllByText("משימה פעילה")).toHaveLength(2));
});

it("loads shared task and profile data in batches for multiple conversations", async () => {
  state.showNewChat = true;
  render(<MemoryRouter initialEntries={["/chat"]}><Chat /></MemoryRouter>);
  await waitFor(() => expect(screen.getAllByText("משימה פעילה")).toHaveLength(2));
  expect(state.reads).toEqual({ tasks: 1, profiles: 1 });
});

it("shows the sender each pending state and removes the label on approval", async () => {
  const message = { id: "msg", sender_id: "me", content: "שלום", created_at: new Date().toISOString() };
  state.messages = [{ ...message, screening: "unchecked" }];
  render(<MemoryRouter initialEntries={["/chat?conversation=open-chat"]}><Chat /></MemoryRouter>);
  await screen.findByText("בבדיקה - ההודעה עדיין לא נמסרה");
  state.messages = [{ ...message, screening: "flagged" }];
  await act(async () => state.messageChanged?.({ new: { read: false } }));
  await screen.findByText("ממתינה לבדיקת הצוות - ההודעה עדיין לא נמסרה");
  state.messages = [{ ...message, screening: "clean" }];
  await act(async () => state.messageChanged?.({ new: { read: false } }));
  await waitFor(() => expect(screen.queryByText(/עדיין לא נמסרה/)).not.toBeInTheDocument());
  expect(screen.getByText("שלום")).toBeInTheDocument();
});

it("delivers approved text to an open recipient chat on UPDATE without an INSERT event", async () => {
  render(<MemoryRouter initialEntries={["/chat?conversation=open-chat"]}><Chat /></MemoryRouter>);
  await screen.findByTestId("composer");
  expect(screen.queryByText("הודעה מאושרת")).not.toBeInTheDocument();
  state.messages = [{ id: "msg", sender_id: "other", content: "הודעה מאושרת", created_at: new Date().toISOString(), screening: "clean" }];
  await act(async () => state.messageChanged?.({ new: { read: false } }));
  await screen.findByText("הודעה מאושרת");
});
