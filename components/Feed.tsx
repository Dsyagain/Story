"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BODY_MAX, TITLE_MAX, clampChars, countChars } from "@/lib/text";
import type { HomeData, StoryCard } from "@/lib/types";

const BACKGROUNDS = [
  "radial-gradient(ellipse at 50% 0%, #3c2a22 0%, #140e0c 58%)",
  "radial-gradient(ellipse at 50% 8%, #243044 0%, #10141a 62%)",
  "radial-gradient(ellipse at 40% 0%, #3a2430 0%, #140e0c 58%)",
  "radial-gradient(ellipse at 60% 0%, #1e332c 0%, #101614 60%)",
  "radial-gradient(ellipse at 50% 0%, #2c261c 0%, #14110e 62%)",
];

type ApiError = Error & {
  status?: number;
  data?: { error?: string; balance?: number; checkedInToday?: boolean };
};

function formatDay(value: string | null): string {
  if (!value) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return "";
  return `${Number(match[2])}月${Number(match[3])}日`;
}

async function post<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    const error = new Error(typeof data.error === "string" ? data.error : "暂时无法完成，请稍后再试") as ApiError;
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

function toastFor(error: ApiError): string {
  if (error.status === 401) return "请重新登录后再试";
  if (error.status === 402) return "金币不足";
  if (error.message && /[\u4e00-\u9fff]/.test(error.message)) return error.message;
  return "暂时无法完成，请稍后再试";
}

