function App() {
  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-semibold text-slate-900">ReachInbox Scheduler</h1>
        <p className="mt-2 text-slate-600">
          Phase 1 check: if this card has a white background, rounded corners and a
          green badge below, React + TypeScript + Tailwind are working.
        </p>
        <span className="mt-4 inline-block rounded-full bg-green-100 px-3 py-1 text-sm font-medium text-green-700">
          Tailwind OK
        </span>
      </div>
    </main>
  )
}

export default App
