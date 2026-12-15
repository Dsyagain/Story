import { createStory } from "@/lib/economy";
import { field, json, readJson, rejectCrossSite } from "@/lib/http";
import { viewerFrom } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const viewer = await viewerFrom(request);
  if (viewer instanceof Response) return viewer;
  const payload = await readJson(request);
  if (payload instanceof Response) return payload;
  try {
    const result = await createStory(viewer, field(payload, "title"), field(payload, "body"));
    if (!result.ok && result.error === "invalid") {
      return json({ error: "标题请写 1 到 30 个字，正文请写 1 到 300 个字" }, 400);
    }
    if (!result.ok) {
      return json({ error: "故事有点多了，先读读别人的吧", balance: result.balance }, 409);
    }
    return json({ story: result.story, balance: result.balance }, 201);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "create story failed");
    return json({ error: "暂时无法完成，请稍后再试" }, 500);
  }
}
