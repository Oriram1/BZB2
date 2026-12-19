import { authenticatedClients, json, readJsonObject, serviceClient, servePost } from "../_shared/auth.ts";
import { hashRequester, submitNotice } from "./handler.ts";

servePost(async (req) => {
  const body = await readJsonObject(req, 8_192);
  // Signing in is optional. A valid session only links the notice to the account.
  let userId: string | null = null;
  if (req.headers.get("Authorization")?.startsWith("Bearer ")) {
    userId = await authenticatedClients(req).then(({ user }) => user.id, () => null);
  }
  if (body.website) return json({ error: "invalid_request" }, 400); // honeypot field
  return submitNotice({ admin: serviceClient(), body, userId, requesterHash: await hashRequester(req) });
});
