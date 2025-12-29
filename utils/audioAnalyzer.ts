/**
 * Decodes audio data from a file and returns normalized peaks for waveform visualization.
 */
export const getWaveformData = async (file: File, samples = 200): Promise<number[]> => {
  const arrayBuffer = await file.arrayBuffer();
  const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
  
  try {
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
    const channelData = audioBuffer.getChannelData(0); // Use first channel
    const step = Math.floor(channelData.length / samples);
    const normalizedData: number[] = [];

    for (let i = 0; i < samples; i++) {
      const start = i * step;
      const end = start + step;
      let max = 0;
      
      // Find max amplitude in this step window
      for (let j = start; j < end; j++) {
        const val = Math.abs(channelData[j]);
        if (val > max) max = val;
      }
      normalizedData.push(max);
    }
    
    return normalizedData;
  } catch (e) {
    console.error("Error decoding audio data", e);
    return [];
  } finally {
    audioContext.close();
  }
};

/**
 * Generates video thumbnails at intervals.
 * Note: This is resource intensive, so we limit the number of frames.
 */
export const generateVideoThumbnails = async (file: File, count = 10): Promise<string[]> => {
  if (!file.type.startsWith('video/')) return [];
  
  const video = document.createElement('video');
  video.src = URL.createObjectURL(file);
  video.muted = true;
  video.playsInline = true;
  video.crossOrigin = "anonymous";
  
  await new Promise((resolve) => {
    video.onloadedmetadata = () => resolve(true);
  });
  
  const duration = video.duration;
  const interval = duration / count;
  const thumbnails: string[] = [];
  
  const canvas = document.createElement('canvas');
  // Small thumbnail size
  canvas.width = 160; 
  canvas.height = 90;
  const ctx = canvas.getContext('2d');
  
  if (!ctx) return [];

  for (let i = 0; i < count; i++) {
    const time = i * interval + (interval / 2);
    video.currentTime = time;
    
    await new Promise(resolve => {
        video.onseeked = resolve;
        // Fallback if seek takes too long
        setTimeout(resolve, 500); 
    });
    
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    thumbnails.push(canvas.toDataURL('image/jpeg', 0.7));
  }
  
  URL.revokeObjectURL(video.src);
  return thumbnails;
};