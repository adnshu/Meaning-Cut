import React, { useRef, useEffect, useMemo, useState } from 'react';
import { TranscriptSegment } from '../types';
import { Play, Pause, SkipForward, SkipBack } from 'lucide-react';
import { getSkipRanges } from '../utils/segmentHelpers';
import { AudioVisualizer } from './AudioVisualizer';

interface VideoPlayerProps {
  src: string;
  segments: TranscriptSegment[];
  currentTime: number;
  onTimeUpdate: (time: number) => void;
  onDurationChange: (duration: number) => void;
  isPlaying: boolean;
  onPlayPause: (playing: boolean) => void;
  isAudio?: boolean;
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  src,
  segments,
  currentTime,
  onTimeUpdate,
  onDurationChange,
  isPlaying,
  onPlayPause,
  isAudio = false
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  // We need state to trigger a re-render once the ref is populated
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(null);
  
  const skipRanges = useMemo(() => getSkipRanges(segments), [segments]);

  useEffect(() => {
    if (videoRef.current) {
      setVideoElement(videoRef.current);
    }
  }, [src]); // Update when source changes

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (isPlaying && video.paused) {
      video.play().catch(e => console.warn("Autoplay blocked", e));
    } else if (!isPlaying && !video.paused) {
      video.pause();
    }
  }, [isPlaying]);

  useEffect(() => {
    const video = videoRef.current;
    if (video && Math.abs(video.currentTime - currentTime) > 0.2) {
      video.currentTime = currentTime;
    }
  }, [currentTime]);

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;

    const currentT = video.currentTime;
    
    let shouldSkip = false;
    let jumpTo = -1;

    for (const range of skipRanges) {
      if (range.start > currentT) break;
      if (currentT >= range.start && currentT < range.end) {
        shouldSkip = true;
        jumpTo = range.end;
        break;
      }
    }

    if (shouldSkip && jumpTo !== -1) {
      video.currentTime = jumpTo + 0.01;
      return; 
    }
    onTimeUpdate(currentT);
  };

  return (
    <div className="relative group bg-black rounded-sm overflow-hidden shadow-lg aspect-video flex items-center justify-center border border-studio-border">
      <video
        ref={videoRef}
        src={src}
        className={`w-full h-full object-contain ${isAudio ? 'hidden' : 'block'}`}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={(e) => onDurationChange(e.currentTarget.duration)}
        onPlay={() => onPlayPause(true)}
        onPause={() => onPlayPause(false)}
        playsInline
        crossOrigin="anonymous" 
      />
      
      {/* Audio Visualizer Mode */}
      {isAudio && videoElement && (
        <div className="absolute inset-0">
          <AudioVisualizer 
            mediaElement={videoElement} 
            isPlaying={isPlaying} 
          />
        </div>
      )}

      {/* Overlay Controls */}
      <div className="absolute bottom-0 left-0 right-0 p-8 bg-gradient-to-t from-black/80 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex justify-center items-center gap-8 z-20">
        <button 
          onClick={() => videoRef.current && (videoRef.current.currentTime -= 5)}
          className="p-2 text-white/80 hover:text-white transition-transform active:scale-95"
          title="快退 5s"
        >
          <SkipBack size={24} />
        </button>
        
        <button 
          onClick={() => onPlayPause(!isPlaying)}
          className="p-4 rounded-full bg-studio-accent hover:bg-studio-accentHover text-white transition-all shadow-lg active:scale-95 flex items-center justify-center"
        >
          {isPlaying ? <Pause size={28} fill="currentColor" /> : <Play size={28} fill="currentColor" className="ml-1" />}
        </button>

        <button 
          onClick={() => videoRef.current && (videoRef.current.currentTime += 5)}
          className="p-2 text-white/80 hover:text-white transition-transform active:scale-95"
          title="快进 5s"
        >
          <SkipForward size={24} />
        </button>
      </div>
    </div>
  );
};
