import React, { useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import type { LeverageNode } from '../simulation/leverageTree';
import { TeamIcon } from './TeamLogo';
import type { Team } from '../types';
import { clsx } from 'clsx';
import { X, Twitter, Share2, Download } from 'lucide-react';

// Convert data URL to File object for Web Share API
const dataUrlToFile = async (dataUrl: string, filename: string): Promise<File> => {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    return new File([blob], filename, { type: 'image/png' });
};

// Check if on iOS device (iPhone/iPad) - Mac Safari supports share but download is better UX
const isIOSDevice = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);

// Try native share on iOS only, otherwise download directly
const shareOrDownload = async (dataUrl: string, filename: string, title?: string): Promise<void> => {
    // Only attempt native share on iOS devices
    if (isIOSDevice()) {
        try {
            const file = await dataUrlToFile(dataUrl, filename);
            
            // Check if Web Share API supports file sharing
            if (navigator.canShare?.({ files: [file] })) {
                await navigator.share({
                    files: [file],
                    title: title ?? filename,
                });
                return;
            }
        } catch (err) {
            // Share was cancelled or failed - fall through to download
            console.log('Share cancelled or unavailable:', err);
        }
    }
    
    // Direct download for Mac/desktop or as fallback
    const link = document.createElement('a');
    link.download = filename;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
};

interface Props {
    rootNode: LeverageNode;
    team: Team;
    onClose: () => void;
    /** 'capture' renders only the win/loss cards for automated screenshotting */
    mode?: 'interactive' | 'capture';
    /** Shown in the footer as the simulation count used to compute this tree */
    simCount?: number;
}

