import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Upload, AlertCircle, PlayCircle, Loader2, FileVideo, FileAudio, Scissors, Save, Download } from 'lucide-react';
import { VideoPlayer } from './components/VideoPlayer';
import { TranscriptView } from './components/TranscriptView';
import { Timeline } from './components/Timeline';
import { TranscriptSegment, TimelineBlock, EditorState } from './types';
import { transcribeVideo } from './services/geminiService';
import { formatTime } from './utils/time';
import { exportProcessedVideo } from './utils/videoExporter';
import { getWaveformData, generateVideoThumbnails } from './utils/audioAnalyzer';

// Helper to check overlap
const isSegmentInBlock = (seg: TranscriptSegment, block: TimelineBlock) => {
  const segMid = (seg.startTime + seg.endTime) / 2;
  return segMid >= block.startTime && segMid < block.endTime;
};

function App() {
  const [file, setFile] = useState<File | null>(null);
  const [mediaSrc, setMediaSrc] = useState<string>("");
  const [isAudio, setIsAudio] = useState<boolean>(false);
  const [state, setState] = useState<EditorState>(EditorState.IDLE);
  
  // -- History State --
  const [history, setHistory] = useState<any[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  
  // Current active data
  const segments = (historyIndex >= 0 && history[historyIndex]) ? history[historyIndex].segments : [];
  const blocks = (historyIndex >= 0 && history[historyIndex]) ? history[historyIndex].blocks : [];

  // Selection State
  const [selectedSegmentIds, setSelectedSegmentIds] = useState<Set<string>>(new Set());
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string>("");
  
  // Visual Data
  const [waveformData, setWaveformData] = useState<number[]>([]);
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  
  // Export State
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingProgress, setProcessingProgress] = useState("");
  const [generatedMediaUrl, setGeneratedMediaUrl] = useState<string | null>(null);

  // Refs
  const currentTimeRef = useRef(0);
  const segmentsRef = useRef<TranscriptSegment[]>([]);
  const blocksRef = useRef<TimelineBlock[]>([]);
  const selectedBlockIdRef = useRef<string | null>(null);

  // Sync refs
  useEffect(() => {
    segmentsRef.current = segments;
    blocksRef.current = blocks;
  }, [segments, blocks]);

  useEffect(() => {
    selectedBlockIdRef.current = selectedBlockId;
  }, [selectedBlockId]);

  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);

  // When edits happen, invalidate generated media
  useEffect(() => {
    if (generatedMediaUrl) {
      URL.revokeObjectURL(generatedMediaUrl);
      setGeneratedMediaUrl(null);
    }
  }, [historyIndex]);

  // -- Actions --

  const pushHistory = useCallback((newSegments: TranscriptSegment[], newBlocks: TimelineBlock[]) => {
    setHistory(prev => {
      const newHistory = prev.slice(0, historyIndex + 1);
      return [...newHistory, { segments: newSegments, blocks: newBlocks }];
    });
    setHistoryIndex(prev => prev + 1);
  }, [historyIndex]);

  const handleUndo = useCallback(() => {
    if (historyIndex > 0) {
      setHistoryIndex(prev => prev - 1);
      setSelectedSegmentIds(new Set());
      setSelectedBlockId(null);
    }
  }, [historyIndex]);

  const handleRedo = useCallback(() => {
    if (historyIndex < history.length - 1) {
      setHistoryIndex(prev => prev + 1);
      setSelectedSegmentIds(new Set());
      setSelectedBlockId(null);
    }
  }, [historyIndex, history.length]);

  const handleSegmentChange = useCallback((updatedSegments: TranscriptSegment[]) => {
      pushHistory(updatedSegments, blocksRef.current);
  }, [pushHistory]);

  const handleSplit = useCallback(() => {
    const currentSegments = [...segmentsRef.current];
    const currentBlocks = [...blocksRef.current];
    const time = currentTimeRef.current;
    
    const blockIdx = currentBlocks.findIndex(b => time > b.startTime && time < b.endTime && !b.isDeleted);
    
    if (blockIdx === -1) return; 

    const block = currentBlocks[blockIdx];
    const newBlockA: TimelineBlock = { ...block, id: block.id + '_a', endTime: time };
    const newBlockB: TimelineBlock = { ...block, id: block.id + '_b', startTime: time };
    
    currentBlocks.splice(blockIdx, 1, newBlockA, newBlockB);

    const segIdx = currentSegments.findIndex(s => time > s.startTime && time < s.endTime);
    if (segIdx !== -1) {
        const seg = currentSegments[segIdx];
        const duration = seg.endTime - seg.startTime;
        const ratio = (time - seg.startTime) / duration;
        const splitCharIdx = Math.round(seg.text.length * ratio);
        
        const newSeg1: TranscriptSegment = {
            ...seg,
            id: seg.id + '_split_a_' + Date.now(),
            text: seg.text.substring(0, splitCharIdx),
            endTime: time,
        };
        const newSeg2: TranscriptSegment = {
            ...seg,
            id: seg.id + '_split_b_' + Date.now(),
            text: seg.text.substring(splitCharIdx),
            startTime: time,
        };
        currentSegments.splice(segIdx, 1, newSeg1, newSeg2);
    }

    pushHistory(currentSegments, currentBlocks);
    setSelectedBlockId(null); 
  }, [pushHistory]);

  const handleDeleteBlock = useCallback(() => {
    const currentBlocks = [...blocksRef.current];
    const currentSegments = [...segmentsRef.current];
    const targetId = selectedBlockIdRef.current;

    if (!targetId) return;

    const blockIdx = currentBlocks.findIndex(b => b.id === targetId);
    if (blockIdx === -1) return;

    const targetBlock = currentBlocks[blockIdx];
    const newIsDeleted = true; 
    
    currentBlocks[blockIdx] = { ...targetBlock, isDeleted: newIsDeleted };

    const updatedSegments = currentSegments.map(seg => {
        if (isSegmentInBlock(seg, targetBlock)) {
            return { ...seg, isDeleted: newIsDeleted };
        }
        return seg;
    });

    pushHistory(updatedSegments, currentBlocks);
    setSelectedBlockId(null);
  }, [pushHistory]);


  // -- Keyboard Shortcuts --
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            if (e.shiftKey) handleRedo();
            else handleUndo();
        }
        
        if (e.key.toLowerCase() === 'c') {
            e.preventDefault();
            handleSplit();
        }

        if (e.key === 'Delete' || e.key === 'Backspace') {
             if (selectedBlockIdRef.current) {
                 handleDeleteBlock();
             } 
        }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, handleRedo, handleSplit, handleDeleteBlock]);


  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    const isAudioFile = selectedFile.type.startsWith('audio/');
    setIsAudio(isAudioFile);
    setFile(selectedFile);
    setMediaSrc(URL.createObjectURL(selectedFile));
    setState(EditorState.PROCESSING);
    setErrorMsg("");
    setWaveformData([]);
    setThumbnails([]);
    setHistory([]);
    setHistoryIndex(-1);
    setSelectedSegmentIds(new Set());
    setSelectedBlockId(null);
    setGeneratedMediaUrl(null);

    try {
      getWaveformData(selectedFile, 300).then(setWaveformData);
      if (!isAudioFile) {
        generateVideoThumbnails(selectedFile, 12).then(setThumbnails);
      }

      const segs = await transcribeVideo(selectedFile);
      const lastSeg = segs[segs.length - 1];
      const maxTime = lastSeg ? lastSeg.endTime : 0;
      
      const initialBlocks: TimelineBlock[] = [{
          id: 'block_init',
          startTime: 0,
          endTime: maxTime,
          isDeleted: false
      }];

      setHistory([{ segments: segs, blocks: initialBlocks }]);
      setHistoryIndex(0);
      setState(EditorState.READY);
    } catch (err: any) {
      console.error(err);
      setErrorMsg(err.message || "媒体识别失败，请检查 API Key 或网络");
      setState(EditorState.ERROR);
    }
  };

  const downloadFile = (url: string) => {
    // Native export uses WebM for video and WAV for audio
    const ext = isAudio ? 'wav' : 'webm';
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    a.download = `MeaningCut_Export.${ext}`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
        document.body.removeChild(a);
    }, 100);
  };

  const handleExport = async () => {
    if (generatedMediaUrl) {
        downloadFile(generatedMediaUrl);
        return;
    }

    if (!file) return;
    setIsProcessing(true);
    setProcessingProgress("正在初始化引擎...");
    
    try {
      const url = await exportProcessedVideo(
        file, 
        segmentsRef.current, 
        duration, 
        (msg) => setProcessingProgress(msg)
      );
      setGeneratedMediaUrl(url);
      downloadFile(url);
    } catch (e: any) {
      console.error("Export failed", e);
      alert("生成失败: " + e.message);
    } finally {
      setIsProcessing(false);
      setProcessingProgress("");
    }
  };

  const currentSegments = segments;
  const currentBlocks = blocks;
  const editedDuration = currentSegments.reduce((acc, seg) => acc + (seg.isDeleted ? 0 : (seg.endTime - seg.startTime)), 0);

  return (
    <div className="h-screen w-screen bg-studio-bg text-studio-text flex flex-col font-sans relative">
      
      {isProcessing && (
        <div className="absolute inset-0 z-50 bg-black/80 flex flex-col items-center justify-center backdrop-blur-sm select-none">
           <Loader2 size={48} className="animate-spin text-studio-accent mb-4" />
           <h3 className="text-xl font-semibold text-white">正在生成新视频</h3>
           <p className="text-studio-subtext mt-2 animate-pulse">{processingProgress}</p>
        </div>
      )}

      <header className="h-14 border-b border-studio-border bg-studio-bg flex items-center px-6 justify-between shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-studio-accent rounded flex items-center justify-center text-white">
            <Scissors size={20} />
          </div>
          <h1 className="text-lg font-bold tracking-tight text-white">Meaning Cut <span className="text-xs font-normal text-studio-subtext ml-2">语义剪辑</span></h1>
        </div>
        
        <div className="flex items-center gap-4">
          <label className={`flex items-center gap-2 cursor-pointer bg-studio-panel hover:bg-studio-border text-white px-4 py-1.5 rounded text-sm transition-colors border border-studio-border font-medium ${(state === EditorState.PROCESSING || isProcessing) ? 'opacity-50 pointer-events-none' : ''}`}>
            <Upload size={14} />
            <span>导入素材</span>
            <input 
              type="file" 
              accept="video/*,audio/*" 
              onChange={handleFileUpload} 
              onClick={(e) => (e.target as HTMLInputElement).value = ''}
              className="hidden" 
              disabled={state === EditorState.PROCESSING || isProcessing}
            />
          </label>
        </div>
      </header>

      <main className="flex-1 flex overflow-hidden">
        
        {/* Left Panel: Transcript */}
        <div className="w-[320px] md:w-[380px] lg:w-[420px] h-full flex flex-col border-r border-studio-border bg-studio-panel shrink-0">
           {state === EditorState.IDLE ? (
             <label className="flex-1 flex flex-col items-center justify-center text-studio-subtext gap-4 cursor-pointer hover:bg-studio-bg/50 transition-colors group">
               <div className="w-16 h-16 rounded-full bg-studio-bg border border-studio-border flex items-center justify-center group-hover:border-studio-accent group-hover:text-studio-accent transition-all">
                  <Upload size={32} className="opacity-50 group-hover:opacity-100"/>
               </div>
               <p className="text-sm group-hover:text-studio-text">上传音视频开始识别</p>
               <input 
                  type="file" 
                  accept="video/*,audio/*" 
                  onChange={handleFileUpload} 
                  onClick={(e) => (e.target as HTMLInputElement).value = ''}
                  className="hidden" 
               />
             </label>
           ) : state === EditorState.PROCESSING ? (
             <div className="flex-1 flex flex-col items-center justify-center text-studio-accent gap-4">
               <Loader2 size={32} className="animate-spin" />
               <p className="text-sm text-studio-subtext">AI 正在转录并分析语义...</p>
             </div>
           ) : state === EditorState.ERROR ? (
             <div className="flex-1 flex flex-col items-center justify-center text-red-400 gap-4 px-8 text-center">
               <AlertCircle size={40} />
               <p className="text-sm">{errorMsg}</p>
               <button onClick={() => setState(EditorState.IDLE)} className="mt-4 text-sm underline hover:text-red-300">重试</button>
             </div>
           ) : (
             <TranscriptView 
                segments={currentSegments}
                currentTime={currentTime}
                onSegmentChange={handleSegmentChange}
                onSeek={(t) => setCurrentTime(t)}
                onExportVideo={handleExport}
                isExporting={isProcessing}
                isAudio={isAudio}
                selectedIds={selectedSegmentIds}
                onSelectionChange={(ids) => {
                    setSelectedSegmentIds(ids);
                    if (ids.size > 0) setSelectedBlockId(null);
                }}
             />
           )}
        </div>

        {/* Right Panel */}
        <div className="flex-1 flex flex-col bg-studio-bg min-w-0">
          <div className="flex-1 p-8 flex items-center justify-center bg-[#101012]">
            {mediaSrc ? (
              <div className="w-full max-w-5xl h-full flex flex-col justify-center">
                <VideoPlayer
                  src={mediaSrc}
                  segments={currentSegments}
                  currentTime={currentTime}
                  onTimeUpdate={setCurrentTime}
                  onDurationChange={setDuration}
                  isPlaying={isPlaying}
                  onPlayPause={setIsPlaying}
                  isAudio={isAudio}
                />
              </div>
            ) : (
              <div className="text-studio-subtext text-sm font-mono flex flex-col items-center gap-3 opacity-30">
                <div className="w-20 h-20 border-2 border-dashed border-studio-subtext rounded-lg flex items-center justify-center">
                    <PlayCircle size={32} />
                </div>
                PREVIEW
              </div>
            )}
          </div>

          <div className="h-[200px] border-t border-studio-border bg-studio-panel flex flex-col shrink-0">
             <div className="flex justify-between items-center px-4 py-2 border-b border-studio-border/50 bg-studio-panel">
                 <div className="text-xs text-studio-subtext font-mono space-x-2">
                    <span className="text-studio-text font-bold text-lg">{formatTime(currentTime)}</span>
                    <span>/ {formatTime(duration)}</span>
                 </div>
                 
                 {state === EditorState.READY && (
                    <div className="flex items-center gap-3 text-xs">
                        <span className="text-studio-subtext mr-2">
                            成片时长: <span className="text-studio-accent font-bold text-base ml-1">{formatTime(editedDuration)}</span>
                        </span>
                        
                        <button 
                            onClick={handleExport}
                            disabled={isProcessing}
                            className={`
                              px-4 py-1.5 rounded-sm font-medium flex items-center gap-2 transition-colors border
                              ${generatedMediaUrl 
                                ? 'bg-green-600 hover:bg-green-500 text-white border-transparent shadow-md' 
                                : 'bg-studio-accent hover:bg-studio-accentHover text-white border-transparent shadow-md'
                              }
                              disabled:opacity-50 disabled:cursor-wait
                            `}
                        >
                            {isProcessing ? <Loader2 size={14} className="animate-spin" /> : (generatedMediaUrl ? <Download size={14} /> : <Save size={14} />)}
                            {generatedMediaUrl ? '下载' : '导出'}
                        </button>
                    </div>
                 )}
             </div>
             
             <div className="flex-1 p-4 flex flex-col justify-center overflow-hidden">
                <Timeline 
                    totalDuration={duration}
                    currentTime={currentTime}
                    blocks={currentBlocks}
                    waveformData={waveformData}
                    thumbnails={thumbnails}
                    selectedBlockId={selectedBlockId}
                    onSeek={(t) => setCurrentTime(t)}
                    onSplit={handleSplit}
                    onDeleteBlock={handleDeleteBlock}
                    onSelectBlock={(id) => {
                        setSelectedBlockId(id);
                        if (id) setSelectedSegmentIds(new Set());
                    }}
                    onUndo={handleUndo}
                    onRedo={handleRedo}
                    canUndo={historyIndex > 0}
                    canRedo={historyIndex < history.length - 1}
                />
             </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;