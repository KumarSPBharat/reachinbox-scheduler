import { useCallback, useEffect, useRef, useState } from 'react'

interface AsyncState<T> {
  data: T | undefined
  loading: boolean // true only for the FIRST load (so polling does not flash spinners)
  error: string | null
  reload: () => void
}

/**
 * Runs an async function and tracks data / loading / error.
 * `deps` re-run it when they change; `pollMs` refreshes it in the background.
 */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], pollMs?: number): AsyncState<T> {
  const [data, setData] = useState<T>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Always call the latest `fn` without re-running the effect on every render.
  const fnRef = useRef(fn)
  useEffect(() => {
    fnRef.current = fn
  })

  const run = useCallback(async (showSpinner: boolean) => {
    if (showSpinner) setLoading(true)
    try {
      setData(await fnRef.current())
      setError(null)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      if (showSpinner) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    // oxlint-disable-next-line react/set-state-in-effect -- fetching data is what this effect is for
    void run(true)
    if (!pollMs) return
    const timer = setInterval(() => {
      if (!cancelled && document.visibilityState === 'visible') void run(false)
    }, pollMs)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
    // `deps` come from the caller, exactly like useEffect's own dependency list.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  return { data, loading, error, reload: () => void run(false) }
}
