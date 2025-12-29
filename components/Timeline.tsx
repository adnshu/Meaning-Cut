import React, { useRef, useState, useEffect } from 'react';
import { TimelineBlock } from '../types';
import { Scissors, Trash2, Undo2, Redo2 } from 'lucide-react';

interface TimelineProps {
  totalDuration: number;
  currentTime: number;
  blocks: TimelineBlock[]; // Now operates on Blocks, not segments
  waveformData: number[]; 
  thumbnails: string[];
  
  onSeek: (time: number) => void;
  
  // Actions
  onSplit: () => void;
  onDeleteBlock: () => void;
  onSelectBlock: (id: string | null) => void;
  selectedBlockId: string | null;

  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

export const Timeline: React.FC<TimelineProps> = ({
  totalDuration,
  currentTime,
  blocks,
  waveformData,
  thumbnails,
  onSeek,
  onSplit,
  onDeleteBlock,
  onSelectBlock,
  selectedBlockId,
  onUndo,
  onRedo,
  canUndo,
  canRedo
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  
  // Calculate visible state (Magnetic Timeline: deleted blocks are skipped)
  const activeBlocks = blocks.filter(b => !b.isDeleted);
  const visibleDuration = activeBlocks.reduce((acc, b) => acc + (b.endTime - b.startTime), 0);

  // Helper to map visual X coordinate (0-1) to Actual Source Time
  const getSourceTimeFromClick = (clickPct: number) => {
    const targetVisibleTime = clickPct * visibleDuration;
    
    let currentVisibleTime = 0;
    
    for (const block of activeBlocks) {
      const blockDur = block.endTime - block.startTime;
      if (currentVisibleTime + blockDur >= targetVisibleTime) {
        // It's inside this block
        const offsetInBlock = targetVisibleTime - currentVisibleTime;
        return block.startTime + offsetInBlock;
      }
      currentVisibleTime += blockDur;
    }
    return activeBlocks.length > 0 ? activeBlocks[activeBlocks.length-1].endTime : 0;
  };

  // Helper to calculate Playhead position percentage (0-100) relative to VISIBLE timeline
  const getPlayheadPosition = () => {
    if (visibleDuration === 0) return 0;

    let timeSoFar = 0;
    
    for (const block of activeBlocks) {
        if (currentTime >= block.startTime && currentTime <= block.endTime) {
            const offset = currentTime - block.startTime;
            return ((timeSoFar + offset) / visibleDuration) * 100;
        } else if (currentTime > block.endTime) {
             timeSoFar += (block.endTime - block.startTime);
        }
    }
    // Handle edge case where cursor is exactly at end or past last block
    if (currentTime >= (activeBlocks[activeBlocks.length-1]?.endTime || 0)) {
        return 100;
    }
    
    return (timeSoFar / visibleDuration) * 100;
  };

  const handleSeek = (clientX: number) => {
    if (!containerRef.current || visibleDuration === 0) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(clientX - rect.left, rect.width));
    const percentage = x / rect.width;
    
    const sourceTime = getSourceTimeFromClick(percentage);
    onSeek(sourceTime);
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    handleSeek(e.clientX);
  };

  // Global Drag Listeners
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDragging) {
        e.preventDefault(); 
        handleSeek(e.clientX);
      }
    };
    const handleMouseUp = () => {
      setIsDragging(false);
    };

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, activeBlocks, visibleDuration]);

  return (
    <div className="flex flex-col gap-2 w-full h-full select-none">
        {/* Toolbar */}
        <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-1">
                <button 
                    onClick={onUndo} 
                    disabled={!canUndo}
                    className={`p-1.5 rounded hover:bg-studio-border text-studio-text transition-colors ${!canUndo && 'opacity-30 cursor-not-allowed'}`}
                    title="Undo"
                >
                    <Undo2 size={16} />
                </button>
                <button 
                    onClick={onRedo} 
                    disabled={!canRedo}
                    className={`p-1.5 rounded hover:bg-studio-border text-studio-text transition-colors ${!canRedo && 'opacity-30 cursor-not-allowed'}`}
                    title="Redo"
                >
                    <Redo2 size={16} />
                </button>
            </div>
            
            <div className="flex items-center gap-2">
                 <button 
                    onClick={onSplit} 
                    className="flex items-center gap-2 px-3 py-1.5 bg-studio-panel border border-studio-border rounded hover:bg-studio-border text-studio-text text-xs transition-colors"
                >
                    <Scissors size={14} className="text-studio-accent" />
                    剪断
                </button>
                <button 
                    onClick={onDeleteBlock} 
                    disabled={!selectedBlockId}
                    className={`flex items-center gap-2 px-3 py-1.5 bg-studio-panel border border-studio-border rounded text-xs transition-colors group
                        ${selectedBlockId ? 'hover:bg-red-950/30 hover:border-red-900/50 text-studio-text' : 'opacity-50 cursor-not-allowed text-studio-subtext'}
                    `}
                >
                    <Trash2 size={14} className={selectedBlockId ? 'group-hover:text-red-400' : ''} />
                    删除
                </button>
            </div>
        </div>

        {/* Timeline Track Container (Magnetic) */}
        <div 
            ref={containerRef}
            className={`flex-1 bg-studio-panel rounded-lg relative overflow-hidden border border-studio-border flex ${isDragging ? 'cursor-grabbing' : 'cursor-pointer'}`}
            onMouseDown={handleMouseDown}
        >
            {activeBlocks.length === 0 ? (
                <div className="w-full h-full flex items-center justify-center text-studio-subtext text-xs">
                    Timeline Empty
                </div>
            ) : (
                activeBlocks.map((block) => {
                    const blockDur = block.endTime - block.startTime;
                    const flexBasis = (blockDur / visibleDuration) * 100;
                    const isSelected = selectedBlockId === block.id;

                    return (
                        <div 
                            key={block.id}
                            style={{ flexBasis: `${flexBasis}%` }}
                            className={`
                                h-full relative border-r border-studio-bg shrink-0 overflow-hidden group/block
                                ${isSelected ? 'ring-2 ring-inset ring-studio-accent z-10 bg-studio-accent/10' : 'hover:bg-white/5'}
                            `}
                            onMouseDown={(e) => {
                                // Select block immediately on press
                                onSelectBlock(block.id);
                                // IMPORTANT: Let event bubble so container handleMouseDown fires to start dragging
                            }}
                        >
                            {/* Waveform Slice */}
                            <WaveformSlice 
                                data={waveformData} 
                                totalDuration={totalDuration} 
                                start={block.startTime} 
                                end={block.endTime} 
                            />
                            
                            {/* Hover Highlight Overlay */}
                            <div className="absolute inset-0 opacity-0 group-hover/block:opacity-100 bg-white/5 pointer-events-none transition-opacity" />
                        </div>
                    );
                })
            )}

            {/* Global Playhead Overlay */}
            <div 
                className="absolute top-0 bottom-0 w-px bg-studio-accent z-20 pointer-events-none transition-all duration-75 ease-linear"
                style={{ left: `${getPlayheadPosition()}%` }}
            >
                 <div className="w-0.5 h-full bg-studio-accent shadow-[0_0_10px_rgba(249,115,22,0.8)]" />
                 <div className="w-3 h-3 bg-studio-accent rounded-full -ml-[5px] -mt-1.5 shadow-sm absolute top-0" />
            </div>
        </div>
    </div>
  );
};

