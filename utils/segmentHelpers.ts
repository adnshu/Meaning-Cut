import { TranscriptSegment } from '../types';

interface TimeRange {
  start: number;
  end: number;
}

/**
 * Merges adjacent deleted segments into a list of ranges to skip.
 * This optimizes the player by reducing thousands of word-checks to a few range-checks.
 */
export const getSkipRanges = (segments: TranscriptSegment[]): TimeRange[] => {
  const ranges: TimeRange[] = [];
  if (segments.length === 0) return ranges;

  const sorted = [...segments].sort((a, b) => a.startTime - b.startTime);
  
  let currentStart: number | null = null;
  let currentEnd: number | null = null;

  for (const seg of sorted) {
    if (seg.isDeleted) {
      if (currentStart === null) {
        // Start a new deleted block
        currentStart = seg.startTime;
        currentEnd = seg.endTime;
      } else {
        // Check if contiguous (or very close within 0.1s gap)
        if (seg.startTime - (currentEnd as number) < 0.1) {
          currentEnd = Math.max(currentEnd as number, seg.endTime);
        } else {
          // Push previous block and start new one
          ranges.push({ start: currentStart, end: currentEnd as number });
          currentStart = seg.startTime;
          currentEnd = seg.endTime;
        }
      }
    } else {
      // Not deleted, close any open block
      if (currentStart !== null && currentEnd !== null) {
        ranges.push({ start: currentStart, end: currentEnd });
        currentStart = null;
        currentEnd = null;
      }
    }
  }

  // Push final block
  if (currentStart !== null && currentEnd !== null) {
    ranges.push({ start: currentStart, end: currentEnd });
  }

  return ranges;
};

/**
 * Merges adjacent KEPT segments into a list of ranges to keep.
 * Used for FFmpeg to generate the 'trim' commands.
 */
export const getKeepRanges = (segments: TranscriptSegment[], totalDuration: number): TimeRange[] => {
  // Logic is similar to skip ranges but inverted.
  // However, since segments might have tiny gaps between words (silence),
  // we need to be careful. 
  // A simpler approach for video editing: 
  // Treat the whole video as "Keep", and subtract "SkipRanges".
  
  const skipRanges = getSkipRanges(segments);
  const keepRanges: TimeRange[] = [];
  
  let pointer = 0;
  
  for (const skip of skipRanges) {
    if (skip.start > pointer) {
      keepRanges.push({ start: pointer, end: skip.start });
    }
    pointer = Math.max(pointer, skip.end);
  }
  
  if (pointer < totalDuration) {
    keepRanges.push({ start: pointer, end: totalDuration });
  }
  
  return keepRanges;
};