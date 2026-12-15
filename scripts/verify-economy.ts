import { closeDb, sql } from "../lib/db";
import { checkIn, createStory, loadHome, readStory } from "../lib/economy";
import { BODY_MAX, STORY_CAP, TITLE_MAX, cleanBody, cleanTitle } from "../lib/text";
import type { Stage, Viewer } from "../lib/types";

if ((process.env.DATABASE_URL ?? "").trim() !== "" || (process.env.CURSOR_APP_ID ?? "").trim() !== "") {
  console.error("refusing to run: DATABASE_URL or CURSOR_APP_ID is set");
  process.exit(1);
}

let failed = 0;

function check(name: string, condition: boolean, extra?: unknown) {
  if (!condition) {
    failed += 1;
    console.error("FAIL", name, extra ?? "");
  } else {
    console.log("ok", name);
  }
}

function viewer(sub: string, stage: Stage = "production", name = "测试"): Viewer {
  return { sub, stage, name };
}

async function balanceOf(sub: string, stage: Stage = "production"): Promise<number> {
  const rows = await sql<{ balance: number }>("select balance from accounts where stage = $1 and viewer_id = $2", [
    stage,
    sub,
  ]);
  return Number(rows[0]?.balance);
}

async function readRows(storyId: string, readerId: string): Promise<number> {
  const rows = await sql<{ n: number }>("select count(*)::int as n from reads where story_id = $1 and reader_id = $2", [
    storyId,
    readerId,
  ]);
  return Number(rows[0]?.n ?? 0);
}

