import { checkIn } from "@/lib/economy";
import { json, rejectCrossSite } from "@/lib/http";
import { viewerFrom } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const viewer = await viewerFrom(request);
  if (viewer instanceof Response) return viewer;
  try {
    const result = await checkIn(viewer);
    return json(result);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "check-in failed");
    return json({ error: "暂时无法完成，请稍后再试" }, 500);
  }
}
