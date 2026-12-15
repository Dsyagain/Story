import { headers } from "next/headers";
import { Feed } from "@/components/Feed";
import { loadHome } from "@/lib/economy";
import { viewerFromHeaders } from "@/lib/viewer";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const fetchCache = "force-no-store";

export default async function Page() {
  const viewer = await viewerFromHeaders(await headers());
  if (!viewer) {
    return (
      <main className="gate">
        <h1>小故事</h1>
        <p>没有识别到当前读者。请从已登录的窗口重新打开。</p>
      </main>
    );
  }
  const initial = await loadHome(viewer);
  return <Feed initial={initial} />;
}
