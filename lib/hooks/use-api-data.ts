"use client"

import useSWR from "swr"

async function fetchApiData<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" })
  const result = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(result?.error || "Unable to load data")
  }
  return result as T
}

export function useApiData<T>(url: string | null) {
  const { data, error, isLoading, mutate } = useSWR<T>(url, fetchApiData<T>)
  return { data, error, isLoading, mutate }
}
