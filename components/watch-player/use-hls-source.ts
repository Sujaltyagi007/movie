import Hls from "hls.js";
import { readPrefs, writePrefs } from "./utils";
import type { StreamSource } from "@/lib/streams";
import type { AudioOption, QualityOption, SubtitleOption } from "./types";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { shouldFailoverImmediately, shouldRefetchSource } from "@/lib/hls-failover";

export type PendingSwitch = { readonly time: number; readonly play: boolean };

export function useHlsSource({ videoRef, source, retryKey, pendingSwitchRef, onReady, onFatal }: { videoRef: RefObject<HTMLVideoElement | null>; source: StreamSource | undefined; retryKey: number; pendingSwitchRef: RefObject<PendingSwitch | null>; onReady: () => void; onFatal: (reason?: string, statusCode?: number, codecFailure?: boolean, refetchSource?: boolean) => void; }) {
  const hlsRef = useRef<Hls | null>(null);
  const lastSubIdRef = useRef<number>(0);
  const wasPlayingOnAudioSwitchRef = useRef(false);
  const [audioTracks, setAudioTracks] = useState<readonly AudioOption[]>([]);
  const [activeAudioId, setActiveAudioId] = useState(0);
  const [subtitleTracks, setSubtitleTracks] = useState<readonly SubtitleOption[]>([]);
  const [activeSubtitleId, setActiveSubtitleId] = useState(-1);
  const [qualityLevels, setQualityLevels] = useState<readonly QualityOption[]>([]);
  const [activeQualityId, setActiveQualityId] = useState(-1);

  useEffect(() => {
    const video = videoRef.current;
    if (video === null || source === undefined || !source.manifestUrl) return;
    if (hlsRef.current !== null) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    setAudioTracks([]);
    setActiveAudioId(0);
    setSubtitleTracks([]);
    setActiveSubtitleId(-1);
    setQualityLevels([]);
    setActiveQualityId(-1);

    let appliedAudioPref = false;
    let appliedSubPref = false;
    let disposed = false;
    let cleanupMetaListener: (() => void) | null = null;

    const applyPendingSeekAndPlay = (): void => {
      const pending = pendingSwitchRef.current;
      if (!pending) return;
      pendingSwitchRef.current = null;

      const finish = (): void => {
        if (disposed) return;
        if (pending.time > 0 && Math.abs(video.currentTime - pending.time) > 1) {
          try { video.currentTime = pending.time } catch { }
        }
        if (pending.play) { void video.play().catch(() => undefined) }
      };

      if (video.readyState >= 1) {
        finish();
      } else {
        const onMeta = (): void => {
          video.removeEventListener("loadedmetadata", onMeta);
          cleanupMetaListener = null;
          finish();
        };
        cleanupMetaListener = () => video.removeEventListener("loadedmetadata", onMeta);
        video.addEventListener("loadedmetadata", onMeta);
        if (pending.play) { void video.play().catch(() => undefined) }
      }
    };

    console.log("[HLS-DEBUG] source:", { kind: source.kind, url: source.manifestUrl?.slice(0, 80), supported: Hls.isSupported(), videoEl: !!video });

    if (source.kind === "hls" && Hls.isSupported()) {
      const initialStartPos = pendingSwitchRef.current && pendingSwitchRef.current.time > 0 ? pendingSwitchRef.current.time : -1;
      const hls = new Hls({
        enableWorker: true, lowLatencyMode: false, startPosition: initialStartPos,
        startFragPrefetch: true, capLevelToPlayerSize: true, maxBufferLength: 45,
        maxMaxBufferLength: 150, backBufferLength: 30, maxBufferHole: 0.5,
        nudgeOffset: 0.2, nudgeMaxRetry: 5, abrMaxWithRealBitrate: true,
        abrBandWidthFactor: 0.85, abrBandWidthUpFactor: 0.8, abrEwmaDefaultEstimate: 800_000,
        manifestLoadingTimeOut: 10_000, fragLoadingTimeOut: 10_000, fragLoadingMaxRetry: 2,
        fragLoadingRetryDelay: 300, fragLoadingMaxRetryTimeout: 5_000,
        playlistLoadPolicy: {
          default: {
            ...Hls.DefaultConfig.playlistLoadPolicy.default,
            maxTimeToFirstByteMs: 12_000,
            timeoutRetry: { maxNumRetry: 0, retryDelayMs: 0, maxRetryDelayMs: 0 },
            errorRetry: { maxNumRetry: 0, retryDelayMs: 0, maxRetryDelayMs: 0 },
          },
        },
      });
      hlsRef.current = hls;

      const syncAudio = (): void => {
        const opts = hls.audioTracks.map((t, i) => ({ id: i, name: t.name || t.lang?.toUpperCase() || `Audio ${i + 1}`, lang: t.lang ?? "" }));
        setAudioTracks(opts);
        if (!appliedAudioPref && opts.length > 1) {
          appliedAudioPref = true;
          const pref = readPrefs().audioLang?.toLowerCase();
          if (pref) {
            const match = opts.find((o) => o.lang.toLowerCase().startsWith(pref) || o.name.toLowerCase().includes(pref));
            if (match && match.id !== hls.audioTrack) hls.audioTrack = match.id;
          }
        }
        setActiveAudioId(hls.audioTrack);
      };

      const syncSubs = (): void => {
        const opts = hls.subtitleTracks.map((t, i) => ({ id: i, name: t.name || t.lang?.toUpperCase() || `Subtitle ${i + 1}`, lang: t.lang ?? "" }));
        setSubtitleTracks(opts);

        if (!appliedSubPref && opts.length > 0) {
          appliedSubPref = true;
          const pref = readPrefs().subtitleLang?.toLowerCase();
          if (pref === "off") {
            hls.subtitleTrack = -1;
            hls.subtitleDisplay = false;
          } else if (pref) {
            const match = opts.find((o) => o.lang.toLowerCase().startsWith(pref) || o.name.toLowerCase().includes(pref));
            if (match) {
              hls.subtitleTrack = match.id;
              hls.subtitleDisplay = true;
            }
          }
        }
        setActiveSubtitleId(hls.subtitleTrack);
      };

      const syncLevels = (): void => {
        setQualityLevels(
          hls.levels.map((lvl, i) => ({ id: i, height: lvl.height || 0, label: lvl.height ? `${lvl.height}p` : `Level ${i + 1}` })).sort((a, b) => b.height - a.height),
        );
        setActiveQualityId(hls.currentLevel);
      };

      let networkRetries = 0;
      let mediaRetries = 0;
      let consecutiveFragFails = 0;
      let fatalFired = false;

      const triggerFatal = (msg: string, code?: number, codecFailure = false, refetch = false): void => {
        if (fatalFired || disposed) return;
        fatalFired = true;
        if (hlsRef.current === hls) hlsRef.current = null;
        queueMicrotask(() => hls.destroy());
        onFatal(msg, code, codecFailure, refetch);
      };

      hls.on(Hls.Events.MANIFEST_LOADING, (_e, data) => {
        console.log("[HLS-DEBUG] MANIFEST_LOADING:", data.url?.slice(0, 80));
      });
      hls.on(Hls.Events.MANIFEST_LOADED, (_e, data) => {
        console.log("[HLS-DEBUG] MANIFEST_LOADED:", { levels: data.levels?.length, audio: data.audioTracks?.length });
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        console.log("[HLS-DEBUG] MANIFEST_PARSED — ready to play");
        networkRetries = 0;
        mediaRetries = 0;
        consecutiveFragFails = 0;
        onReady();
        syncLevels();
        syncAudio();
        syncSubs();
        hls.subtitleDisplay = hls.subtitleTrack >= 0;
        applyPendingSeekAndPlay();
      });
      hls.on(Hls.Events.FRAG_BUFFERED, () => {
        networkRetries = 0;
        mediaRetries = 0;
        consecutiveFragFails = 0;
      });
      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, syncAudio);
      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_e, data) => {
        setActiveAudioId(data.id);
        if (wasPlayingOnAudioSwitchRef.current) {
          wasPlayingOnAudioSwitchRef.current = false;
          if (video.paused) void video.play().catch(() => undefined);
        }
      });
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, syncSubs);
      hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, (_e, data) => setActiveSubtitleId(data.id));
      hls.on(Hls.Events.LEVEL_SWITCHED, () => {
        setActiveQualityId(hls.autoLevelEnabled ? -1 : hls.currentLevel);
      });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (fatalFired || disposed) return;
        if (!data.fatal) {
          if (data.details === Hls.ErrorDetails.FRAG_LOAD_ERROR || data.details === Hls.ErrorDetails.FRAG_LOAD_TIMEOUT) {
            consecutiveFragFails += 1;
            if (consecutiveFragFails === 1 && hls.levels.length > 1 && hls.currentLevel > 0) { hls.nextLoadLevel = 0 }
            if (consecutiveFragFails >= 2) { triggerFatal("Stream is too slow or stalled.", data.response?.code) }
          }
          return;
        }
        const statusCode = data.response?.code;
        console.error("[WatchPlayer] fatal HLS error:", {
          type: data.type,
          details: data.details,
          reason: data.reason,
          code: statusCode,
          errorName: data.error instanceof Error ? data.error.name : undefined,
          errorMessage: data.error instanceof Error ? data.error.message : undefined,
          mimeType: data.mimeType,
          sourceBufferName: data.sourceBufferName,
          resource: data.url?.split("?")[0],
        });
        const isImmediateFailover = shouldFailoverImmediately(data.details, statusCode);
        const needsRefetch = shouldRefetchSource(statusCode);
        const isCodecError = data.details === Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR
          || data.details === Hls.ErrorDetails.BUFFER_ADD_CODEC_ERROR
          || data.details === Hls.ErrorDetails.BUFFER_INCOMPATIBLE_CODECS_ERROR;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !isImmediateFailover && networkRetries < 2) {
          networkRetries += 1;
          hls.startLoad();
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !isCodecError && mediaRetries < 2) {
          mediaRetries += 1;
          hls.recoverMediaError();
        } else {
          const msg = isCodecError ? "This stream uses a video codec that your browser cannot play." : `${data.details}${statusCode ? ` (HTTP ${statusCode})` : ""}`;
          triggerFatal(msg, statusCode, isCodecError, needsRefetch);
        }
      });

      console.log("[HLS-DEBUG] loadSource:", source.manifestUrl?.slice(0, 80));
      hls.loadSource(source.manifestUrl);
      hls.attachMedia(video);
    } else {
      const onNativeReady = (): void => {
        onReady();
        applyPendingSeekAndPlay();
      };
      const onNativeError = (): void => {
        onFatal("Stream failed to load.");
      };
      video.addEventListener("loadedmetadata", onNativeReady, { once: true });
      video.addEventListener("error", onNativeError, { once: true });
      cleanupMetaListener = () => {
        video.removeEventListener("loadedmetadata", onNativeReady);
        video.removeEventListener("error", onNativeError);
      };
      video.src = source.manifestUrl;
      video.load();
    }

    return () => {
      disposed = true;
      cleanupMetaListener?.();
      if (hlsRef.current !== null) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [source, retryKey]);

  const selectAudio = useCallback((id: number): void => {
    if (hlsRef.current !== null) {
      const video = videoRef.current;
      wasPlayingOnAudioSwitchRef.current = Boolean(video && !video.paused);
      hlsRef.current.audioTrack = id;
      setActiveAudioId(id);
      const track = hlsRef.current.audioTracks[id];
      const lang = track?.lang || track?.name;
      if (lang) writePrefs({ audioLang: lang.slice(0, 3) });
      if (video && wasPlayingOnAudioSwitchRef.current) {
        queueMicrotask(() => {
          if (video.paused) void video.play().catch(() => undefined);
        });
      }
    }
  }, [videoRef]);

  const selectSubtitle = useCallback((id: number): void => {
    if (hlsRef.current !== null) {
      if (id >= 0) lastSubIdRef.current = id;
      hlsRef.current.subtitleTrack = id;
      hlsRef.current.subtitleDisplay = id >= 0;
      setActiveSubtitleId(id);
      if (id < 0) {
        writePrefs({ subtitleLang: "off" });
      } else {
        const track = hlsRef.current.subtitleTracks[id];
        const lang = track?.lang || track?.name;
        if (lang) writePrefs({ subtitleLang: lang.slice(0, 3) });
      }
    }
  }, []);

  const toggleSubtitles = useCallback((): boolean => {
    if (subtitleTracks.length === 0) return false;
    if (activeSubtitleId >= 0) {
      selectSubtitle(-1);
      return false;
    }
    const target = subtitleTracks.find((s) => s.id === lastSubIdRef.current)?.id ?? subtitleTracks[0].id;
    selectSubtitle(target);
    return true;
  }, [activeSubtitleId, selectSubtitle, subtitleTracks]);

  const selectQuality = useCallback((id: number): void => {
    if (hlsRef.current !== null) {
      hlsRef.current.currentLevel = id;
      setActiveQualityId(id);
    }
  }, []);

  return {
    audioTracks, activeAudioId, subtitleTracks, activeSubtitleId, qualityLevels, activeQualityId,
    selectAudio, selectSubtitle, toggleSubtitles, selectQuality,
  };
}
