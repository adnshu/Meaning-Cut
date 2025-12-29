import { TranscriptSegment } from '../types';
import { formatSrtTime } from './time';

const MAX_CJK_CHARS = 11;
const MAX_ENG_CHARS = 40;
const TIME_GAP_THRESHOLD = 0.5; // Seconds

// Regex to detect punctuation that forces a logical sentence block
const BREAK_PUNCTUATION_REGEX = /[，,。\.？\?！!、;；：:\n]/;

const isCJK = (text: string) => /[\u4e00-\u9fa5]/.test(text);

const isNoSpaceChar = (char: string) => {
  if (!char) return false;
  const code = char.charCodeAt(0);
  return (
    (code >= 0x4e00 && code <= 0x9fa5) || 
    (code >= 0x3000 && code <= 0x303f) || 
    (code >= 0xff00 && code <= 0xffef)
  );
};

// --- Heuristics for Split Penalty ---

// Characters that feel awkward at the START of a line
const WEAK_START_CHARS = new Set([
  '的', '了', '呢', '吗', '吧', '呀', '么', '啊', '着', '过', // Particles
  '里', '面', '中', '内', '外', '上', '下', // Localizers
  '儿', '们', // Suffixes
  '个', '只', '条', '张', '次', '本', '位', // Measure words
  '、', '，', '。', '？', '！', '：', '；', ',', '.', '?', '!', ':' // Punctuation
]);

// Characters that feel awkward at the END of a line
const WEAK_END_CHARS = new Set([
  '第', '初', '老', '小', '大', '阿', // Prefixes
  '是', '在', '从', '向', '对', '把', '被', '让', '给', '为', '和', '跟', '与' // Prepositions
]);

/**
 * Calculates the penalty for splitting text at specific index.
 */
const getSplitPenalty = (text: string, index: number, idealLength: number): number => {
  const distance = Math.abs(index - idealLength);
  let penalty = distance * 1.5; 

  const charBefore = text[index - 1];
  const charAfter = text[index];

  if (!charBefore || !charAfter) return 1000;

  if (WEAK_START_CHARS.has(charAfter)) penalty += 20;
  if (WEAK_END_CHARS.has(charBefore)) penalty += 20;

  const isDigit = (c: string) => /\d/.test(c);
  const isLatin = (c: string) => /[a-zA-Z]/.test(c);
  
  if (isDigit(charBefore) && isDigit(charAfter)) penalty += 50;
  if (isLatin(charBefore) && isLatin(charAfter)) penalty += 50;

  return penalty;
};

const splitBalancedCJK = (text: string, maxLen: number): { text: string; length: number }[] => {
  const len = text.length;
  if (len <= maxLen) return [{ text, length: len }];

  const numLines = Math.ceil(len / maxLen);
  const result: { text: string; length: number }[] = [];
  
  let remainingText = text;
  
  for (let i = 0; i < numLines - 1; i++) {
    const currentLen = remainingText.length;
    const linesLeft = numLines - i;
    const idealLen = currentLen / linesLeft; 
    
    const searchCenter = Math.floor(idealLen);
    const minIdx = Math.max(1, searchCenter - 3);
    const maxIdx = Math.min(maxLen, remainingText.length - 1, searchCenter + 3);
    
    let bestSplitIndex = searchCenter;
    let minPenalty = Infinity;

    for (let idx = minIdx; idx <= maxIdx; idx++) {
      const p = getSplitPenalty(remainingText, idx, idealLen);
      if (p < minPenalty) {
        minPenalty = p;
        bestSplitIndex = idx;
      }
    }

    result.push({ text: remainingText.slice(0, bestSplitIndex), length: bestSplitIndex });
    remainingText = remainingText.slice(bestSplitIndex);
  }

  if (remainingText) {
    result.push({ text: remainingText, length: remainingText.length });
  }

  return result;
};


