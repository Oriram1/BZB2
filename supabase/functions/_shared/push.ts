/**
 * Web Push sender (VAPID).
 *
 * Kept deliberately thin: everything Web-Push-library-specific lives here, so
 * swapping the implementation never touches the dispatcher.
 */
import webpush from "npm:web-push@3.6.7";

export type StoredSubscription = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

export type PushResult =
  | { ok: true }
  | { ok: false; gone: boolean; error: string };

let configured = false;

/** Returns false when VAPID keys are absent, so callers can skip push cleanly. */
export function pushConfigured() {
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!publicKey || !privateKey) return false;

  if (!configured) {
    webpush.setVapidDetails(
      Deno.env.get("VAPID_SUBJECT") ?? "mailto:support@bzb.app",
      publicKey,
      privateKey,
    );
    configured = true;
  }
  return true;
}

async function sendExpoPush(token: string, payload: unknown): Promise<PushResult> {
  const data = (payload ?? {}) as {
    title?: string;
    body?: string;
    link?: string;
    notificationId?: string;
  };
  try {
    const res = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        to: token,
        sound: "default",
        title: data.title ?? "BZB",
        body: data.body ?? "",
        data: {
          link: data.link ?? null,
          notificationId: data.notificationId ?? null,
        },
      }),
    });
    if (!res.ok) {
      return { ok: false, gone: false, error: `expo_http_${res.status}` };
    }
    const json = (await res.json()) as {
      data?: { status?: string; details?: { error?: string }; message?: string };
    };
    const ticket = json.data;
    if (ticket?.status === "error") {
      const errorCode = ticket.details?.error ?? ticket.message ?? "expo_error";
      return {
        ok: false,
        gone: errorCode === "DeviceNotRegistered",
        error: errorCode,
      };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      gone: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function sendPush(
  subscription: StoredSubscription,
  payload: unknown,
): Promise<PushResult> {
  if (subscription.endpoint.startsWith("expo://")) {
    const token = subscription.endpoint.slice("expo://".length);
    if (!token) return { ok: false, gone: true, error: "empty_expo_token" };
    return await sendExpoPush(token, payload);
  }

  if (!pushConfigured()) return { ok: false, gone: false, error: "push_not_configured" };

  try {
    await webpush.sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      },
      JSON.stringify(payload),
      { TTL: 60 * 60 * 24 },
    );
    return { ok: true };
  } catch (error) {
    const status = (error as { statusCode?: number })?.statusCode;
    // 404/410 mean the browser dropped the subscription — it must be deleted,
    // otherwise every future send retries a dead endpoint forever.
    return {
      ok: false,
      gone: status === 404 || status === 410,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
