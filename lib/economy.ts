import "server-only";
import { withTransaction, type Query } from "@/lib/db";
import { STORY_CAP, cleanBody, cleanTitle } from "@/lib/text";
import type { HomeData, Stage, StoryCard, Viewer } from "@/lib/types";

// New accounts start with 5. Check-in grants 10 once per UTC day. The first
// time a reader opens someone else's story it costs 1 and the author gains 1.
// Reading again, or reading your own story, moves no coins. Preview viewers
// only read and write the preview partition.

const STARTING_COINS = 5;
const CHECKIN_COINS = 10;
const READ_COST = 1;
const RECENT_LIMIT = 60;
const STAMP = `to_char(created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

type Account = {
  balance: number;
  checkedInToday: boolean;
  checkedInOn: string | null;
};

type StoryRow = {
  id: string;
  title: string;
  author_name: string;
  author_id: string;
  created_at: string;
  body: string | null;
};

type Person = {
  id: string;
  name: string;
  updateName: boolean;
};

export type CheckInResult = {
  balance: number;
  checkedInToday: true;
  checkedInOn: string;
  already: boolean;
};

export type CreateResult =
  | { ok: true; story: StoryCard; balance: number }
  | { ok: false; error: "invalid" | "cap"; balance?: number };

export type ReadResult =
  | { ok: true; story: StoryCard; balance: number; paid: boolean }
  | { ok: false; reason: "not_found" }
  | { ok: false; reason: "insufficient"; balance: number; checkedInToday: boolean };

async function rows(query: Query, text: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  return query(text, params);
}

function asInt(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(number)) throw new Error("unexpected integer from database");
  return number;
}

function asBool(value: unknown): boolean {
  return value === true || value === "t" || value === "true" || value === 1;
}

function asDay(value: unknown): string | null {
  if (typeof value !== "string" || value === "") return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  return match ? match[1] : null;
}

function mapAccount(row: Record<string, unknown>): Account {
  return {
    balance: asInt(row.balance),
    checkedInOn: asDay(row.last_checkin),
    checkedInToday: asBool(row.checked_in_today),
  };
}

function mapStory(row: Record<string, unknown>): StoryRow {
  const created = row.created_at;
  return {
    id: String(row.id),
    title: String(row.title),
    author_name: String(row.author_name ?? ""),
    author_id: String(row.author_id),
    created_at: created instanceof Date ? created.toISOString() : String(created),
    body: row.body == null ? null : String(row.body),
  };
}

function present(row: StoryRow, viewerId: string, unlocked: boolean): StoryCard {
  const own = row.author_id === viewerId;
  const open = own || unlocked;
  return {
    id: row.id,
    title: row.title,
    authorName: row.author_name || "匿名",
    createdAt: row.created_at,
    own,
    unlocked: open,
    body: open ? row.body : null,
  };
}

function viewerPerson(viewer: Viewer): Person {
  return { id: viewer.sub, name: viewer.name, updateName: true };
}

// Insert and lock in id order so two readers paying each other cannot deadlock.
async function settleAccounts(query: Query, stage: Stage, people: Person[]): Promise<void> {
  const unique = new Map<string, Person>();
  for (const person of people) {
    const previous = unique.get(person.id);
    if (!previous || person.updateName) unique.set(person.id, person);
  }
  const ordered = [...unique.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const person of ordered) {
    await rows(
      query,
      `insert into accounts (stage, viewer_id, display_name, balance)
       values ($1, $2, $3, $4)
       on conflict (stage, viewer_id) do nothing`,
      [stage, person.id, person.name, STARTING_COINS],
    );
  }
  for (const person of ordered) {
    await rows(query, "select balance from accounts where stage = $1 and viewer_id = $2 for update", [
      stage,
      person.id,
    ]);
  }
  for (const person of ordered) {
    if (!person.updateName || person.name === "") continue;
    await rows(
      query,
      `update accounts
       set display_name = $3
       where stage = $1 and viewer_id = $2 and display_name is distinct from $3`,
      [stage, person.id, person.name],
    );
  }
}

async function accountOf(query: Query, stage: Stage, id: string): Promise<Account> {
  const selected = await rows(
    query,
    `select balance,
            coalesce(last_checkin::text, '') as last_checkin,
            (last_checkin is not null and last_checkin = (current_timestamp at time zone 'utc')::date) as checked_in_today
     from accounts
     where stage = $1 and viewer_id = $2`,
    [stage, id],
  );
  if (!selected[0]) throw new Error("account missing");
  return mapAccount(selected[0]);
}

function merge(stories: StoryCard[]): StoryCard[] {
  const byId = new Map<string, StoryCard>();
  for (const story of stories) byId.set(story.id, story);
  return [...byId.values()].sort((a, b) => {
    if (a.createdAt === b.createdAt) return a.id < b.id ? 1 : -1;
    return a.createdAt < b.createdAt ? 1 : -1;
  });
}

export async function loadHome(viewer: Viewer): Promise<HomeData> {
  return withTransaction(async (query) => {
    await settleAccounts(query, viewer.stage, [viewerPerson(viewer)]);
    const account = await accountOf(query, viewer.stage, viewer.sub);
    const mine = (
      await rows(
        query,
        `select id, title, author_name, author_id, body, ${STAMP} as created_at
         from stories
         where stage = $1 and author_id = $2
         order by created_at desc
         limit $3`,
        [viewer.stage, viewer.sub, STORY_CAP],
      )
    ).map(mapStory);
    const recent = (
      await rows(
        query,
        `select id, title, author_name, author_id,
                case
                  when author_id = $2 or exists (
                    select 1 from reads r where r.story_id = stories.id and r.reader_id = $2
                  ) then body
                  else null
                end as body,
                ${STAMP} as created_at
         from stories
         where stage = $1
         order by created_at desc
         limit $3`,
        [viewer.stage, viewer.sub, RECENT_LIMIT],
      )
    ).map(mapStory);
    return {
      balance: account.balance,
      checkedInToday: account.checkedInToday,
      checkedInOn: account.checkedInOn,
      stories: merge([
        ...recent.map((row) => present(row, viewer.sub, row.body !== null)),
        ...mine.map((row) => present(row, viewer.sub, true)),
      ]),
    };
  });
}

export async function checkIn(viewer: Viewer): Promise<CheckInResult> {
  return withTransaction(async (query) => {
    await settleAccounts(query, viewer.stage, [viewerPerson(viewer)]);
    const updated = await rows(
      query,
      `update accounts
       set balance = balance + $3,
           last_checkin = (current_timestamp at time zone 'utc')::date
       where stage = $1
         and viewer_id = $2
         and last_checkin is distinct from (current_timestamp at time zone 'utc')::date
       returning balance, last_checkin::text as last_checkin`,
      [viewer.stage, viewer.sub, CHECKIN_COINS],
    );
    if (updated[0]) {
      const day = asDay(updated[0].last_checkin);
      if (!day) throw new Error("check-in date missing");
      return { balance: asInt(updated[0].balance), checkedInToday: true, checkedInOn: day, already: false };
    }
    const current = await accountOf(query, viewer.stage, viewer.sub);
    if (!current.checkedInOn) throw new Error("check-in date missing");
    return { balance: current.balance, checkedInToday: true, checkedInOn: current.checkedInOn, already: true };
  });
}

export async function createStory(viewer: Viewer, titleInput: unknown, bodyInput: unknown): Promise<CreateResult> {
  const title = cleanTitle(titleInput);
  const body = cleanBody(bodyInput);
  if (!title || !body) return { ok: false, error: "invalid" };
  return withTransaction(async (query) => {
    await settleAccounts(query, viewer.stage, [viewerPerson(viewer)]);
    const account = await accountOf(query, viewer.stage, viewer.sub);
    const counted = await rows(
      query,
      "select count(*)::int as n from stories where stage = $1 and author_id = $2",
      [viewer.stage, viewer.sub],
    );
    if (asInt(counted[0]?.n) >= STORY_CAP) return { ok: false, error: "cap", balance: account.balance };
    const inserted = await rows(
      query,
      `insert into stories (id, stage, author_id, author_name, title, body)
       values ($1, $2, $3, $4, $5, $6)
       returning id, title, author_name, author_id, body, ${STAMP} as created_at`,
      [crypto.randomUUID(), viewer.stage, viewer.sub, viewer.name || "匿名", title, body],
    );
    if (!inserted[0]) throw new Error("story was not created");
    return { ok: true, story: present(mapStory(inserted[0]), viewer.sub, true), balance: account.balance };
  });
}

async function loadStory(query: Query, viewer: Viewer, storyId: string): Promise<StoryRow | null> {
  const selected = await rows(
    query,
    `select id, title, author_name, author_id, body, ${STAMP} as created_at
     from stories
     where id = $1 and stage = $2`,
    [storyId, viewer.stage],
  );
  return selected[0] ? mapStory(selected[0]) : null;
}

export async function readStory(viewer: Viewer, storyId: string): Promise<ReadResult> {
  return withTransaction(async (query) => {
    const story = await loadStory(query, viewer, storyId);
    if (!story) {
      await settleAccounts(query, viewer.stage, [viewerPerson(viewer)]);
      return { ok: false, reason: "not_found" };
    }

    const people = [viewerPerson(viewer)];
    if (story.author_id !== viewer.sub) {
      people.push({ id: story.author_id, name: story.author_name || "匿名", updateName: false });
    }
    await settleAccounts(query, viewer.stage, people);
    const account = await accountOf(query, viewer.stage, viewer.sub);

    if (story.author_id === viewer.sub) {
      return { ok: true, story: present(story, viewer.sub, true), balance: account.balance, paid: false };
    }

    const existing = await rows(query, "select 1 as hit from reads where story_id = $1 and reader_id = $2", [
      story.id,
      viewer.sub,
    ]);
    if (existing.length > 0) {
      return { ok: true, story: present(story, viewer.sub, true), balance: account.balance, paid: false };
    }
    if (account.balance < READ_COST) {
      return { ok: false, reason: "insufficient", balance: account.balance, checkedInToday: account.checkedInToday };
    }

    const inserted = await rows(
      query,
      "insert into reads (story_id, reader_id) values ($1, $2) on conflict do nothing returning story_id",
      [story.id, viewer.sub],
    );
    if (inserted.length === 0) {
      return { ok: true, story: present(story, viewer.sub, true), balance: account.balance, paid: false };
    }

    const paid = await rows(
      query,
      `update accounts
       set balance = balance - $3
       where stage = $1 and viewer_id = $2 and balance >= $3
       returning balance`,
      [viewer.stage, viewer.sub, READ_COST],
    );
    if (!paid[0]) throw new Error("debit failed");
    const credited = await rows(
      query,
      `update accounts
       set balance = balance + $3
       where stage = $1 and viewer_id = $2
       returning balance`,
      [viewer.stage, story.author_id, READ_COST],
    );
    if (!credited[0]) throw new Error("credit failed");
    return { ok: true, story: present(story, viewer.sub, true), balance: asInt(paid[0].balance), paid: true };
  });
}
