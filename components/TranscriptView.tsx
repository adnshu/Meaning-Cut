import React, { useEffect, useRef } from 'react';
import { TranscriptSegment } from '../types';
import { Download, Scissors, RotateCcw, Type, MousePointerClick } from 'lucide-react';
import { generateSRT } from '../utils/srtGenerator';

interface TranscriptViewProps {
  segments: TranscriptSegment[];
  currentTime: number;
  onSegmentChange: (updatedSegments: TranscriptSegment[]) => void;
  onSeek: (time: number) => void;
  onExportVideo: () => void;
  isExporting: boolean;
  isAudio?: boolean;
  // Selection Props
  selectedIds: Set<string>;
  onSelectionChange: (ids: Set<string>) => void;
}

export const TranscriptView: React.FC<TranscriptViewProps> = ({
  segments,
  currentTime,
  onSegmentChange,
  onSeek,
  onExportVideo,
  isExporting,
  isAudio = false,
  selectedIds,
  onSelectionChange
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  
  const activeSegmentId = segments.find(
    s => currentTime >= s.startTime && currentTime < s.endTime
  )?.id;

  const handleMouseUp = () => {
    const winSelection = window.getSelection();
    if (!winSelection || winSelection.rangeCount === 0 || winSelection.isCollapsed) return;
    
    const range = winSelection.getRangeAt(0);
    const container = containerRef.current;
    
    if (!container || !container.contains(range.commonAncestorContainer)) return;

    const findSegmentIndex = (node: Node | null): number | null => {
      let curr = node;
      while (curr && curr !== container) {
        if (curr instanceof HTMLElement && curr.dataset.segmentIndex) {
          return parseInt(curr.dataset.segmentIndex, 10);
        }
        curr = curr.parentNode;
      }
      return null;
    };

    const startIndex = findSegmentIndex(range.startContainer);
    const endIndex = findSegmentIndex(range.endContainer);

    if (startIndex !== null && endIndex !== null) {
      const start = Math.min(startIndex, endIndex);
      const end = Math.max(startIndex, endIndex);
      const newIds = new Set<string>(); 

      for (let i = start; i <= end; i++) {
        newIds.add(segments[i].id);
      }
      onSelectionChange(newIds);
      winSelection.removeAllRanges();
    }
  };

  const toggleSegmentSelection = (id: string, multiSelect: boolean) => {
    const newSelection = new Set(multiSelect ? selectedIds : []);
    if (newSelection.has(id)) {
      newSelection.delete(id);
    } else {
      newSelection.add(id);
    }
    onSelectionChange(newSelection);
  };

  const handleDelete = () => {
    if (selectedIds.size === 0) return;
    const updated = segments.map(seg => 
      selectedIds.has(seg.id) ? { ...seg, isDeleted: true } : seg
    );
    onSegmentChange(updated);
    onSelectionChange(new Set()); 
  };

  const handleRestore = () => {
    if (selectedIds.size === 0) return;
    const updated = segments.map(seg => 
      selectedIds.has(seg.id) ? { ...seg, isDeleted: false } : seg
    );
    onSegmentChange(updated);
    onSelectionChange(new Set());
  };

  const handleDownloadSRT = () => {
    const srt = generateSRT(segments);
    const blob = new Blob([srt], { type: 'text/srt' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'meaning_cut_subtitle.srt';
    a.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (selectedIds.size > 0) {
        if (e.key === 'Escape') {
          e.preventDefault();
          onSelectionChange(new Set());
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault(); // Prevent navigation back
          handleDelete();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedIds, segments, onSelectionChange, onSegmentChange]); 

  const hasSelection = selectedIds.size > 0;
  const isCJK = (text: string) => /[\u4e00-\u9fa5]/.test(text);

  return (
    <div className="flex flex-col h-full bg-studio-panel border-r border-studio-border outline-none" tabIndex={0}>
      {/* Toolbar */}
      <div className="p-3 border-b border-studio-border flex justify-between items-center bg-studio-panel z-10 sticky top-0 gap-2">
        <h2 className="text-sm font-semibold flex items-center gap-2 text-studio-text whitespace-nowrap">
          <Type size={16} className="text-studio-accent" />
          文案编辑
        </h2>
        
        <div className="flex items-center gap-2">
           <button 
            onClick={handleRestore}
            disabled={!hasSelection}
            className={`p-1.5 rounded transition-colors text-xs flex items-center gap-1
              ${hasSelection 
                ? 'text-emerald-400 hover:bg-emerald-950/30' 
                : 'text-studio-subtext opacity-30 cursor-not-allowed'
              }`}
            title="恢复选中的内容"
          >
            <RotateCcw size={14} /> 恢复
          </button>
          
          <button 
            onClick={handleDelete}
            disabled={!hasSelection}
            className={`p-1.5 rounded transition-colors text-xs flex items-center gap-1
              ${hasSelection 
                ? 'text-red-400 hover:bg-red-950/30' 
                : 'text-studio-subtext opacity-30 cursor-not-allowed'
              }`}
            title="删除选中内容 (Del)"
          >
            <Scissors size={14} /> 删除
          </button>
          
          <div className="w-px h-4 bg-studio-border mx-1"></div>

          <button 
            onClick={handleDownloadSRT}
            className="p-1.5 text-xs text-studio-subtext hover:text-studio-text transition-colors"
            title="导出 SRT 字幕"
          >
            <Download size={14} />
          </button>
        </div>
      </div>

      {/* Text Area */}
      <div 
        ref={containerRef}
        className="flex-1 overflow-y-auto p-4 font-sans text-base leading-relaxed select-text cursor-text"
        onMouseUp={handleMouseUp}
      >
        {segments.length === 0 ? (
           <div className="flex flex-col items-center justify-center h-full text-studio-subtext gap-3 select-none opacity-60">
             <MousePointerClick size={32} />
             <p className="text-sm">导入素材后将生成文案</p>
           </div>
        ) : (
          <div className="text-studio-subtext">
            {segments.map((seg, index) => {
              const isActive = seg.id === activeSegmentId;
              const isSelected = selectedIds.has(seg.id);
              const isWordCJK = isCJK(seg.text);
              
              return (
                <span
                  key={seg.id}
                  data-segment-index={index}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (e.metaKey || e.ctrlKey) {
                      toggleSegmentSelection(seg.id, true);
                    } else if (!window.getSelection()?.toString()) {
                      const newSet = new Set<string>();
                      newSet.add(seg.id);
                      onSelectionChange(newSet);
                      onSeek(seg.startTime);
                    }
                  }}
                  className={`
                    inline rounded-[2px] cursor-pointer transition-colors duration-100 py-0.5
                    ${!isWordCJK ? 'mr-1' : 'mr-0'}
                    ${isActive 
                      ? 'border-b-2 border-studio-accent text-studio-text' 
                      : ''}
                    ${isSelected 
                      ? 'bg-studio-accent text-white' 
                      : seg.isDeleted 
                        ? 'text-zinc-600 line-through decoration-red-900/50 decoration-2' 
                        : 'hover:text-studio-text hover:bg-studio-border/50'}
                  `}
                >
                  {seg.text}
                </span>
              );
            })}
          </div>
        )}
      </div>
      
      {/* Footer Info */}
      <div className="px-3 py-2 bg-studio-panel text-[10px] text-studio-subtext border-t border-studio-border flex justify-between items-center select-none">
        <div className="flex gap-3">
            <span>选中文字以编辑</span>
        </div>
        
        {selectedIds.size > 0 && (
          <span className="text-studio-accent">{selectedIds.size} 字已选</span>
        )}
      </div>
    </div>
  );
};