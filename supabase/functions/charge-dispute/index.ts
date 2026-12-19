import { adminClients, authenticatedClients, json, readJsonObject, servePost } from "../_shared/auth.ts";
import { closeDispute, openDispute } from "./handler.ts";

servePost(async (req) => {
  const body = await readJsonObject(req, 8_192);
  if (body.action === "open") {
    const { user, admin } = await authenticatedClients(req);
    return openDispute({ admin, userId: user.id, body });
  }
  if (body.action === "close") {
    const { user, admin } = await adminClients(req);
    return closeDispute({ admin, adminId: user.id, body });
  }
  return json({ error: "invalid_request" }, 400);
});
