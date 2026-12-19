import { useEffect, useState } from "react";
import type { Floor } from "@workfloor/shared";

export async function api<T>(path: string, body?: unknown, method = "POST"): Promise<T> {
  const response = await fetch(
    "/api/" + path,
    body
      ? {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.message || "Could not reach the API. Please try again.");
  }
  return response.json();
}

export function useFloor() {
  const [floor, setFloor] = useState<Floor>({
    activity: [],
    online: [],
    active: [],
    recent: [],
    queued: 0,
    workers: [],
    projects: [],
    runs: [],
  });
  const [connection, setConnection] = useState<"Connected" | "Connecting" | "Reconnecting">("Connecting");
  useEffect(() => {
    let disposed = false;
    let socket: WebSocket;
    let timer: number;
    function open() {
      const protocol = location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(protocol + "//" + location.host + "/api/events");
      socket.onmessage = (event) => {
        setFloor(JSON.parse(event.data));
        setConnection("Connected");
      };
      socket.onclose = () => {
        if (disposed) return;
        setConnection("Reconnecting");
        timer = window.setTimeout(open, 2500);
      };
    }
    timer = window.setTimeout(open, 0);
    const poll = window.setInterval(async () => {
      if (socket?.readyState !== WebSocket.OPEN) {
        const next = await api<Floor>("floor").catch(() => null);
        if (next && !disposed && socket?.readyState !== WebSocket.OPEN) setFloor(next);
      }
    }, 3000);
    return () => {
      disposed = true;
      clearInterval(poll);
      clearTimeout(timer);
      socket?.close();
    };
  }, []);
  return { floor, connection };
}