export const LeverageTreeExport: React.FC<Props> = ({ rootNode, team, onClose, mode = 'interactive', simCount }) => {
    // Check if we should split (4 games = 3 levels of grandchildren)
    const shouldSplit = !!rootNode.winBranch && !!rootNode.winBranch.winBranch && !!rootNode.winBranch.winBranch.winBranch;
    const canScenarioCards = !!rootNode.winBranch && !!rootNode.lossBranch;
    
    const mainRef = useRef<HTMLDivElement>(null);
    const winRef = useRef<HTMLDivElement>(null);
    const lossRef = useRef<HTMLDivElement>(null);
    const [isGenerating, setIsGenerating] = useState(false);

    const handleDownload = async () => {
        setIsGenerating(true);
        try {
            const options = { 
                cacheBust: true, 
                pixelRatio: 2,
                skipAutoScale: true,
                style: {
                    fontFamily: 'Georgia, "Times New Roman", serif'
                }
            };
            
            if (shouldSplit && winRef.current && lossRef.current) {
                // Generate BOTH images first
                console.log('Generating Win scenario image...');
                const winDataUrl = await toPng(winRef.current, options);
                
                console.log('Generating Loss scenario image...');
                const lossDataUrl = await toPng(lossRef.current, options);
                
                // Share/download both images
                const winFilename = `${team.name.replace(/\s+/g, '_')}_If_Win.png`;
                const lossFilename = `${team.name.replace(/\s+/g, '_')}_If_Loss.png`;
                
                console.log('Sharing/downloading Win image...');
                await shareOrDownload(winDataUrl, winFilename, `${team.name} - If Win`);
                
                // Small delay between shares for better UX
                await new Promise(r => setTimeout(r, 300));
                
                console.log('Sharing/downloading Loss image...');
                await shareOrDownload(lossDataUrl, lossFilename, `${team.name} - If Loss`);
                
                console.log('Both images processed');
                
            } else if (mainRef.current) {
                // Share/download single full tree
                console.log('Generating image from visible tree...');
                const dataUrl = await toPng(mainRef.current, options);
                const filename = `${team.name.replace(/\s+/g, '_')}_Playoff_Leverage.png`;
                await shareOrDownload(dataUrl, filename, `${team.name} Playoff Leverage`);
                console.log('Image processed');
            } else {
                console.error('No ref found to capture');
                alert('Could not find element to capture. Please try again.');
            }
        } catch (err) {
            console.error('Failed to generate image', err);
            alert(`Failed to generate image: ${err}`);
        } finally {
            setIsGenerating(false);
        }
    };
    
    // Check if native sharing is likely available (for button text)
    // Only enable on iPhone/iPad, not Mac - Mac Safari supports canShare but download is better UX
    const canNativeShare = isIOSDevice() && 'canShare' in navigator;
    
    // Helper to render a card for split scenarios
    const renderSplitCard = (
        ref: React.RefObject<HTMLDivElement | null>,
        node: LeverageNode,
        scenarioLabel: React.ReactNode,
        scenarioOdds: number,
        testId?: string
    ) => (
        <div 
            ref={ref}
            data-testid={testId}
            className="bg-[#fdfbf7] p-4 sm:p-8 rounded-lg shadow-lg inline-block min-w-max"
            style={{ 
                backgroundImage: `url("data:image/svg+xml,%3Csvg width='100' height='100' viewBox='0 0 100 100' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100' height='100' filter='url(%23noise)' opacity='0.08'/%3E%3C/svg%3E")`,
                fontFamily: '"Georgia", "Times New Roman", serif'
            }}
        >
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4 sm:mb-8 border-b-2 border-slate-800 pb-3 sm:pb-4 gap-3">
                <div className="flex items-center gap-3 sm:gap-4">
                    <TeamIcon url={team.logo} name={team.name} size="lg" />
                    <div>
                        <h1 className="text-xl sm:text-3xl font-bold text-slate-900 uppercase tracking-tight">
                            {team.name}
                        </h1>
                        <h2 className="text-sm sm:text-xl text-slate-600 italic">
                            {scenarioLabel}
                        </h2>
                    </div>
                </div>
                <div className="text-left sm:text-right flex sm:flex-col items-center sm:items-end gap-2 sm:gap-0">
                    <div className="text-xs sm:text-sm font-bold text-slate-500 uppercase tracking-wider">
                        Scenario Odds
                    </div>
                    <div className={clsx(
                        "text-2xl sm:text-4xl font-bold",
                        scenarioOdds > 0.5 ? "text-green-700" : "text-slate-700"
                    )}>
                        {(Math.floor(scenarioOdds * 10000) / 100).toFixed(2)}%
                    </div>
                </div>
            </div>

            {/* Tree Diagram - show rest of tree */}
            <div className="flex flex-row items-stretch gap-4 sm:gap-8 overflow-x-auto">
                <NodeComponent node={node} isRoot={true} hideRootProb={true} />
            </div>
            
            {/* Footer */}
            <div className="mt-4 sm:mt-8 pt-3 sm:pt-4 border-t border-slate-300 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 text-slate-500 text-xs sm:text-sm font-sans">
                <div className="flex flex-col">
                    <span className="font-bold">https://nfl-playoff-sim.app</span>
                    <span className="text-[9px] sm:text-[10px] uppercase tracking-wider opacity-70">Open Source NFL Playoff Simulator</span>
                </div>
                <div className="flex flex-col items-start sm:items-end gap-0.5">
                <div className="flex items-center gap-1.5">
                    <Twitter size={14} fill="currentColor" className="opacity-70" />
                    <span>@aayushfromspace</span>
                    </div>
                    {typeof simCount === 'number' && simCount > 0 && (
                        <span className="text-[8px] sm:text-[9px] opacity-60 italic">
                            Based on {simCount.toLocaleString()} simulations
                        </span>
                    )}
                </div>
            </div>
        </div>
    );
    
    // Helper to render main full tree card
    const renderMainCard = (
        ref: React.RefObject<HTMLDivElement | null>,
        node: LeverageNode
    ) => (
        <div 
            ref={ref}
            className="bg-[#fdfbf7] p-4 sm:p-8 rounded-lg shadow-lg inline-block min-w-max"
            style={{ 
                backgroundImage: `url("data:image/svg+xml,%3Csvg width='100' height='100' viewBox='0 0 100 100' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100' height='100' filter='url(%23noise)' opacity='0.08'/%3E%3C/svg%3E")`,
                fontFamily: '"Georgia", "Times New Roman", serif'
            }}
        >
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4 sm:mb-8 border-b-2 border-slate-800 pb-3 sm:pb-4 gap-3">
                <div className="flex items-center gap-3 sm:gap-4">
                    <TeamIcon url={team.logo} name={team.name} size="lg" />
                    <div>
                        <h1 className="text-xl sm:text-3xl font-bold text-slate-900 uppercase tracking-tight">
                            {team.name}
                        </h1>
                        <h2 className="text-sm sm:text-xl text-slate-600 italic">
                            Playoff Odds
                        </h2>
                    </div>
                </div>
                <div className="text-left sm:text-right flex sm:flex-col items-center sm:items-end gap-2 sm:gap-0">
                    <div className="text-xs sm:text-sm font-bold text-slate-500 uppercase tracking-wider">
                        Current Odds
                    </div>
                    <div className={clsx(
                        "text-2xl sm:text-4xl font-bold",
                        node.playoffProb > 0.5 ? "text-green-700" : "text-slate-700"
                    )}>
                        {(Math.floor(node.playoffProb * 10000) / 100).toFixed(2)}%
                    </div>
                </div>
            </div>

            {/* Tree Diagram */}
            <div className="flex flex-row items-stretch gap-4 sm:gap-8 overflow-x-auto">
                <NodeComponent node={node} isRoot={true} hideRootProb={true} />
            </div>
            
            {/* Footer */}
            <div className="mt-4 sm:mt-8 pt-3 sm:pt-4 border-t border-slate-300 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 text-slate-500 text-xs sm:text-sm font-sans">
                <div className="flex flex-col">
                    <span className="font-bold">https://nfl-playoff-sim.app</span>
                    <span className="text-[9px] sm:text-[10px] uppercase tracking-wider opacity-70">Open Source NFL Playoff Simulator</span>
                </div>
                <div className="flex flex-col items-start sm:items-end gap-0.5">
                <div className="flex items-center gap-1.5">
                    <Twitter size={14} fill="currentColor" className="opacity-70" />
                    <span>@aayushfromspace</span>
                    </div>
                    {typeof simCount === 'number' && simCount > 0 && (
                        <span className="text-[8px] sm:text-[9px] opacity-60 italic">
                            Based on {simCount.toLocaleString()} simulations
                        </span>
                    )}
                </div>
            </div>
        </div>
    );

    // Capture mode: render only the win/loss scenario cards in-flow for screenshotting
    if (mode === 'capture') {
        if (!canScenarioCards || !rootNode.winBranch || !rootNode.lossBranch) {
            return (
                <div className="p-8 bg-slate-100 text-sm text-slate-600">
                    No win/loss scenario cards available for this team.
                </div>
            );
        }

        return (
            <div className="p-8 bg-slate-100 overflow-auto flex flex-col items-center gap-6">
                {renderSplitCard(
                    winRef,
                    rootNode.winBranch,
                    <span className="flex items-center gap-1 sm:gap-2 flex-wrap">
                        If <span className="text-green-600 font-bold not-italic">WIN</span> vs {rootNode.opponentName}
                    </span>,
                    rootNode.winBranch.playoffProb,
                    "graphics-win"
                )}
                {renderSplitCard(
                    lossRef,
                    rootNode.lossBranch,
                    <span className="flex items-center gap-1 sm:gap-2 flex-wrap">
                        If <span className="text-red-600 font-bold not-italic">LOSS</span> vs {rootNode.opponentName}
                    </span>,
                    rootNode.lossBranch.playoffProb,
                    "graphics-loss"
                )}
            </div>
        );
    }

    return (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/50 backdrop-blur-sm p-2 sm:p-4 overflow-auto">
            <div className="bg-white rounded-xl shadow-2xl w-full sm:max-w-max max-h-full overflow-auto flex flex-col">
                <div className="p-3 sm:p-4 border-b border-slate-200 flex justify-between items-center sticky top-0 bg-white z-10">
                    <h3 className="text-base sm:text-lg font-bold text-slate-800">Playoff Leverage Tree</h3>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={handleDownload}
                            disabled={isGenerating}
                            className="flex items-center gap-1.5 px-3 sm:px-4 py-2 bg-blue-600 text-white text-xs sm:text-sm font-bold rounded-lg hover:bg-blue-700 disabled:opacity-50"
                        >
                            {canNativeShare ? <Share2 size={16} /> : <Download size={16} />}
                            {isGenerating 
                                ? 'Generating...' 
                                : canNativeShare 
                                    ? (shouldSplit ? 'Save' : 'Save')
                                    : (shouldSplit ? 'Download 2 Images' : 'Download Image')
                            }
                        </button>
                        <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600">
                            <X size={20} />
                        </button>
                    </div>
                </div>

                <div className="p-4 sm:p-8 bg-slate-100 overflow-auto flex-1 flex flex-col items-center gap-4 sm:gap-8">
                    {/* Swipe hint for mobile */}
                    <p className="text-xs text-slate-400 sm:hidden text-center">
                        👆 Swipe left/right to see full tree
                    </p>
                    
                    {/* Scrollable container for tree cards */}
                    <div className="w-full overflow-x-auto pb-2">
                    {renderMainCard(mainRef, rootNode)}
                    </div>
                    
                    {/* Split mode hint */}
                    {shouldSplit && (
                        <p className="text-xs sm:text-sm text-slate-500 text-center">
                            📥 Download will include 2 separate images (Win/Loss scenarios)
                                </p>
                    )}
                            </div>
                
                {/* Hidden container for split cards - positioned off-screen but rendered for capture */}
                {shouldSplit && rootNode.winBranch && rootNode.lossBranch && (
                    <div 
                        aria-hidden="true"
                        style={{ 
                            position: 'fixed',
                            left: '-9999px',
                            top: 0,
                            visibility: 'visible',
                            pointerEvents: 'none'
                        }}
                    >
                            {renderSplitCard(
                                winRef, 
                                rootNode.winBranch, 
                            <span className="flex items-center gap-1 sm:gap-2 flex-wrap">
                                    If <span className="text-green-600 font-bold not-italic">WIN</span> vs {rootNode.opponentName}
                                </span>,
                            rootNode.winBranch.playoffProb,
                            "graphics-win"
                            )}
                        <div style={{ marginTop: '16px' }}>
                            {renderSplitCard(
                                lossRef, 
                                rootNode.lossBranch, 
                                <span className="flex items-center gap-1 sm:gap-2 flex-wrap">
                                    If <span className="text-red-600 font-bold not-italic">LOSS</span> vs {rootNode.opponentName}
                                </span>,
                                rootNode.lossBranch.playoffProb,
                                "graphics-loss"
                            )}
                        </div>
                    </div>
                    )}
            </div>
        </div>
    );
};

