import { useEffect, useState } from "react";
import { api } from "./live";

export function useQuery<T>(path: string, version?: unknown) {
  const [value, setValue] = useState<{ path: string; data: T }>();
  const [error, setError] = useState("");
  useEffect(() => {
    let ignore = false;
    api<T>(path)
      .then((data) => {
        if (!ignore) {
          setValue({ path, data });
          setError("");
        }
      })
      .catch((err) => {
        if (!ignore) setError(err.message);
      });
    return () => {
      ignore = true;
    };
  }, [path, version]);
  return { data: value?.path === path ? value.data : undefined, error };
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, submit };
}
