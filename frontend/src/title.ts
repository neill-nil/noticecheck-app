import { useEffect } from 'react'

/** Sets the browser tab title for the current page. */
export function useTitle(page?: string) {
  useEffect(() => {
    document.title = page ? `${page} · NoticeCheck` : 'NoticeCheck: GST notice procedure checker'
  }, [page])
}
