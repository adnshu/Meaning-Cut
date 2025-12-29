import { TranscriptSegment } from '../types';
import { getKeepRanges } from './segmentHelpers';

// Helper: Convert AudioBuffer to WAV Blob
const bufferToWav = (buffer: AudioBuffer): Blob => {
  const numOfChan = buffer.numberOfChannels;
  const length = buffer.length * numOfChan * 2 + 44;
  const bufferArray = new ArrayBuffer(length);
  const view = new DataView(bufferArray);
  const channels = [];
  let sample;
  let offset = 0;
  let pos = 0;

  // Write WAV Header
  setUint32(0x46464952); // "RIFF"
  setUint32(length - 8); // file length - 8
  setUint32(0x45564157); // "WAVE"

  setUint32(0x20746d66); // "fmt " chunk
  setUint32(16); // length = 16
  setUint16(1); // PCM (uncompressed)
  setUint16(numOfChan);
  setUint32(buffer.sampleRate);
  setUint32(buffer.sampleRate * 2 * numOfChan); // avg. bytes/sec
  setUint16(numOfChan * 2); // block-align
  setUint16(16); // 16-bit (hardcoded in this encoder)

  setUint32(0x61746164); // "data" - chunk
  setUint32(length - pos - 4); // chunk length

  // Interleave channels
  for (let i = 0; i < buffer.numberOfChannels; i++)
    channels.push(buffer.getChannelData(i));

  while (pos < buffer.length) {
    for (let i = 0; i < numOfChan; i++) {
      // clamp
      sample = Math.max(-1, Math.min(1, channels[i][pos]));
      // scale to 16-bit signed int
      sample = (0.5 + sample < 0 ? sample * 32768 : sample * 32767) | 0;
      view.setInt16(44 + offset, sample, true);
      offset += 2;
    }
    pos++;
  }

  return new Blob([bufferArray], { type: 'audio/wav' });

  function setUint16(data: number) {
    view.setUint16(pos, data, true);
    pos += 2;
  }

  function setUint32(data: number) {
    view.setUint32(pos, data, true);
    pos += 4;
  }
};

/**
 * Audio Export Strategy: OfflineAudioContext
 * Renders audio much faster than real-time.
 */
const exportAudio = async (
  file: File, 
  keepRanges: { start: number; end: number }[],
  onProgress: (msg: string) => void
): Promise<string> => {
  onProgress('正在解码音频数据...');
  const arrayBuffer = await file.arrayBuffer();
  const audioCtx = new AudioContext();
  const decodedBuffer = await audioCtx.decodeAudioData(arrayBuffer);
  
  // Calculate total duration
  const totalDuration = keepRanges.reduce((acc, range) => acc + (range.end - range.start), 0);
  
  if (totalDuration === 0) throw new Error("Resulting duration is 0");

  onProgress('正在渲染音频...');
  
  // Create Offline Context
  const offlineCtx = new OfflineAudioContext(
    decodedBuffer.numberOfChannels,
    Math.ceil(totalDuration * decodedBuffer.sampleRate),
    decodedBuffer.sampleRate
  );

  let currentTime = 0;
  
  // Schedule segments
  for (const range of keepRanges) {
    const source = offlineCtx.createBufferSource();
    source.buffer = decodedBuffer;
    
    // Connect to destination
    source.connect(offlineCtx.destination);
    
    // Play the specific slice at the current logical time
    // start(when, offset, duration)
    const duration = range.end - range.start;
    source.start(currentTime, range.start, duration);
    
    currentTime += duration;
  }

  // Render
  const renderedBuffer = await offlineCtx.startRendering();
  
  onProgress('正在封装 WAV...');
  const wavBlob = bufferToWav(renderedBuffer);
  
  return URL.createObjectURL(wavBlob);
};

/**
 * Video Export Strategy: MediaRecorder + Canvas
 * "Records" the playback while skipping deleted parts.
 */
