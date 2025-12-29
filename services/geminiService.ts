import { GoogleGenAI, Type } from "@google/genai";
import { TranscriptSegment } from "../types";

// Helper to convert file to base64
const fileToGenerativePart = async (file: File): Promise<{ inlineData: { data: string; mimeType: string } }> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const base64String = reader.result as string;
      const base64Data = base64String.split(',')[1];
      resolve({
        inlineData: {
          data: base64Data,
          mimeType: file.type,
        },
      });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
};

export const transcribeVideo = async (file: File): Promise<TranscriptSegment[]> => {
  const apiKey = process.env.API_KEY;
  if (!apiKey) {
    throw new Error("API Key not found in environment");
  }

  const ai = new GoogleGenAI({ apiKey });
  
  // Prepare the prompt
  const mediaPart = await fileToGenerativePart(file);
  
  const modelId = "gemini-3-flash-preview"; 

  // We use short keys (t, s, e) to minimize token usage for long videos.
  const prompt = `
    Perform a high-precision transcription of the media file.
    Goal: To enable "edit-video-by-editing-text", we need exact timestamps for every single word or character.
    
    REQUIREMENTS:
    1. Granularity: Break text down into INDIVIDUAL WORDS (for English/Space-based) or INDIVIDUAL CHARACTERS (for Chinese/Japanese/Korean).
    2. Punctuation: PRESERVE punctuation (commas, periods, etc.). Attach punctuation to the immediately preceding word/character (e.g. return "hello," or "好，" as a single token). Do NOT create separate tokens for punctuation.
    3. Precision: The 's' (start) and 'e' (end) timestamps must strictly bound the spoken sound. Exclude silence.
    4. Output Format: A JSON Array of objects. Each object has:
       - 't': The text content (string).
       - 's': Start time in seconds (number).
       - 'e': End time in seconds (number).
  `;

  try {
    const response = await ai.models.generateContent({
      model: modelId,
      contents: {
        parts: [
          mediaPart,
          { text: prompt }
        ]
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              t: { type: Type.STRING, description: "Word or Character with punctuation" },
              s: { type: Type.NUMBER, description: "Start time (seconds)" },
              e: { type: Type.NUMBER, description: "End time (seconds)" }
            },
            required: ["t", "s", "e"]
          }
        }
      }
    });

    const jsonText = response.text;
    if (!jsonText) throw new Error("No response from Gemini");

    const rawSegments = JSON.parse(jsonText) as { t: string; s: number; e: number }[];
    const wordSegments: TranscriptSegment[] = [];

    // Process raw segments into fine-grained tokens for editing
    rawSegments.forEach((seg, index) => {
      const segmentText = seg.t.trim();
      if (!segmentText) return;

      const segmentStart = seg.s;
      const segmentEnd = seg.e;
      const segmentDuration = segmentEnd - segmentStart;
      
      // Fallback/Safety: Tokenization logic.
      // 1. (?:[\u4e00-\u9fa5][\u3000-\u303f\uff00-\uffef]*) -> Matches a CJK char optionally followed by CJK punctuation (e.g. "好，")
      // 2. [^\s\u4e00-\u9fa5]+ -> Matches non-space non-CJK sequences (e.g. "Hello," or "123")
      const tokens: string[] = segmentText.match(/(?:[\u4e00-\u9fa5][\u3000-\u303f\uff00-\uffef]*)|[^\s\u4e00-\u9fa5]+/g) || [];
      
      if (tokens.length === 0) return;

      const totalLength = tokens.reduce((acc, t) => acc + t.length, 0);
      let currentStartTime = segmentStart;

      tokens.forEach((token, tokenIndex) => {
         // Simple linear interpolation for sub-segment timestamps
         const tokenWeight = token.length / totalLength;
         const tokenDuration = segmentDuration * tokenWeight;
         const tokenEndTime = currentStartTime + tokenDuration;

         wordSegments.push({
           id: `seg-${index}-tok-${tokenIndex}-${Date.now()}`,
           text: token,
           startTime: currentStartTime,
           endTime: tokenEndTime,
           isDeleted: false
         });
         currentStartTime = tokenEndTime;
      });
    });

    return wordSegments;

  } catch (error) {
    console.error("Transcription error:", error);
    throw error;
  }
};