export const generateSRT = (segments: TranscriptSegment[]): string => {
  const keptSegments: { text: string; start: number; end: number }[] = [];
  let accumulatedDeletion = 0;

  for (const seg of segments) {
    const duration = seg.endTime - seg.startTime;
    if (seg.isDeleted) {
      accumulatedDeletion += duration;
      continue;
    }
    if (!seg.text || !seg.text.trim()) continue;

    keptSegments.push({
      text: seg.text,
      start: seg.startTime - accumulatedDeletion,
      end: seg.endTime - accumulatedDeletion
    });
  }

  if (keptSegments.length === 0) return '';

  let srtContent = '';
  let counter = 1;
  let sentenceBuffer: typeof keptSegments = [];
  
  const processBuffer = () => {
    if (sentenceBuffer.length === 0) return;

    let fullText = "";
    const charMap: { time: number }[] = []; 
    
    for (let k = 0; k < sentenceBuffer.length; k++) {
        const seg = sentenceBuffer[k];
        const raw = seg.text;
        const segDuration = seg.end - seg.start;
        const segLen = raw.length; 
        const charDuration = segDuration / segLen;
        
        let currentSegTime = seg.start;

        for (let i = 0; i < raw.length; i++) {
            const char = raw[i];
            currentSegTime += charDuration; 
            
            // Allow all characters including punctuation
            fullText += char;
            charMap.push({ time: currentSegTime });
        }

        if (k < sentenceBuffer.length - 1) {
             const nextSeg = sentenceBuffer[k+1];
             const lastChar = raw[raw.length-1];
             const nextChar = nextSeg.text[0];
             if (!isNoSpaceChar(lastChar) && !isNoSpaceChar(nextChar)) {
                 fullText += " ";
                 charMap.push({ time: seg.end }); 
             }
        }
    }

    if (!fullText) {
        sentenceBuffer = [];
        return;
    }

    let lines: { text: string; length: number }[] = [];

    if (isCJK(fullText)) {
      lines = splitBalancedCJK(fullText, MAX_CJK_CHARS);
    } else {
      let ptr = 0;
      while (ptr < fullText.length) {
        const remaining = fullText.length - ptr;
        let splitLen = Math.min(MAX_ENG_CHARS, remaining);
        if (remaining > MAX_ENG_CHARS) {
           const spaceIdx = fullText.lastIndexOf(' ', ptr + splitLen);
           if (spaceIdx > ptr) splitLen = spaceIdx - ptr + 1;
        }
        lines.push({ text: fullText.substr(ptr, splitLen).trim(), length: splitLen });
        ptr += splitLen;
      }
    }

    let charPointer = 0;
    let currentLineStart = sentenceBuffer[0].start;

    for (const line of lines) {
        if (!line.text) continue;
        
        const lineLength = line.length; 
        const endIndex = Math.min(charPointer + lineLength - 1, charMap.length - 1);
        const currentLineEnd = charMap[endIndex].time;

        srtContent += `${counter}\n`;
        srtContent += `${formatSrtTime(currentLineStart)} --> ${formatSrtTime(currentLineEnd)}\n`;
        srtContent += `${line.text.trim()}\n\n`;
        
        counter++;
        
        currentLineStart = currentLineEnd;
        charPointer += lineLength;
    }

    sentenceBuffer = [];
  };

  for (let i = 0; i < keptSegments.length; i++) {
    const seg = keptSegments[i];
    
    if (sentenceBuffer.length > 0) {
        const lastSeg = sentenceBuffer[sentenceBuffer.length - 1];
        if (seg.start - lastSeg.end > TIME_GAP_THRESHOLD) {
            processBuffer();
        }
    }

    const hasBreak = BREAK_PUNCTUATION_REGEX.test(seg.text);
    sentenceBuffer.push(seg);

    if (hasBreak) {
        processBuffer();
    }
  }

  processBuffer();
  return srtContent;
};