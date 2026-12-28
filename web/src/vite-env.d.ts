/// <reference types="vite/client" />
interface ImportMetaEnv { readonly VITE_API_URL?: string }
type SampleFn = (input: string, opts?: { onText?: (t: { text: string }) => void; signal?: AbortSignal; modelTier?: string; cache?: boolean }) => Promise<{ text: string }>
interface Window {
  claude?: { use?: (name: string) => Promise<unknown> }
}
