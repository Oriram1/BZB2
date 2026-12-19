import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

// Legacy rows contain signed or public URLs. Never reuse their tokens.
// Storage checks current task visibility on each new download.
export function useTaskImage(source: string | null) {
  const [loaded, setLoaded] = useState<{ source: string; url: string }>();
  const marker = "/task-images/";
  const index = source?.indexOf(marker) ?? -1;
  useEffect(() => {
    if (!source || index < 0) return;
    let active = true;
    let url: string | undefined;
    const path = source.slice(index + marker.length).split("?")[0];
    void supabase.storage.from("task-images").download(path).then(({ data, error }) => {
      if (!active) return;
      if (error) {
        console.warn("task_image_unavailable");
        return;
      }
      url = URL.createObjectURL(data);
      setLoaded({ source, url });
    }).catch(() => { if (active) console.warn("task_image_download_failed"); });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [source, index]);
  if (index < 0) return source;
  return loaded?.source === source ? loaded?.url ?? null : null;
}
