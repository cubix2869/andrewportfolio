'use client';

import { useEffect, useRef, useState } from 'react';
import { SONGS, artUrl, previewUrl } from '@/lib/playlist';
import { live } from '@/stores/worldStore';
import { STATION_IDS } from '@/lib/stations';

const VOLUME = 0.6;
const PIANO = STATION_IDS.indexOf('piano');

/**
 * A small music-app style player that rotates through songs from Andrew's playlists.
 * One song at a time: play or pause it, or skip to the next. Each is Spotify's 30-second preview.
 */
export default function MiniPlayer() {
  // a fresh shuffle each visit (after hydration, so server and client markup agree)
  const [order, setOrder] = useState(() => SONGS.map((_, i) => i));
  useEffect(() => {
    const a = SONGS.map((_, i) => i);
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    setOrder(a);
  }, []);
  const [pos, setPos] = useState(0);
  const [paused, setPaused] = useState(true);
  const [progress, setProgress] = useState(0);
  const audio = useRef<HTMLAudioElement | null>(null);
  const [title, artist, preview, art] = SONGS[order[pos]];

  useEffect(() => {
    const a = new Audio();
    a.preload = 'none';
    a.volume = VOLUME;
    audio.current = a;
    const onTime = () => setProgress(a.duration ? a.currentTime / a.duration : 0);
    const onPlay = () => setPaused(false);
    const onPause = () => setPaused(true);
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('play', onPlay);
    a.addEventListener('pause', onPause);
    // playing the keyboard quiets the song
    const quiet = () => a.pause();
    window.addEventListener('as-pause-music', quiet);
    return () => {
      a.pause();
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('play', onPlay);
      a.removeEventListener('pause', onPause);
      window.removeEventListener('as-pause-music', quiet);
      audio.current = null;
    };
  }, []);

  // scrolling away from the piano fades the song out, and it stops once you're past the section
  useEffect(() => {
    if (paused) return;
    const a = audio.current;
    if (!a) return;
    const t = setInterval(() => {
      const d = Math.abs(live.station - PIANO);
      const level = Math.max(0, Math.min(1, 1 - (d - 0.25) / 0.45));
      a.volume = VOLUME * level;
      if (level === 0) {
        a.pause();
        a.volume = VOLUME;
      }
    }, 50);
    return () => {
      clearInterval(t);
      a.volume = VOLUME;
    };
  }, [paused]);

  // load the current song; it only changes when the visitor skips
  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    a.src = previewUrl(preview);
    setProgress(0);
    // at the end of the clip, rewind and wait; nothing moves on by itself
    const onEnd = () => {
      a.currentTime = 0;
      setProgress(0);
      setPaused(true);
    };
    const onError = () => setPaused(true);
    a.addEventListener('ended', onEnd);
    a.addEventListener('error', onError);
    return () => {
      a.removeEventListener('ended', onEnd);
      a.removeEventListener('error', onError);
    };
  }, [preview]);

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) void a.play().catch(() => setPaused(true));
    else a.pause();
  };
  /** Next song: keeps playing if a song was playing. */
  const skip = () => {
    const a = audio.current;
    if (a && !a.paused) {
      a.pause();
      a.dataset.resume = '1';
    }
    setPos((p) => (p + 1) % order.length);
  };

  // resume after a skip that paused the old song
  useEffect(() => {
    const a = audio.current;
    if (a?.dataset.resume) {
      delete a.dataset.resume;
      void a.play().catch(() => setPaused(true));
    }
  }, [pos]);

  return (
    <div className="mini-player" role="group" aria-label="Music player">
      <span className="mp-cover">
        {/* eslint-disable-next-line @next/next/no-img-element -- remote album art in a static export */}
        <img key={art} src={artUrl(art)} alt="" width={56} height={56} />
      </span>
      <div className="mp-text">
        <strong>{title}</strong>
        <small>{artist}</small>
        <span className="mp-bar" aria-hidden="true">
          <span style={{ transform: `scaleX(${progress})` }} />
        </span>
      </div>
      <div className="mp-controls">
        <button className="mp-btn mp-play" onClick={toggle} aria-label={paused ? 'Play' : 'Pause'}>
          {paused ? (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 4.5v15l13-7.5z" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 4h4v16H6zM14 4h4v16h-4z" />
            </svg>
          )}
        </button>
        <button className="mp-btn" onClick={skip} aria-label="Next song">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M16 5h2v14h-2zM4 5v14l10.5-7z" />
          </svg>
        </button>
      </div>
    </div>
  );
}
