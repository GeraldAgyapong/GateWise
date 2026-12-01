import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { useAuth } from '@clerk/react'
import { createContext, createElement, useContext, useMemo, type ReactNode } from 'react'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const supabaseKey = supabasePublishableKey ?? supabaseAnonKey

const SupabaseContext = createContext<SupabaseClient | null | undefined>(undefined)

type SupabaseProviderProps = {
  children: ReactNode
}

export function SupabaseProvider({ children }: SupabaseProviderProps) {
  const { getToken } = useAuth()
  const client = useMemo(
    () => supabaseUrl && supabaseKey
      ? createClient(supabaseUrl, supabaseKey, { accessToken: () => getToken() })
      : null,
    [getToken],
  )

  return createElement(SupabaseContext.Provider, { value: client }, children)
}

export function useSupabase() {
  const client = useContext(SupabaseContext)

  if (client === undefined) {
    throw new Error('useSupabase must be used within SupabaseProvider')
  }

  if (client === null) {
    throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.')
  }

  return client
}