const exportVideo = async (
  file: File,
  keepRanges: { start: number; end: number }[],
  onProgress: (msg: string) => void
): Promise<string> => {
  return new Promise(async (resolve, reject) => {
    try {
      const video = document.createElement('video');
      video.src = URL.createObjectURL(file);
      video.crossOrigin = "anonymous";
      video.muted = false; // We need audio
      video.playsInline = true;
      
      // Wait for metadata
      await new Promise((r) => { video.onloadedmetadata = r; });
      
      const width = video.videoWidth;
      const height = video.videoHeight;
      
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error("Canvas context failed");

      // Setup Audio Stream from Video
      const audioCtx = new AudioContext();
      const sourceNode = audioCtx.createMediaElementSource(video);
      const destNode = audioCtx.createMediaStreamDestination();
      sourceNode.connect(destNode);
      sourceNode.connect(audioCtx.destination); // Optional: let user hear it, or mute video element

      // Combine Canvas Video Track + Audio Track
      const canvasStream = canvas.captureStream(30); // 30 FPS target
      const combinedStream = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...destNode.stream.getAudioTracks()
      ]);

      // Detect supported mime type
      const mimeTypes = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ];
      const mimeType = mimeTypes.find(type => MediaRecorder.isTypeSupported(type)) || 'video/webm';
      
      const recorder = new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: 8000000 // 8 Mbps
      });

      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: mimeType });
        audioCtx.close();
        resolve(URL.createObjectURL(blob));
      };

      // Draw loop
      let isRecording = true;
      const draw = () => {
        if (!isRecording) return;
        ctx.drawImage(video, 0, 0, width, height);
        requestAnimationFrame(draw);
      };

      // Control Logic
      const processRanges = async () => {
        recorder.start();
        draw();
        
        // Mute video element so we don't hear double audio during export process if we connected to destination
        // Actually, we usually want to silence output but keep stream active.
        // Connecting to audioCtx.destination makes it audible. Let's NOT connect to audioCtx.destination to keep it silent for user.
        // sourceNode.connect(audioCtx.destination); <-- Removed to keep silent export
        
        // However, video element must be 'muted=false' for tracks to have data, but we can set volume to 0? 
        // No, volume 0 might silence stream.
        // Best approach: Don't connect sourceNode to hardware destination, only to stream destination.

        for (let i = 0; i < keepRanges.length; i++) {
          const range = keepRanges[i];
          const segDuration = range.end - range.start;

          onProgress(`正在处理片段 ${i + 1}/${keepRanges.length}...`);

          // 1. Seek to start
          video.currentTime = range.start;
          
          // Wait for seek
          await new Promise<void>(resolveSeek => {
             const onSeek = () => {
               video.removeEventListener('seeked', onSeek);
               resolveSeek();
             };
             video.addEventListener('seeked', onSeek);
             // Force seek trigger if already there
             if (video.readyState >= 2) { 
                // Sometimes seeked doesn't fire if time didn't change enough, but usually safe
             }
          });

          // 2. Resume recorder (if not first)
          if (recorder.state === 'paused') {
            recorder.resume();
          }

          // 3. Play
          await video.play();

          // 4. Wait until end of segment
          // We use a polling loop for precision better than 'timeupdate'
          while (video.currentTime < range.end) {
             // Calculate progress for UI
             const pct = ((video.currentTime - range.start) / segDuration);
             // Small delay to yield to event loop
             await new Promise(r => setTimeout(r, 16)); 
             
             // Safety check if video ended prematurely
             if (video.ended) break;
          }

          // 5. Pause video and recorder
          video.pause();
          recorder.pause();
        }

        isRecording = false;
        recorder.stop();
        video.remove();
        canvas.remove();
      };

      processRanges().catch(e => {
        isRecording = false;
        reject(e);
      });

    } catch (e) {
      reject(e);
    }
  });
};


export const exportProcessedVideo = async (
  file: File,
  segments: TranscriptSegment[],
  duration: number,
  onProgress: (msg: string) => void
): Promise<string> => {
  const isAudio = file.type.startsWith('audio/');
  const keepRanges = getKeepRanges(segments, duration);

  if (keepRanges.length === 0) {
    throw new Error("没有可导出的内容");
  }

  // Optimization: Direct passthrough if no edits? 
  // Native export always re-encodes, so we skip passthrough optimization 
  // to ensure consistency (trimming via blob is not possible purely).
  
  try {
    if (isAudio) {
      return await exportAudio(file, keepRanges, onProgress);
    } else {
      onProgress('准备开始录制导出 (这将花费一些时间)...');
      return await exportVideo(file, keepRanges, onProgress);
    }
  } catch (e: any) {
    console.error("Export Error:", e);
    throw new Error("导出失败: " + e.message);
  }
};