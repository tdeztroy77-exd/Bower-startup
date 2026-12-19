"use client"

import { useCallback, useEffect, useState } from "react"

async function fetchApiData<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" })
  const result = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(result?.error || "Unable to load data")
  }
  return result as T
}

export function useApiData<T>(url: string | null) {
  const [data, setData] = useState<T | undefined>(undefined)
  const [error, setError] = useState<Error | undefined>(undefined)
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(url))

  const load = useCallback(async () => {
    if (!url) {
      setData(undefined)
      setError(undefined)
      setIsLoading(false)
      return
    }
    setIsLoading(true)
    setError(undefined)
    try {
      const result = await fetchApiData<T>(url)
      setData(result)
    } catch (err) {
      setError(err instanceof Error ? err : new Error("Unable to load data"))
    } finally {
      setIsLoading(false)
    }
  }, [url])

  useEffect(() => {
    void load()
  }, [load])

  const mutate = useCallback(() => {
    void load()
  }, [load])

  return { data, error, isLoading, mutate }
}