"use client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="gate">
      <h1>小故事</h1>
      <p>暂时没有打开，请再试一次。</p>
      <button className="btn primary" type="button" onClick={() => reset()}>
        重试
      </button>
    </main>
  );
}
