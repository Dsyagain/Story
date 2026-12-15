import { readStory } from "@/lib/economy";
import { json, rejectCrossSite } from "@/lib/http";
import { viewerFrom } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const viewer = await viewerFrom(request);
  if (viewer instanceof Response) return viewer;
  const { id } = await context.params;
  if (!UUID.test(id)) return json({ error: "没有找到这篇故事" }, 404);
  try {
    const result = await readStory(viewer, id);
    if (!result.ok && result.reason === "not_found") return json({ error: "没有找到这篇故事" }, 404);
    if (!result.ok) {
      return json(
        { error: "金币不足", balance: result.balance, checkedInToday: result.checkedInToday },
        402,
      );
    }
    return json({ story: result.story, balance: result.balance, paid: result.paid });
  } catch (error) {
    console.error(error instanceof Error ? error.message : "read story failed");
    return json({ error: "暂时无法完成，请稍后再试" }, 500);
  }
}