const NodeComponent: React.FC<{ node: LeverageNode; isRoot?: boolean; hideRootProb?: boolean }> = ({ node, isRoot, hideRootProb }) => {
    return (
        <div className="flex flex-row items-center">
            {/* Current State: Show Probability Node unless hidden */}
            <div className="flex flex-col items-center z-10 relative">
                {!hideRootProb && (
                    <>
                        {isRoot && (
                            <div className="text-[8px] sm:text-[10px] font-bold text-slate-400 uppercase mb-1 tracking-wider">Start</div>
                        )}
                        <ProbBox prob={node.playoffProb} isRoot={isRoot} />
                    </>
                )}
                
                {/* Horizontal Output Stub */}
                {!hideRootProb && (node.winBranch || node.lossBranch) && (
                    <div className="absolute left-full top-1/2 -translate-y-1/2 w-2 sm:w-4 h-0.5 bg-slate-300" />
                )}
            </div>
            
            {/* Branches */}
            {(node.winBranch || node.lossBranch) && (
                <div className={clsx("flex flex-col relative", !hideRootProb && "ml-2 sm:ml-4")}>
                    {/* Win Path */}
                    {node.winBranch && (
                        <div className="flex flex-row items-center relative pb-1.5 sm:pb-3">
                             {/* Connector Lines */}
                             <div className="w-2 sm:w-4 self-stretch relative">
                                 {/* Horizontal Stub */}
                                 <div className="absolute top-1/2 w-full h-0.5 bg-slate-300" />
                                 {/* Vertical Line (Down) */}
                                 <div className="absolute top-1/2 bottom-0 left-0 w-0.5 bg-slate-300" />
                             </div>
                             
                             <Edge label="WIN" week={node.week} opponent={node.opponentName} logo={node.opponentLogo} type="win" />
                             <NodeComponent node={node.winBranch} />
                        </div>
                    )}
                    
                    {/* Loss Path */}
                    {node.lossBranch && (
                        <div className="flex flex-row items-center relative pt-1.5 sm:pt-3">
                             {/* Connector Lines */}
                             <div className="w-2 sm:w-4 self-stretch relative">
                                 {/* Horizontal Stub */}
                                 <div className="absolute top-1/2 w-full h-0.5 bg-slate-300" />
                                 {/* Vertical Line (Up) */}
                                 <div className="absolute top-0 bottom-1/2 left-0 w-0.5 bg-slate-300" />
                             </div>
                             
                            <Edge label="LOSS" week={node.week} opponent={node.opponentName} logo={node.opponentLogo} type="loss" />
                            <NodeComponent node={node.lossBranch} />
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

const Edge: React.FC<{ label: string; week?: number; opponent?: string; logo?: string; type: 'win' | 'loss' }> = ({ week, opponent, logo, type }) => {
    return (
        <div className="flex flex-col items-center mx-0.5 sm:mx-1 w-16 sm:w-24 relative group">
             {/* Line */}
             <div className={clsx("h-0.5 sm:h-1 w-full absolute top-1/2 -mt-0.5 -z-10", type === 'win' ? "bg-green-200" : "bg-red-200")} />
             
             {/* Badge */}
             <div className={clsx(
                "w-9 h-9 sm:w-12 sm:h-12 rounded-full border-2 bg-white z-10 shadow-sm flex items-center justify-center relative",
                type === 'win' ? "border-green-400 shadow-green-100" : "border-red-400 shadow-red-100"
             )}>
                {/* Outcome Badge */}
                <div className={clsx(
                    "absolute -top-1.5 -right-1.5 sm:-top-2 sm:-right-2 w-4 h-4 sm:w-5 sm:h-5 rounded-full flex items-center justify-center text-[7px] sm:text-[9px] font-bold border text-white shadow-sm",
                    type === 'win' ? "bg-green-500 border-green-600" : "bg-red-500 border-red-600"
                )}>
                    {type === 'win' ? 'W' : 'L'}
                </div>

                {logo ? (
                     <TeamIcon url={logo} name={opponent || ''} size="sm" />
                ) : (
                    <span className="text-[7px] sm:text-[8px] font-bold text-slate-500">{opponent?.substring(0, 3)}</span>
                )}
             </div>
             <div className="text-[7px] sm:text-[9px] font-bold text-slate-400 mt-0.5 sm:mt-1 uppercase tracking-wider">Wk {week}</div>
        </div>
    );
};

const ProbBox: React.FC<{ prob: number; isRoot?: boolean }> = ({ prob, isRoot }) => {
    const val = prob * 100;
    
    // Nodes: 2 sig figs (integers). Truncate/floor generally.
    let display = Math.floor(val);

    // Never show 0% if there is a chance (> 0)
    if (prob > 0 && display === 0) {
        display = 1;
    }
    
    // Never show 100% unless it is strictly 1 (handled by floor, but good to be sure)
    // If prob is 1.0, floor is 100. If 0.999, floor is 99.

    return (
        <div className={clsx(
            "rounded-xl flex flex-col items-center justify-center border-2 shadow-md transition-all relative overflow-hidden bg-white",
            isRoot ? "w-14 h-14 sm:w-20 sm:h-20 text-sm sm:text-lg" : "w-10 h-10 sm:w-14 sm:h-14 text-[10px] sm:text-xs",
            display > 90 ? "border-green-500 text-green-800" :
            display > 50 ? "border-blue-500 text-blue-800" :
            display > 10 ? "border-orange-500 text-orange-800" :
            "border-red-500 text-red-800"
        )}>
             {/* Background tint */}
             <div className={clsx(
                 "absolute inset-0 opacity-10",
                 display > 90 ? "bg-green-500" :
                 display > 50 ? "bg-blue-500" :
                 display > 10 ? "bg-orange-500" :
                 "bg-red-500"
             )} />
             
            <span className="font-bold relative z-10">
                {display}<span className="text-[0.8em]">%</span>
            </span>
        </div>
    );
};

