import { assertEquals } from "jsr:@std/assert@1";
import { screenMedia } from "./media.ts";

const config = { url: "https://example.invalid/v1", key: "mock", vision: "vision", speech: "speech" };
const image = { conversation_id: "chat", attachment_type: "image", attachment_path: "chat/a.jpg", content: "caption" };
const voice = { ...image, attachment_type: "audio", attachment_path: "chat/a.webm" };
const photo = async () => new Blob(["fixture"], { type: "image/jpeg" });
const audio = async () => new Blob(["fixture"], { type: "audio/webm" });
const verdict = (v: string) => Response.json({ choices: [{finish_reason:"stop", message:{content:JSON.stringify({verdict:v})}}] });

Deno.test("image and caption checked together", async () => {
  let body = "";
  const result = await screenMedia(image, photo, "", () => false, async (_, init) => {
    body = String(init?.body);
    return verdict("ok");
  }, config);
  assertEquals(result.verdict, "clean");
  assertEquals(body.includes("caption") && body.includes("data:image/jpeg;base64,"), true);
});

Deno.test("speech checked with caption, transcript absent from review result", async () => {
  const calls: string[] = [];
  const result = await screenMedia(voice, audio, "", () => false, async (url, init) => {
    calls.push(String(url));
    if (init?.body instanceof FormData) return Response.json({text:"private words"});
    return verdict(String(init?.body).includes("private words") ? "flag" : "ok");
  }, config);
  assertEquals(calls, [config.url+"/audio/transcriptions",config.url+"/chat/completions"]);
  assertEquals(result.verdict,"flagged");
  assertEquals(JSON.stringify(result).includes("private words"),false);
});

Deno.test("incomplete checks require staff", async () => {
  const ok = async () => verdict("ok");
  for (const result of await Promise.all([
    screenMedia(image,photo,"",()=>false,ok,{}),
    screenMedia({...image,attachment_path:"other/a.jpg"},photo,"",()=>false,ok,config),
    screenMedia(voice,audio,"",()=>false,async()=>Response.json({text:" "}),config),
    screenMedia(image,photo,"",()=>false,async()=>new Response("",{status:503}),config),
    screenMedia(image,photo,"",()=>false,async()=>verdict("unknown"),config),
    screenMedia(image,photo,"",()=>true,ok,config),
  ])) assertEquals(result.verdict,"flagged");
});
