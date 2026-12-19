import { type CronContext, json } from "../_shared/auth.ts";
import { sendEmail } from "../_shared/email.ts";

type FileItem = { id: string; bucket: string; path: string };

export async function cleanup({ admin }: CronContext, mail = sendEmail) {
  try {
    for (let page = 0; page < 10; page++) {
      const { data, error } = await admin.rpc("retention_batch");
      if (error || !Array.isArray(data?.files)) throw new Error("queue");
      const files: FileItem[] = data.files;
      const deleted: string[] = [];
      for (const bucket of ["task-images", "chat-media"]) {
        const group = files.filter((f) =>
          f.bucket === bucket && /^[\da-f-]{36}\/[^/]+$/i.test(f.path) &&
          ![".", ".."].includes(f.path.split("/")[1])
        );
        if (!group.length) continue;
        const result = await admin.storage.from(bucket).remove(
          group.map((f) => f.path),
        );
        if (result.error) continue;
        for (const f of group) {
          if (result.data?.some((o) => o.name === f.path)) deleted.push(f.id);
        }
      }
      const failed = deleted.length !== files.length;
      const saved = await admin.rpc("retention_result", {
        _deleted: deleted,
        _failed: failed,
      });
      if (saved.error || failed || data.failed) throw new Error("retention");
      if (files.length < 100) return json({ ok: true });
    }
    throw new Error("backlog");
  } catch {
    console.error("archive_cleanup_incomplete");
    const { data, error } = await admin.from("user_roles").select("user_id").eq(
      "role",
      "admin",
    );
    if (error || !data?.length) throw new Error("no_retention_recipient");
    const heading = "ניקוי הארכיון לא הושלם";
    const alerts = await Promise.allSettled(data.map(async ({ user_id }) => {
      const to = (await admin.auth.admin.getUserById(user_id)).data.user?.email;
      if (!to) throw new Error("missing_email");
      await mail({
        to,
        content: {
          heading,
          subject: heading,
          preheader: heading,
          paragraphs: [
            "יש לבדוק את יומן הניקוי ואת תור הקבצים. קבצים שעדיין ממתינים ייבדקו שוב בריצה הבאה.",
          ],
        },
      });
    }));
    if (alerts.some((a) => a.status === "rejected")) {
      console.error("retention_alert_failed");
    }
    return json({ ok: false }, 500);
  }
}