// Subcomponent to render just the slice of waveform for this block
const WaveformSlice: React.FC<{ data: number[], totalDuration: number, start: number, end: number }> = ({ data, totalDuration, start, end }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || data.length === 0 || totalDuration === 0) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        canvas.width = rect.width * dpr;
        canvas.height = rect.height * dpr;
        ctx.scale(dpr, dpr);
        
        // Calculate range indices
        const startIndex = Math.floor((start / totalDuration) * data.length);
        const endIndex = Math.floor((end / totalDuration) * data.length);
        const sliceData = data.slice(startIndex, endIndex);
        
        if (sliceData.length === 0) return;

        const width = rect.width;
        const height = rect.height;
        const barWidth = width / sliceData.length;
        const effectiveBarWidth = Math.max(1, barWidth - 0.5); // Tight packing

        ctx.fillStyle = '#71717a'; // Zinc 500
        
        sliceData.forEach((val, i) => {
            const barHeight = val * height * 0.8;
            const x = i * barWidth;
            const y = (height - barHeight) / 2;
            
            ctx.beginPath();
            ctx.roundRect(x, y, effectiveBarWidth, barHeight, 2);
            ctx.fill();
        });

    }, [data, totalDuration, start, end]);

    return <canvas ref={canvasRef} className="w-full h-full pointer-events-none opacity-60" />;
};