import React, { useEffect, useRef } from 'react';

interface AudioVisualizerProps {
  mediaElement: HTMLMediaElement;
  isPlaying: boolean;
}

export const AudioVisualizer: React.FC<AudioVisualizerProps> = ({ mediaElement, isPlaying }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animationRef = useRef<number>(0);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (!mediaElement) return;

    // Initialize Audio Context only once
    if (!audioContextRef.current) {
      // @ts-ignore - Handle webkit prefix if needed, though modern browsers use AudioContext
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      audioContextRef.current = ctx;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256; // Controls bar count (half of this)
      analyserRef.current = analyser;

      // Handle the "MediaElementSource can only be created once" restriction
      // by attaching it to the element instance if needed, or just create it carefully.
      // A common pattern in React is to check if we've already attached.
      let source: MediaElementAudioSourceNode;

      if ((mediaElement as any)._audioSourceNode) {
        source = (mediaElement as any)._audioSourceNode;
      } else {
        source = ctx.createMediaElementSource(mediaElement);
        (mediaElement as any)._audioSourceNode = source;
      }

      // Re-connect graph: Source -> Analyser -> Destination (Speakers)
      // We must connect to destination to hear the audio
      source.connect(analyser);
      analyser.connect(ctx.destination);
    }

    // Resume context if it was suspended (browser autoplay policy)
    if (isPlaying && audioContextRef.current?.state === 'suspended') {
      audioContextRef.current.resume();
    }

    return () => {
      // We generally don't close the context immediately on unmount to prevent 
      // cutting off audio if the parent just re-renders, but for a visualizer 
      // component we stop the animation.
      // Note: We do NOT disconnect the source node here because we want 
      // playback to continue even if visualizer unmounts (though in this app structure they unmount together).
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [mediaElement, isPlaying]);

  // Drawing Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const draw = () => {
      animationRef.current = requestAnimationFrame(draw);

      // Get Data
      analyser.getByteFrequencyData(dataArray);

      // Setup Canvas
      const width = canvas.width;
      const height = canvas.height;
      
      ctx.clearRect(0, 0, width, height);

      // Style
      // Create gradient
      const gradient = ctx.createLinearGradient(0, height / 2 - 50, 0, height / 2 + 50);
      gradient.addColorStop(0, 'rgba(249, 115, 22, 0.1)'); // Faded Orange
      gradient.addColorStop(0.5, 'rgba(249, 115, 22, 1)'); // Solid Orange
      gradient.addColorStop(1, 'rgba(249, 115, 22, 0.1)');

      ctx.fillStyle = gradient;

      // Draw Bars
      // We'll draw a mirrored spectrum from the center
      const barWidth = (width / bufferLength) * 2.5;
      let x = 0;

      for (let i = 0; i < bufferLength; i++) {
        // Enhance high frequencies slightly for better visuals
        let barHeight = dataArray[i];
        
        // Scale to canvas
        const scaledHeight = (barHeight / 255) * (height * 0.8);

        // Draw mirrored
        const centerY = height / 2;
        
        // Use rounded rect approach or simple rects
        // Top half
        ctx.fillRect(x, centerY - scaledHeight / 2, barWidth, scaledHeight / 2);
        // Bottom half
        ctx.fillRect(x, centerY, barWidth, scaledHeight / 2);

        x += barWidth + 1;
      }
    };

    draw();

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [isPlaying]); // Re-init draw loop if play state changes (optional, but good for cleanliness)

  return (
    <div className="w-full h-full flex items-center justify-center bg-studio-bg relative overflow-hidden">
      {/* Background Grid Effect */}
      <div className="absolute inset-0 opacity-10" 
           style={{ 
             backgroundImage: 'linear-gradient(#3f3f46 1px, transparent 1px), linear-gradient(90deg, #3f3f46 1px, transparent 1px)', 
             backgroundSize: '40px 40px' 
           }} 
      />
      
      <canvas 
        ref={canvasRef} 
        width={800} 
        height={400} 
        className="w-full h-full object-contain z-10 opacity-90"
      />

      {!isPlaying && (
         <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <p className="text-studio-subtext text-xs tracking-widest opacity-50 font-mono">PAUSED</p>
         </div>
      )}
    </div>
  );
};
