const KEY = import.meta.env.VITE_PUSHER_KEY;
const CLUSTER = import.meta.env.VITE_PUSHER_CLUSTER || "us2";

/** Calls `onEvent` whenever the server says a comparison has moved on. Does nothing without Pusher. */
export function listenForProgress(id: string, onEvent: () => void): () => void {
  if (!KEY) return () => {};
  let stopped = false;
  let stop = () => {};
  // Loaded only when a comparison is running, since no other page needs it.
  import("pusher-js")
    .then(({ default: Pusher }) => {
      if (stopped) return;
      const pusher = new Pusher(KEY, { cluster: CLUSTER });
      pusher.subscribe(`news-comparer-${id}`).bind_global((event: string) => {
        if (event.startsWith("progress:")) onEvent();
      });
      stop = () => pusher.disconnect();
    })
    .catch(() => {}); // The page also checks on a timer.
  return () => {
    stopped = true;
    stop();
  };
}
