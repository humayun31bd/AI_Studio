'use client';
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section role="alert" className="card border-red-200">
      <h2 className="font-semibold text-red-700">কিছু একটা ভুল হয়েছে / Something went wrong</h2>
      <p className="my-2 text-sm text-slate-600">{error.message}</p>
      <button className="btn-ghost" onClick={reset}>Retry</button>
    </section>
  );
}