async function main() {
  check("title 30", cleanTitle("字".repeat(TITLE_MAX)) === "字".repeat(TITLE_MAX));
  check("title 31", cleanTitle("字".repeat(TITLE_MAX + 1)) === null);
  check("body 300", cleanBody("字".repeat(BODY_MAX)) === "字".repeat(BODY_MAX));
  check("body 301", cleanBody("字".repeat(BODY_MAX + 1)) === null);
  check("blank title", cleanTitle("   ") === null);

  const fresh = viewer("test:fresh", "production", "新人");
  const home = await loadHome(fresh);
  check("starts with 5", home.balance === 5);
  check("seed titles", ["晚风里的橘子", "雨停的那一站", "口袋里的星星"].every((title) => home.stories.some((story) => story.title === title)));
  check("no preview rows", home.stories.every((story) => !story.id.startsWith("b100")));
  const secret = await sql<{ body: string }>(
    "select body from stories where stage = 'production' and author_id = 'seed:xiaomo'",
  );
  const packed = JSON.stringify(home);
  check("body hidden", secret[0] !== undefined && !packed.includes(secret[0].body));
  check("no viewer ids", !packed.includes("seed:") && !packed.includes("test:"));
  check("card shape", Object.keys(home.stories[0] ?? {}).sort().join() === "authorName,body,createdAt,id,own,title,unlocked");

  const daily = viewer("test:daily");
  const first = await checkIn(daily);
  const second = await checkIn(daily);
  check("check-in grants 10", first.balance === 15 && first.already === false && first.checkedInOn.length === 10);
  check("check-in once", second.already === true && second.balance === 15);

  const author = viewer("test:author", "production", "作者甲");
  const reader = viewer("test:reader", "production", "读者乙");
  const readerTwo = viewer("test:reader-two", "production", "读者丙");
  const written = await createStory(author, "桥边", "桥边有一盏灯，亮到很晚。");
  if (!written.ok) throw new Error("expected story");
  const before = await loadHome(reader);
  const locked = before.stories.find((story) => story.id === written.story.id);
  check("other story locked", locked?.body == null && locked?.unlocked === false);
  const opened = await readStory(reader, written.story.id);
  if (!opened.ok) throw new Error("expected read");
  check("first read pays", opened.paid === true && opened.balance === 4 && opened.story.body === "桥边有一盏灯，亮到很晚。");
  check("author earns on top of starting 5", (await balanceOf(author.sub)) === 6);
  const again = await readStory(reader, written.story.id);
  if (!again.ok) throw new Error("expected reread");
  check("reread is free", again.paid === false && again.balance === 4 && (await balanceOf(author.sub)) === 6);
  check("one read row", (await readRows(written.story.id, reader.sub)) === 1);
  const secondReader = await readStory(readerTwo, written.story.id);
  if (!secondReader.ok) throw new Error("expected second reader");
  check("another reader pays", secondReader.paid === true && (await balanceOf(author.sub)) === 7 && (await balanceOf(readerTwo.sub)) === 4);

  const ownBefore = await balanceOf(author.sub);
  const own = await readStory(author, written.story.id);
  if (!own.ok) throw new Error("expected own read");
  check("own story is free", own.paid === false && (await balanceOf(author.sub)) === ownBefore);
  check("own read is not recorded", (await readRows(written.story.id, author.sub)) === 0);

  const seller = viewer("test:seller", "production", "卖家");
  const broke = viewer("test:broke");
  await loadHome(broke);
  const goods = await createStory(seller, "空口袋", "这篇要等有金币才能看。");
  if (!goods.ok) throw new Error("expected goods");
  await sql("update accounts set balance = 0, last_checkin = null where stage = 'production' and viewer_id = $1", [
    broke.sub,
  ]);
  const denied = await readStory(broke, goods.story.id);
  check("cannot read without coins", !denied.ok && denied.reason === "insufficient" && denied.balance === 0);
  check("failed read writes nothing", (await readRows(goods.story.id, broke.sub)) === 0);
  check("seller not paid yet", (await balanceOf(seller.sub)) === 5);
  const funded = await checkIn(broke);
  check("check-in after empty", funded.balance === 10 && funded.already === false);
  const bought = await readStory(broke, goods.story.id);
  if (!bought.ok) throw new Error("expected paid read after check-in");
  check("pays once after check-in", bought.paid === true && bought.balance === 9 && (await balanceOf(seller.sub)) === 6);

  const shared = "test:shared";
  const prod = viewer(shared, "production", "正式");
  const prev = viewer(shared, "preview", "预览");
  const staged = await createStory(prod, "只在正式环境", "预览里不该看见这段话。");
  if (!staged.ok) throw new Error("expected staged story");
  await checkIn(prod);
  const previewHome = await loadHome(prev);
  check("preview hides production story", previewHome.stories.every((story) => story.id !== staged.story.id));
  check("preview balance is its own", previewHome.balance === 5);
  const peeked = await readStory(prev, staged.story.id);
  check("preview cannot open production", !peeked.ok && peeked.reason === "not_found");
  check("production balance unchanged by preview", (await balanceOf(shared, "production")) === 15);
  check("preview balance still 5", (await balanceOf(shared, "preview")) === 5);

  const prolific = viewer("test:prolific", "production", "多产");
  for (let i = 1; i <= STORY_CAP; i += 1) {
    const created = await createStory(prolific, `第${i}篇`, `正文${i}`);
    if (!created.ok) throw new Error(`story ${i} should be created`);
  }
  const extra = await createStory(prolific, "多出来的", "不应该成功。");
  check("story cap", !extra.ok && extra.error === "cap");

  const nasty = viewer("test:nasty");
  const attack = await createStory(nasty, "'; drop table stories;--", "1' or '1'='1'");
  if (!attack.ok) throw new Error("expected parameterized insert");
  const counted = await sql<{ n: number }>("select count(*)::int as n from stories");
  check("table survives injection", Number(counted[0]?.n) > 0);
  const echoed = await loadHome(nasty);
  check("title stored as text", echoed.stories.some((story) => story.title === "'; drop table stories;--"));
}

main()
  .then(async () => {
    await closeDb();
    if (failed > 0) {
      console.error(`${failed} failed`);
      process.exit(1);
    }
    console.log("all economy checks passed");
    process.exit(0);
  })
  .catch(async (error: unknown) => {
    console.error(error);
    await closeDb().catch(() => undefined);
    process.exit(1);
  });
