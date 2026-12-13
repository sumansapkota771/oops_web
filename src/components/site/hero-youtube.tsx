"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PlayIcon } from "@/components/ui/icons";
import { usePrefersReducedMotion } from "@/components/ui/use-media-query";
import { isLightConnection, subscribeConnection } from "@/lib/video-source";

const subscribeNever = () => () => undefined;
const YT_ORIGIN = "https://www.youtube-nocookie.com";

/**
 * YouTube video as the homepage background: muted, looping, no controls, covers the hero like
 * `object-fit: cover`. It costs nothing on Cloudinary — YouTube streams it.
 *
 * - The poster stays visible until the video is really playing, then it fades into the video.
 * - Nothing is requested until the page has loaded, and not at all for reduced-motion users or
 *   Data Saver / 2G–3G visitors (they see the poster and can press Play).
 * - It pauses while scrolled out of view and has the same Pause/Play button as the uploaded video.
 */
export function HeroYouTube({ videoId, title = "Background video" }: { videoId: string; title?: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const reduceMotion = usePrefersReducedMotion();
  const light = useSyncExternalStore(subscribeConnection, isLightConnection, () => false);
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);
  const [userPaused, setUserPaused] = useState(false);
  const [forced, setForced] = useState(false); // visitor pressed Play themselves
  const [src, setSrc] = useState<string>(); // set once, so pausing/resuming never reloads the player
  const [ready, setReady] = useState(false); // the video is actually playing → fade the poster out
  const [visible, setVisible] = useState(true);
  const autoplay = (!reduceMotion && !light && !userPaused) || forced;

  if (autoplay && mounted && !src) {
    const params = new URLSearchParams({
      autoplay: "1",
      mute: "1",
      loop: "1",
      playlist: videoId, // a single video only loops when it is its own playlist
      controls: "0",
      disablekb: "1",
      fs: "0",
      playsinline: "1",
      rel: "0",
      iv_load_policy: "3",
      modestbranding: "1",
      enablejsapi: "1",
      origin: window.location.origin,
    });
    setSrc(`${YT_ORIGIN}/embed/${videoId}?${params}`);
  }

  const command = (func: "playVideo" | "pauseVideo") =>
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args: [] }), YT_ORIGIN);

  // Learn when playback really starts (the player reports it once we say we are listening).
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== YT_ORIGIN || event.source !== frame.current?.contentWindow || typeof event.data !== "string") return;
      try {
        const data = JSON.parse(event.data) as { event?: string; info?: unknown };
        const state = data.event === "onStateChange" ? data.info : (data.info as { playerState?: number } | undefined)?.playerState;
        if (state === 1) setReady(true);
      } catch {
        /* not a player message */
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // Pause when scrolled away, resume when back (unless the visitor paused it).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.15 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!src || !ready) return;
    command(autoplay && visible ? "playVideo" : "pauseVideo");
  }, [src, ready, autoplay, visible]);

  const playing = Boolean(src) && autoplay;

  return (
    <>
      <div ref={box} className="absolute inset-0 overflow-hidden [container-type:size]" aria-hidden="true">
        {src ? (
          <iframe
            ref={frame}
            src={src}
            title={title}
            tabIndex={-1}
            allow="autoplay; encrypted-media"
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={() => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), YT_ORIGIN)}
            // Sized like object-fit: cover for a 16:9 video: at least the box, at least 16:9.
            className={`pointer-events-none absolute left-1/2 top-1/2 h-[max(100cqh,56.25cqw)] w-[max(100cqw,177.78cqh)] max-w-none -translate-x-1/2 -translate-y-1/2 border-0 transition-opacity duration-1000 ${
              ready ? "opacity-100" : "opacity-0"
            }`}
          />
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => {
          if (playing) {
            setUserPaused(true);
            setForced(false);
            command("pauseVideo");
          } else {
            setUserPaused(false);
            setForced(true);
            command("playVideo");
          }
        }}
        className="absolute bottom-6 right-4 z-20 flex min-h-11 items-center gap-2 rounded-full bg-space-950/60 px-4 text-xs font-semibold uppercase tracking-wider text-ink backdrop-blur-md transition-colors hover:bg-space-950/80 sm:right-8"
        aria-label={playing ? "Pause background video" : "Play background video"}
      >
        {playing ? (
          <span className="flex gap-1" aria-hidden>
            <span className="h-3.5 w-1 rounded-full bg-current" />
            <span className="h-3.5 w-1 rounded-full bg-current" />
          </span>
        ) : (
          <PlayIcon size={16} weight="fill" aria-hidden />
        )}
        {playing ? "Pause" : "Play"}
      </button>
    </>
  );
}