export function Feed({ initial }: { initial: HomeData }) {
  const [balance, setBalance] = useState(initial.balance);
  const [checkedInToday, setCheckedInToday] = useState(initial.checkedInToday);
  const [checkedInOn, setCheckedInOn] = useState(initial.checkedInOn);
  const [stories, setStories] = useState<StoryCard[]>(initial.stories);
  const [index, setIndex] = useState(0);
  const [sheet, setSheet] = useState<null | "write" | "mine">(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [formError, setFormError] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const feedRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const pendingScroll = useRef<number | null>(null);

  const scrollTo = useCallback((next: number, behavior: ScrollBehavior = "smooth") => {
    const root = feedRef.current;
    if (!root) return;
    const slides = [...root.querySelectorAll<HTMLElement>(".slide")];
    if (slides.length === 0) return;
    const clamped = Math.max(0, Math.min(slides.length - 1, next));
    const slide = slides[clamped];
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const top = slide.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop;
    root.scrollTo({ top, behavior: reduce ? "auto" : behavior });
    setIndex(clamped);
  }, []);

  useEffect(() => {
    if (pendingScroll.current === null) return;
    const next = pendingScroll.current;
    pendingScroll.current = null;
    requestAnimationFrame(() => scrollTo(next, "auto"));
  }, [stories, scrollTo]);

  useEffect(() => {
    const root = feedRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (!visible) return;
        const id = visible.target.getAttribute("data-id");
        const next = stories.findIndex((story) => story.id === id);
        if (next >= 0) setIndex(next);
      },
      { root, threshold: 0.6 },
    );
    root.querySelectorAll(".slide").forEach((slide) => observer.observe(slide));
    return () => observer.disconnect();
  }, [stories]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (sheet === "write") titleRef.current?.focus();
  }, [sheet]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (sheet) {
        if (event.key === "Escape") setSheet(null);
        return;
      }
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable) return;
      }
      if (event.key === "ArrowDown" || event.key === "PageDown" || event.key === "j") {
        event.preventDefault();
        scrollTo(index + 1);
      } else if (event.key === "ArrowUp" || event.key === "PageUp" || event.key === "k") {
        event.preventDefault();
        scrollTo(index - 1);
      } else if (event.key === "Home") {
        event.preventDefault();
        scrollTo(0);
      } else if (event.key === "End") {
        event.preventDefault();
        scrollTo(stories.length - 1);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet, index, scrollTo, stories.length]);

  function applyBalance(data: { balance?: number; checkedInToday?: boolean }) {
    if (typeof data.balance === "number") setBalance(data.balance);
    if (typeof data.checkedInToday === "boolean") setCheckedInToday(data.checkedInToday);
  }

  async function onCheckIn() {
    if (checkedInToday || pending) return;
    setPending("checkin");
    try {
      const result = await post<{ balance: number; checkedInOn: string; already: boolean }>("/api/checkin");
      setBalance(result.balance);
      setCheckedInToday(true);
      setCheckedInOn(result.checkedInOn);
      setToast(result.already ? "今天已经签到过了" : "签到成功，+10 币");
    } catch (error) {
      const api = error as ApiError;
      applyBalance(api.data ?? {});
      setToast(toastFor(api));
    } finally {
      setPending(null);
    }
  }

  async function onRead(id: string) {
    if (pending) return;
    setPending(`read:${id}`);
    try {
      const result = await post<{ story: StoryCard; balance: number; paid: boolean }>(`/api/stories/${id}/read`);
      setBalance(result.balance);
      setStories((current) => current.map((story) => (story.id === id ? result.story : story)));
      setToast(result.paid ? "已阅读，-1 币" : "这篇不用再付费");
    } catch (error) {
      const api = error as ApiError;
      applyBalance(api.data ?? {});
      setToast(toastFor(api));
    } finally {
      setPending(null);
    }
  }

  async function onPublish() {
    if (pending) return;
    setFormError("");
    setPending("write");
    try {
      const result = await post<{ story: StoryCard; balance: number }>("/api/stories", { title, body });
      setBalance(result.balance);
      setStories((current) => [result.story, ...current.filter((story) => story.id !== result.story.id)]);
      setTitle("");
      setBody("");
      setSheet(null);
      pendingScroll.current = 0;
      setToast("故事已发布");
    } catch (error) {
      const api = error as ApiError;
      applyBalance(api.data ?? {});
      setFormError(toastFor(api));
    } finally {
      setPending(null);
    }
  }

  const mine = stories.filter((story) => story.own);
  const titleReady = countChars(title.trim()) >= 1;
  const bodyReady = countChars(body.trim()) >= 1;

  return (
    <>
      <header className="topbar">
        <div className="brandrow">
          <h1 className="brand">小故事</h1>
          <span className="coin" aria-live="polite">
            {balance} 币
          </span>
        </div>
        <div className="actions">
          <button
            type="button"
            className="btn"
            onClick={() => void onCheckIn()}
            disabled={checkedInToday || pending === "checkin"}
            title="每日一次，按 UTC 日期"
          >
            {checkedInToday ? (
              <span className="checkin-label">
                今日已签到
                {checkedInOn ? <span className="subdate">{formatDay(checkedInOn)} UTC</span> : null}
              </span>
            ) : pending === "checkin" ? (
              "签到中…"
            ) : (
              "签到 +10"
            )}
          </button>
          <button type="button" className="btn" onClick={() => setSheet("write")}>
            写故事
          </button>
          <button type="button" className="btn" onClick={() => setSheet("mine")}>
            我的故事
          </button>
        </div>
      </header>

      <main className="feed" ref={feedRef}>
        {stories.length === 0 ? (
          <section className="slide">
            <div className="story">
              <h2 className="title">还没有故事</h2>
              <p className="muted">写下你的第一篇小故事吧。</p>
              <button type="button" className="btn primary" onClick={() => setSheet("write")}>
                开始写
              </button>
            </div>
          </section>
        ) : (
          stories.map((story, storyIndex) => {
            const active = storyIndex === index;
            return (
              <section
                key={story.id}
                id={`story-${story.id}`}
                className="slide"
                data-id={story.id}
                style={{ background: BACKGROUNDS[storyIndex % BACKGROUNDS.length] }}
              >
                <p className="index-ghost" aria-hidden="true">
                  {String(storyIndex + 1).padStart(2, "0")}
                </p>
                <article className="story">
                  <h2 className="title">{story.title}</h2>
                  <p className="byline">
                    <span>
                      {story.authorName} · {formatDay(story.createdAt)}
                    </span>
                    {story.own ? <span className="mine">我的</span> : null}
                    {!story.own && story.unlocked ? <span className="read-tag">已读</span> : null}
                  </p>
                  <hr className="rule" />
                  {story.unlocked ? (
                    <>
                      <p className="body">{story.body}</p>
                      {story.own ? <p className="free-note">自己的故事，不花金币</p> : null}
                    </>
                  ) : (
                    <div className="sealed">
                      <div className="seal-mark">未读</div>
                      <p>阅读需要 1 枚金币，作者会得到 1 枚。同一篇再看，不再扣费。</p>
                      {balance >= 1 ? (
                        <button
                          type="button"
                          className="btn primary"
                          tabIndex={active ? 0 : -1}
                          disabled={pending === `read:${story.id}`}
                          onClick={() => void onRead(story.id)}
                        >
                          {pending === `read:${story.id}` ? "翻开中…" : "阅读 · 1 币"}
                        </button>
                      ) : checkedInToday ? (
                        <p className="warn">金币不足。今日已签到，请明天再来（UTC）。</p>
                      ) : (
                        <>
                          <p className="warn">金币不足，先签到可以领取 10 枚。</p>
                          <button
                            type="button"
                            className="btn primary"
                            tabIndex={active ? 0 : -1}
                            disabled={pending === "checkin"}
                            onClick={() => void onCheckIn()}
                          >
                            签到 +10
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </article>
              </section>
            );
          })
        )}
      </main>

      {stories.length > 1 ? (
        <nav className="pager" aria-label="故事切换">
          <button type="button" aria-label="上一篇" disabled={index === 0} onClick={() => scrollTo(index - 1)}>
            ↑
          </button>
          <p className="count">
            {index + 1} / {stories.length}
          </p>
          <button
            type="button"
            aria-label="下一篇"
            disabled={index === stories.length - 1}
            onClick={() => scrollTo(index + 1)}
          >
            ↓
          </button>
          <p className="hint">滑动，或按 ↑ ↓</p>
        </nav>
      ) : null}

      {toast ? (
        <p className="toast" role="status">
          {toast}
        </p>
      ) : null}

      {sheet ? (
        <div className="backdrop" onClick={() => setSheet(null)}>
          <div
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sheet-title"
            onClick={(event) => event.stopPropagation()}
          >
            {sheet === "write" ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void onPublish();
                }}
              >
                <div className="sheet-head">
                  <h2 id="sheet-title">写故事</h2>
                  <span className="coin">{balance} 币</span>
                </div>
                <label className="field">
                  <span className="label-row">
                    <span>标题</span>
                    <span className={countChars(title) >= TITLE_MAX ? "counter full" : "counter"}>
                      {countChars(title)}/{TITLE_MAX}
                    </span>
                  </span>
                  <input
                    ref={titleRef}
                    value={title}
                    maxLength={TITLE_MAX}
                    placeholder="给故事起个名字"
                    onChange={(event) => setTitle(clampChars(event.target.value, TITLE_MAX))}
                  />
                </label>
                <label className="field">
                  <span className="label-row">
                    <span>正文</span>
                    <span className={countChars(body) >= BODY_MAX ? "counter full" : "counter"}>
                      {countChars(body)}/{BODY_MAX}
                    </span>
                  </span>
                  <textarea
                    value={body}
                    placeholder="写一段短短的故事…"
                    onChange={(event) => setBody(clampChars(event.target.value, BODY_MAX))}
                  />
                </label>
                <p className="hint-line">标题 1–30 字，正文 1–300 字。别人第一次阅读，你会得到 1 币。</p>
                {formError ? <p className="form-error">{formError}</p> : null}
                <div className="sheet-actions">
                  <button type="button" className="btn" onClick={() => setSheet(null)}>
                    取消
                  </button>
                  <button type="submit" className="btn primary" disabled={!titleReady || !bodyReady || pending === "write"}>
                    {pending === "write" ? "发布中…" : "发布"}
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="sheet-head">
                  <h2 id="sheet-title">我的故事</h2>
                  <span className="coin">{balance} 币</span>
                </div>
                {mine.length === 0 ? (
                  <>
                    <p className="empty-copy">你还没有发表故事。</p>
                    <button type="button" className="btn primary" onClick={() => setSheet("write")}>
                      写一篇
                    </button>
                  </>
                ) : (
                  <ul className="mine-list">
                    {mine.map((story) => (
                      <li key={story.id}>
                        <button
                          type="button"
                          className={story.id === stories[index]?.id ? "mine-item current" : "mine-item"}
                          onClick={() => {
                            const next = stories.findIndex((item) => item.id === story.id);
                            setSheet(null);
                            pendingScroll.current = next;
                            setStories((current) => current.slice());
                          }}
                        >
                          {story.title}
                          <small>{formatDay(story.createdAt)}</small>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
