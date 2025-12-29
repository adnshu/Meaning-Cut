export interface TranscriptSegment {
  id: string;
  text: string;
  startTime: number; // in seconds
  endTime: number; // in seconds
  isDeleted: boolean;
}

export interface TimelineBlock {
  id: string;
  startTime: number;
  endTime: number;
  isDeleted: boolean;
}

export enum EditorState {
  IDLE = 'IDLE',
  PROCESSING = 'PROCESSING',
  READY = 'READY',
  ERROR = 'ERROR'
}

export interface VideoMetadata {
  name: string;
  duration: number;
  url: string;
  type: string;
}