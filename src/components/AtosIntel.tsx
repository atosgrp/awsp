import React, { useState, useEffect, useRef } from 'react';
import { 
  Sparkles, Send, Headphones, FileText, Loader2, Play, Pause, Square, 
  Volume2, Globe, ExternalLink, Copy, Check, Trash2, Archive, 
  ShieldCheck, RefreshCw, ChevronDown, Clock, AlertCircle, Undo2,
  Linkedin, X
} from 'lucide-react';
import { User, KnowledgeDoc, LiveBriefing } from '../types';
import { knowledgeService } from '../services/knowledgeService';
import { geminiService } from '../services/geminiService';
import { intelService } from '../services/intelService';
import { audioService } from '../services/audioService';
import { DEFAULT_SITE_CONFIG, siteConfigService } from '../services/siteConfigService';
import { getIdToken } from '../lib/firebase';
import Markdown from 'react-markdown';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'react-hot-toast';

/** Milliseconds between pre-recorded audio brief generations (matches server schedule). */
const AUDIO_BRIEF_INTERVAL_MS = 4 * 60 * 60 * 1000;

function cosineSimilarity(vecA: number[], vecB: number[]) {
  if (!vecA || !vecB || vecA.length !== vecB.length) return 0;
  let dotProduct = 0;
  let mA = 0;
  let mB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    mA += vecA[i] * vecA[i];
    mB += vecB[i] * vecB[i];
  }
  mA = Math.sqrt(mA);
  mB = Math.sqrt(mB);
  return dotProduct / (mA * mB);
}

interface AtosIntelProps {
  user: User;
}

export default function AtosIntel({ user }: AtosIntelProps) {
  const [docs, setDocs] = useState<KnowledgeDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [chatHistory, setChatHistory] = useState<{ role: 'user' | 'ai', text: string, isStatus?: boolean }[]>([]);
  const [isAsking, setIsAsking] = useState(false);
  const [isBriefing, setIsBriefing] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [audioDuration, setAudioDuration] = useState<number | null>(null);
  const [audioProgress, setAudioProgress] = useState(0);
  const [cheatSheetDoc, setCheatSheetDoc] = useState<KnowledgeDoc | null>(null);
  const [cheatSheetText, setCheatSheetText] = useState('');
  const [isGeneratingCheatSheet, setIsGeneratingCheatSheet] = useState(false);
  const [liveUpdates, setLiveUpdates] = useState<LiveBriefing[]>([]);
  const [isLoadingUpdates, setIsLoadingUpdates] = useState(false);
  const [isManageMode, setIsManageMode] = useState(false);
  const [pulseRecap, setPulseRecap] = useState<string>('');
  const [isGeneratingRecap, setIsGeneratingRecap] = useState(false);
  const [lastVisibleDoc, setLastVisibleDoc] = useState<any>(null);
  const [hasMore, setHasMore] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [deletedItem, setDeletedItem] = useState<{ item: LiveBriefing, index: number } | null>(null);
  const [showUndo, setShowUndo] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [generatingLinkedInId, setGeneratingLinkedInId] = useState<string | null>(null);
  const [linkedInPost, setLinkedInPost] = useState<{ id: string, text: string } | null>(null);
  const [audioBriefGeneratedAt, setAudioBriefGeneratedAt] = useState<number | null>(null);
  const [serverHasBrief, setServerHasBrief] = useState<boolean | null>(null);
  const [siteConfig, setSiteConfig] = useState(DEFAULT_SITE_CONFIG);
  
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioBufferSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const startTimeRef = useRef<number>(0);
  const pauseTimeRef = useRef<number>(0);
  const isPausedRef = useRef<boolean>(false);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const progressInterval = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    const unsubscribeDocs = knowledgeService.subscribeToDocs((data) => {
      setDocs(data);
      setLoading(false);
    });
    
    const unsubscribeBriefings = intelService.subscribeToBriefings((data) => {
      setLiveUpdates(prev => {
        // Check for new updates to show toast
        if (data.length > prev.length && prev.length > 0) {
          const newUpdate = data[0];
          // Use a small timeout to move the toast out of the render/state update cycle
          setTimeout(() => {
            toast.success(`Instant AI Insight: ${newUpdate.title}`, {
              icon: '🚀',
              duration: 5000,
              position: 'top-right',
            });
          }, 0);
        }
        return data;
      });
    });
    const unsubscribeSite = siteConfigService.subscribeToSiteConfig(setSiteConfig);

    return () => {
      unsubscribeDocs();
      unsubscribeBriefings();
      unsubscribeSite();
      stopAudio();
      if (progressInterval.current) clearInterval(progressInterval.current);
    };
  }, []);

  // On mount, ensure an audio brief exists; if none, the server generates one immediately.
  useEffect(() => {
    audioService.ensureInitialBrief()
      .then(brief => {
        setServerHasBrief(brief !== null);
        if (brief) setAudioBriefGeneratedAt(brief.generatedAt);
      })
      .catch(() => setServerHasBrief(false));
  }, []);

  useEffect(() => {
    if (liveUpdates.length === 0 && !isLoadingUpdates) {
      fetchInitialUpdates();
    }
  }, [docs]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory]);

  useEffect(() => {
    const fetchRecap = async () => {
      if (liveUpdates.length === 0) return;
      
      // Check cache
      const cachedRecap = localStorage.getItem('atos_pulse_recap');
      const cachedTime = localStorage.getItem('atos_pulse_recap_time');
      const now = Date.now();
      
      if (cachedRecap && cachedTime && now - parseInt(cachedTime) < 30 * 60 * 1000) {
        setPulseRecap(cachedRecap);
        return;
      }

      setIsGeneratingRecap(true);
      try {
        // Only summarize updates from today (since 8:00 AM)
        const today8AM = new Date();
        today8AM.setHours(8, 0, 0, 0);
        const todayUpdates = liveUpdates.filter(u => u.sort_key >= today8AM.getTime());
        
        if (todayUpdates.length > 0) {
          const recap = await geminiService.generatePulseRecap(todayUpdates);
          setPulseRecap(recap);
          localStorage.setItem('atos_pulse_recap', recap);
          localStorage.setItem('atos_pulse_recap_time', now.toString());
        }
      } catch (error) {
        console.error('Failed to generate recap', error);
      } finally {
        setIsGeneratingRecap(false);
      }
    };

    fetchRecap();
  }, [liveUpdates.length]);

  const fetchInitialUpdates = async () => {
    setIsLoadingUpdates(true);
    try {
      const { briefings, lastVisible } = await intelService.getLatestBriefings(10);
      setLiveUpdates(briefings);
      setLastVisibleDoc(lastVisible);
      setHasMore(briefings.length === 10);
    } catch (error) {
      console.error("Failed to fetch live updates", error);
    } finally {
      setIsLoadingUpdates(false);
    }
  };

  const fetchMoreUpdates = async () => {
    if (!hasMore || isLoadingUpdates) return;
    setIsLoadingUpdates(true);
    try {
      const { briefings, lastVisible } = await intelService.getLatestBriefings(10, lastVisibleDoc);
      setLiveUpdates(prev => [...prev, ...briefings]);
      setLastVisibleDoc(lastVisible);
      setHasMore(briefings.length === 10);
    } catch (error) {
      console.error("Failed to fetch more updates", error);
    } finally {
      setIsLoadingUpdates(false);
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      if (user.role === 'admin') {
        // Trigger server-side ingestion; it runs in the background and new
        // articles will arrive automatically via the subscribeToBriefings listener.
        await intelService.triggerIngest();
        toast.success('Ingestion started — new articles will appear shortly');
      } else {
        await fetchInitialUpdates();
        toast.success('Feed updated');
      }
    } catch (error) {
      console.error('Failed to refresh feed', error);
      toast.error('Failed to refresh feed');
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleDeleteItem = async (item: LiveBriefing, index: number) => {
    try {
      setDeletedItem({ item, index });
      setShowUndo(true);
      
      // Optimistic UI update
      setLiveUpdates(prev => prev.filter(u => u.id !== item.id));
      
      // 5 second undo window
      setTimeout(async () => {
        if (deletedItem?.item.id === item.id) {
          await intelService.updateBriefingStatus(item.id, 'deleted');
          const aiAnalysis = await geminiService.analyzeDeletionReason(item, "Manual Admin Deletion");
          await intelService.logModerationAction('delete', item, "Manual Admin Deletion", aiAnalysis);
          setShowUndo(false);
          setDeletedItem(null);
        }
      }, 5000);
    } catch (error) {
      console.error('Failed to delete item', error);
      toast.error('Failed to delete item');
    }
  };

  const handleUndoDelete = () => {
    if (deletedItem) {
      setLiveUpdates(prev => {
        const newUpdates = [...prev];
        newUpdates.splice(deletedItem.index, 0, deletedItem.item);
        return newUpdates;
      });
      setDeletedItem(null);
      setShowUndo(false);
      toast.success('Deletion undone');
    }
  };

  const handleArchiveItem = async (item: LiveBriefing) => {
    try {
      await intelService.updateBriefingStatus(item.id, 'archived');
      setLiveUpdates(prev => prev.filter(u => u.id !== item.id));
      toast.success('Item archived');
    } catch (error) {
      console.error('Failed to archive item', error);
    }
  };

  const handleToggleVerify = async (item: LiveBriefing) => {
    try {
      const newStatus = !item.isVerified;
      await intelService.verifyBriefing(item.id, newStatus);
      setLiveUpdates(prev => prev.map(u => u.id === item.id ? { ...u, isVerified: newStatus } : u));
      toast.success(newStatus ? 'Item verified' : 'Verification removed');
    } catch (error) {
      console.error('Failed to verify item', error);
    }
  };

  const formatPulseTime = (timestamp: number) => {
    const date = new Date(timestamp);
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();
    
    if (isToday) {
      return `Today, ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    }
    return date.toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  const groupUpdatesByDay = (updates: LiveBriefing[]) => {
    const groups: { [key: string]: LiveBriefing[] } = {};
    updates.forEach(u => {
      const day = new Date(u.sort_key).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase();
      if (!groups[day]) groups[day] = [];
      groups[day].push(u);
    });
    return groups;
  };

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || docs.length === 0) return;

    const userQuery = query;
    setQuery('');
    setChatHistory(prev => [...prev, { role: 'user', text: userQuery }]);
    setIsAsking(true);

    try {
      setChatHistory(prev => [...prev, { role: 'ai', text: 'Fetching Latest News...', isStatus: true }]);
      
      // 1. Embedding generation
      console.log('[AtosIntel] Step 1: Generating embedding for query:', userQuery);
      let questionEmbedding: number[];
      try {
        questionEmbedding = await geminiService.embedText(userQuery);
        console.log('[AtosIntel] Embedding generated, dimensions:', questionEmbedding.length, 'non-zero values:', questionEmbedding.filter(v => v !== 0).length);
      } catch (embedError: any) {
        console.error('[AtosIntel] ❌ Embedding generation failed:', embedError?.message || embedError);
        console.error('[AtosIntel] Embedding error code:', embedError?.code);
        console.error('[AtosIntel] Embedding error details:', embedError);
        throw new Error(`[Embedding Error] ${embedError?.message || 'Failed to generate query embedding'}`);
      }

      // 2. Vector search and similarity calculation
      console.log('[AtosIntel] Step 2: Running vector search. Available briefings with embeddings:', liveUpdates.filter(b => b.embedding).length, '/ total:', liveUpdates.length);
      let relevantBriefings: Array<LiveBriefing & { similarity: number }>;
      try {
        relevantBriefings = liveUpdates
          .filter(b => b.embedding)
          .map(b => ({
            ...b,
            similarity: cosineSimilarity(questionEmbedding, b.embedding!)
          }))
          .sort((a, b) => b.similarity - a.similarity)
          .slice(0, 3);
        console.log('[AtosIntel] Top matches:', relevantBriefings.map(b => ({ title: b.title, similarity: b.similarity?.toFixed(4) })));
      } catch (searchError: any) {
        console.error('[AtosIntel] ❌ Vector search failed:', searchError?.message || searchError);
        console.error('[AtosIntel] Vector search error details:', searchError);
        throw new Error(`[Search Error] ${searchError?.message || 'Failed to search knowledge base'}`);
      }

      // 2. RAG Context
      const ragContext = relevantBriefings.map(b => 
        `Title: ${b.title}\nSummary: ${b.summary}\nStrategic Value: ${b.atos_strategic_value}`
      ).join('\n\n');
      console.log('[AtosIntel] RAG context built, length:', ragContext.length, 'chars');

      setChatHistory(prev => {
        const newHistory = [...prev];
        newHistory[newHistory.length - 1] = { role: 'ai', text: 'Drafting Insight...', isStatus: true };
        return newHistory;
      });

      // 3. Gemini API call
      console.log('[AtosIntel] Step 3: Calling Gemini API...');
      let aiResponse: string;
      try {
        aiResponse = await geminiService.askAtosIntel(userQuery, ragContext);
        console.log('[AtosIntel] Gemini response received');
      } catch (apiError: any) {
        console.error('[AtosIntel] ❌ Gemini API call failed:', apiError?.message || apiError);
        throw new Error(`[API Error] ${apiError?.message || 'Failed to call Gemini API'}`);
      }

      setChatHistory(prev => {
        const newHistory = [...prev];
        newHistory[newHistory.length - 1] = { role: 'ai', text: aiResponse };
        return newHistory;
      });
      console.log('[AtosIntel] ✅ Response completed successfully');
    } catch (error: any) {
      console.error('[AtosIntel] ❌ Error in handleAsk:', error?.message || error);
      console.error('[AtosIntel] Error code:', error?.code);
      console.error('[AtosIntel] Full error:', error);

      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      let displayMessage = 'Sorry, I encountered an error while searching the knowledge base.';

      if (errorMessage.startsWith('[Embedding Error]')) {
        displayMessage = `Embedding error: ${errorMessage.replace('[Embedding Error] ', '')}`;
      } else if (errorMessage.startsWith('[Search Error]')) {
        displayMessage = `Knowledge base search error: ${errorMessage.replace('[Search Error] ', '')}`;
      } else if (errorMessage.startsWith('[API Error]')) {
        displayMessage = `AI API error: ${errorMessage.replace('[API Error] ', '')}`;
      } else {
        try {
          const parsedError = JSON.parse(errorMessage);
          if (parsedError.error) {
            displayMessage = `AI Error: ${parsedError.error}`;
          }
        } catch (e) {
          if (errorMessage.includes('permission')) {
            displayMessage = 'Permission denied. Please check your access rights.';
          } else if (errorMessage !== 'Unknown error') {
            displayMessage = `Error: ${errorMessage}`;
          }
        }
      }

      setChatHistory(prev => {
        const newHistory = [...prev];
        if (newHistory[newHistory.length - 1].isStatus) {
          newHistory[newHistory.length - 1] = { role: 'ai', text: displayMessage };
        } else {
          newHistory.push({ role: 'ai', text: displayMessage });
        }
        return newHistory;
      });
    } finally {
      setIsAsking(false);
    }
  };

  const handleBriefMe = async () => {
    setIsBriefing(true);
    setAudioDuration(null);
    setAudioProgress(0);
    setIsPaused(false);
    isPausedRef.current = false;
    
    try {
      // Fetch and play the latest pre-generated audio brief
      const brief = await audioService.getLatestAudioBrief().catch(() => null);
      
      if (brief) {
        const arrayBuffer = await audioService.fetchAudioData(brief.id).catch(() => null);
        if (arrayBuffer) {
          if (!audioContextRef.current) {
            audioContextRef.current = new AudioContext();
          }
          const audioBuffer = await audioContextRef.current.decodeAudioData(arrayBuffer);
          setAudioDuration(audioBuffer.duration);
          setAudioBriefGeneratedAt(brief.generatedAt);
          setServerHasBrief(true);
          playBuffer(audioBuffer);
          return;
        }
      }

      // No pre-generated audio available yet
      toast('Audio brief is being generated. Please try again shortly.', { icon: '🎙️' });
    } catch (error) {
      console.error(error);
      const message = error instanceof Error ? error.message : 'Failed to load audio brief.';
      toast.error(message);
    } finally {
      setIsBriefing(false);
    }
  };

  const playBuffer = (buffer: AudioBuffer, offset: number = 0) => {
    if (!audioContextRef.current) return;

    const source = audioContextRef.current.createBufferSource();
    source.buffer = buffer;
    source.connect(audioContextRef.current.destination);
    
    source.onended = () => {
      if (!isPausedRef.current) {
        setIsPlaying(false);
        setIsPaused(false);
        setAudioProgress(0);
        if (progressInterval.current) clearInterval(progressInterval.current);
      }
    };

    const startTime = audioContextRef.current.currentTime;
    source.start(0, offset);
    audioBufferSourceRef.current = source;
    startTimeRef.current = startTime - offset;
    setIsPlaying(true);
    setIsPaused(false);
    isPausedRef.current = false;

    if (progressInterval.current) clearInterval(progressInterval.current);
    progressInterval.current = setInterval(() => {
      if (audioContextRef.current && !isPausedRef.current) {
        setAudioProgress(audioContextRef.current.currentTime - startTimeRef.current);
      }
    }, 100);
  };

  const togglePausePlay = () => {
    if (!audioContextRef.current || !audioBufferSourceRef.current?.buffer) return;

    if (isPausedRef.current) {
      // Resume
      playBuffer(audioBufferSourceRef.current.buffer, pauseTimeRef.current);
    } else {
      // Pause
      isPausedRef.current = true;
      pauseTimeRef.current = audioContextRef.current.currentTime - startTimeRef.current;
      audioBufferSourceRef.current.stop();
      setIsPaused(true);
      if (progressInterval.current) clearInterval(progressInterval.current);
    }
  };

  const stopAudio = () => {
    if (audioBufferSourceRef.current) {
      audioBufferSourceRef.current.onended = null;
      audioBufferSourceRef.current.stop();
      audioBufferSourceRef.current = null;
    }
    setIsPlaying(false);
    setIsPaused(false);
    isPausedRef.current = false;
    setAudioProgress(0);
    if (progressInterval.current) clearInterval(progressInterval.current);
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const generateCheatSheet = async (doc: KnowledgeDoc) => {
    setCheatSheetDoc(doc);
    setIsGeneratingCheatSheet(true);
    try {
      const text = await geminiService.generateCheatSheet(doc);
      setCheatSheetText(text);
    } catch (error) {
      console.error(error);
      setCheatSheetText('Failed to generate cheat sheet.');
    } finally {
      setIsGeneratingCheatSheet(false);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleGenerateLinkedIn = async (update: LiveBriefing) => {
    setGeneratingLinkedInId(update.id);
    try {
      const post = await geminiService.generateLinkedInPost(update);
      setLinkedInPost({ id: update.id, text: post });
    } catch (error) {
      console.error('Failed to generate LinkedIn post', error);
      toast.error('Failed to generate LinkedIn post');
    } finally {
      setGeneratingLinkedInId(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[calc(100vh-64px)] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#0066A1]" size={48} />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto p-4 md:p-8 min-h-[calc(100vh-64px)] flex flex-col gap-8">
      
      {/* LinkedIn Post Modal */}
      <AnimatePresence>
        {linkedInPost && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl p-6 max-w-2xl w-full shadow-2xl border border-[#DADCE0]"
            >
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2 text-[#0077B5]">
                  <Linkedin size={24} />
                  <h3 className="text-xl font-bold">LinkedIn Post Draft</h3>
                </div>
                <button 
                  onClick={() => setLinkedInPost(null)}
                  className="p-2 hover:bg-[#F1F3F4] rounded-full transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
              
              <div className="bg-[#F8F9FA] rounded-2xl p-6 border border-[#DADCE0] mb-6 max-h-[400px] overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed text-[#202124]">
                {linkedInPost.text}
              </div>
              
              <div className="flex items-center gap-3">
                <button
                  onClick={() => {
                    copyToClipboard(linkedInPost.text, 'linkedin-copy');
                    toast.success('Post copied to clipboard!');
                  }}
                  className="flex-1 bg-[#0066A1] text-white py-3 rounded-xl font-bold hover:bg-[#00558A] transition-all flex items-center justify-center gap-2"
                >
                  <Copy size={18} />
                  Copy to Clipboard
                </button>
                <button
                  onClick={() => setLinkedInPost(null)}
                  className="px-6 py-3 bg-[#F1F3F4] text-[#5F6368] rounded-xl font-bold hover:bg-[#E8EAED] transition-all"
                >
                  Close
                </button>
              </div>
              <p className="text-[10px] text-[#5F6368] mt-4 text-center italic">
                Note: This is an AI-generated draft. Review and edit before posting.
              </p>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Universal Search Bar */}
      <div className="bg-white rounded-3xl p-4 border border-[#DADCE0] shadow-sm">
        <form onSubmit={handleAsk} className="relative">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={docs.length === 0 ? "Upload documents in Admin to start asking..." : "Ask how the latest news intersects with Atos strategy..."}
            disabled={isAsking || docs.length === 0}
            className="w-full pl-6 pr-14 py-5 bg-[#F8F9FA] border border-[#DADCE0] rounded-2xl focus:outline-none focus:ring-4 focus:ring-[#0066A1]/10 focus:border-[#0066A1] transition-all text-xl"
          />
          <button
            type="submit"
            disabled={!query.trim() || isAsking || docs.length === 0}
            className="absolute right-3 top-1/2 -translate-y-1/2 p-3 bg-[#0066A1] text-white rounded-xl hover:bg-[#00558A] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <Send size={20} />
          </button>
        </form>
      </div>

      {/* Audio Brief Section */}
      <div className="bg-white rounded-3xl p-6 border border-[#DADCE0] shadow-sm">
        <div className="flex items-center gap-4 flex-wrap">
          <div className="w-12 h-12 bg-[#E6F0F6] rounded-2xl flex items-center justify-center flex-shrink-0">
            <Headphones className="text-[#0066A1]" size={24} />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-lg font-medium text-[#202124]">Audio Brief</h2>
            <p className="text-sm text-[#5F6368]">
              {serverHasBrief === null
                ? 'Checking for latest brief…'
                : serverHasBrief === false
                ? 'Generating your first brief — check back shortly'
                : audioBriefGeneratedAt
                ? `Generated at ${new Date(audioBriefGeneratedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · Next update at ${new Date(audioBriefGeneratedAt + AUDIO_BRIEF_INTERVAL_MS).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : 'Latest pre-recorded brief ready'}
            </p>
          </div>
          <button
            onClick={isPlaying ? stopAudio : handleBriefMe}
            disabled={isBriefing || serverHasBrief !== true}
            className={`flex items-center gap-2 px-6 py-3 rounded-2xl font-semibold transition-all ${
              isPlaying
                ? 'bg-[#FCE8E6] text-[#C5221F] hover:bg-[#FAD2CF]'
                : 'bg-[#0066A1] text-white hover:bg-[#00558A] disabled:opacity-50 disabled:cursor-not-allowed'
            }`}
          >
            {isBriefing
              ? <Loader2 className="animate-spin" size={20} />
              : isPlaying
              ? <Square size={20} />
              : <Play size={20} fill="currentColor" />}
            {isBriefing ? 'Loading…' : isPlaying ? 'Stop Brief' : 'Play Audio Brief'}
          </button>
        </div>

        {/* Progress bar and controls — only visible during playback */}
        {isPlaying && audioDuration && (
          <div className="mt-4 flex items-center gap-3 bg-[#F8F9FA] px-4 py-3 rounded-xl border border-[#DADCE0]">
            <Volume2 size={16} className="text-[#0066A1] animate-pulse flex-shrink-0" />
            <div className="flex-1 h-2 bg-[#DADCE0] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0066A1] transition-all duration-100 ease-linear"
                style={{ width: `${Math.min(100, (audioProgress / audioDuration) * 100)}%` }}
              />
            </div>
            <span className="text-xs font-medium text-[#5F6368] w-20 text-right flex-shrink-0">
              {formatTime(audioProgress)} / {formatTime(audioDuration)}
            </span>
            <button
              onClick={togglePausePlay}
              className="ml-1 p-1.5 text-[#0066A1] hover:bg-[#E6F0F6] rounded-full transition-colors flex-shrink-0"
              title={isPaused ? 'Resume' : 'Pause'}
            >
              {isPaused ? <Play size={16} fill="currentColor" /> : <Pause size={16} />}
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-col lg:flex-row gap-8">
        {/* Left Column: Documents & Cheat Sheets */}
        <div className="flex-1 flex flex-col gap-6">
          <div className="bg-white rounded-3xl border border-[#DADCE0] shadow-sm overflow-hidden flex flex-col">
            {/* Sticky Pulse Recap Header */}
            <div className="sticky top-0 z-10 bg-white/90 backdrop-blur-md border-b border-[#DADCE0] p-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-lg font-medium text-[#202124] flex items-center gap-2">
                  <Globe size={20} className="text-[#0066A1]" />
                  The Pulse Feed
                </h3>
                <div className="flex items-center gap-2">
                  {user.role === 'admin' && (
                    <button 
                      onClick={() => setIsManageMode(!isManageMode)}
                      className={`text-xs px-3 py-1.5 rounded-full font-medium transition-all ${
                        isManageMode ? 'bg-[#0066A1] text-white' : 'bg-[#F1F3F4] text-[#5F6368] hover:bg-[#E8EAED]'
                      }`}
                    >
                      {isManageMode ? 'Exit Manage' : 'Manage Feed'}
                    </button>
                  )}
                  <button 
                    onClick={handleRefresh}
                    disabled={isRefreshing}
                    className="p-2 text-[#5F6368] hover:bg-[#F1F3F4] rounded-full transition-all"
                    title="Refresh Feed"
                  >
                    <RefreshCw size={18} className={isRefreshing ? 'animate-spin' : ''} />
                  </button>
                </div>
              </div>

              {/* AI Recap */}
              <div className="bg-[#F8F9FA] rounded-xl p-3 border border-[#E8EAED]">
                <div className="flex items-center gap-2 mb-1">
                  <Sparkles size={14} className="text-[#0066A1]" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#0066A1]">The Pulse Recap (Today)</span>
                </div>
                {isGeneratingRecap ? (
                  <div className="flex items-center gap-2 text-[#5F6368]">
                    <Loader2 size={12} className="animate-spin" />
                    <span className="text-xs italic">Analyzing breaking news...</span>
                  </div>
                ) : (
                  <p className="text-xs text-[#202124] leading-relaxed font-medium">
                    {pulseRecap || `Monitoring the pulse of ${siteConfig.eventName} for Atos strategic opportunities.`}
                  </p>
                )}
              </div>
            </div>
            
            <div className="flex-1 overflow-y-auto max-h-[600px] p-4 space-y-8 custom-scrollbar" onScroll={(e) => {
              const target = e.target as HTMLDivElement;
              if (target.scrollHeight - target.scrollTop === target.clientHeight) {
                fetchMoreUpdates();
              }
            }}>
              {isLoadingUpdates && liveUpdates.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-[#5F6368]">
                  <Loader2 className="animate-spin mb-2 text-[#0066A1]" size={32} />
                  <span className="text-sm">Initializing Intelligence Hub...</span>
                </div>
              ) : liveUpdates.length === 0 ? (
                <div className="text-center py-12">
                  <AlertCircle size={48} className="mx-auto text-[#DADCE0] mb-4" />
                  <p className="text-sm text-[#5F6368]">No live updates available. Pull to refresh.</p>
                </div>
              ) : (
                Object.entries(groupUpdatesByDay(liveUpdates)).map(([day, updates]) => (
                  <div key={day} className="space-y-4">
                    <div className="sticky top-0 z-[5] bg-white py-2">
                      <h4 className="text-[10px] font-bold text-[#5F6368] tracking-[0.2em] border-b border-[#DADCE0] pb-1">{day}</h4>
                    </div>
                    {updates.map((update, idx) => {
                      const relevantDoc = update.relevantDocId ? docs.find(d => d.id === update.relevantDocId) : null;
                      const isJustIn = Date.now() - update.sort_key < 60 * 60 * 1000;
                      
                      return (
                        <motion.div 
                          key={update.id}
                          layout
                          initial={{ opacity: 0, x: -20 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: 100 }}
                          className="relative group"
                        >
                          <div className={`p-4 bg-[#F8F9FA] rounded-2xl border ${update.isVerified ? 'border-[#0066A1]/30 bg-white' : 'border-[#DADCE0]'} flex flex-col gap-4 transition-all hover:shadow-md`}>
                            <div className="flex justify-between items-start gap-4">
                              <div className="flex-1">
                                <div className="flex items-center gap-2 mb-1">
                                  {isJustIn && (
                                    <span className="bg-[#C5221F] text-white text-[9px] font-bold px-1.5 py-0.5 rounded uppercase animate-pulse">Just In</span>
                                  )}
                                  {update.isVerified && (
                                    <span className="bg-[#0066A1] text-white text-[9px] font-bold px-1.5 py-0.5 rounded flex items-center gap-0.5">
                                      <ShieldCheck size={10} /> ATOS VERIFIED
                                    </span>
                                  )}
                                  <span className="text-[10px] text-[#5F6368] flex items-center gap-1">
                                    <Clock size={10} /> {formatPulseTime(update.sort_key)}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <h4 className="font-bold text-[#202124] text-base leading-tight">{update.title}</h4>
                                  <button
                                    onClick={() => handleGenerateLinkedIn(update)}
                                    disabled={generatingLinkedInId === update.id}
                                    className="flex-shrink-0 p-1.5 text-[#0077B5] hover:bg-[#0077B5]/10 rounded-md transition-all flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider"
                                    title="Generate LinkedIn Post"
                                  >
                                    {generatingLinkedInId === update.id ? (
                                      <Loader2 size={14} className="animate-spin" />
                                    ) : (
                                      <Linkedin size={14} />
                                    )}
                                    Post
                                  </button>
                                </div>
                                <p className="text-sm text-[#5F6368] leading-relaxed">{update.summary}</p>
                              </div>

                              {isManageMode && (
                                <div className="flex flex-col gap-2">
                                  <button 
                                    onClick={() => handleToggleVerify(update)}
                                    className={`p-2 rounded-lg transition-all ${update.isVerified ? 'bg-[#0066A1] text-white' : 'bg-white border border-[#DADCE0] text-[#5F6368] hover:bg-[#E6F0F6]'}`}
                                    title="Verify Item"
                                  >
                                    <ShieldCheck size={18} />
                                  </button>
                                  <button 
                                    onClick={() => handleArchiveItem(update)}
                                    className="p-2 bg-white border border-[#DADCE0] text-[#5F6368] hover:bg-[#F1F3F4] rounded-lg transition-all"
                                    title="Archive Item"
                                  >
                                    <Archive size={18} />
                                  </button>
                                  <button 
                                    onClick={() => handleDeleteItem(update, idx)}
                                    className="p-2 bg-[#FCE8E6] text-[#C5221F] hover:bg-[#FAD2CF] rounded-lg transition-all"
                                    title="Delete Item"
                                  >
                                    <Trash2 size={18} />
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* Strategy Section */}
                            <div className="bg-[#0066A1] text-white p-3 rounded-xl shadow-inner">
                              <h5 className="text-[10px] font-bold uppercase tracking-wider mb-1 opacity-80">Atos Strategy (So-What)</h5>
                              <p className="text-xs leading-relaxed font-medium">{update.atos_strategic_value}</p>
                            </div>

                            {/* Outreach Section */}
                            <div className="bg-[#E6F0F6] border border-[#0066A1]/20 p-3 rounded-xl relative group/icebreaker">
                              <h5 className="text-[10px] font-bold uppercase tracking-wider mb-1 text-[#0066A1] opacity-80">Outreach Icebreaker</h5>
                              <p className="text-xs italic text-[#202124] pr-8 leading-relaxed">"{update.outreach_icebreaker_text}"</p>
                              <button 
                                onClick={() => copyToClipboard(update.outreach_icebreaker_text, update.id)}
                                className="absolute right-2 top-2 p-1.5 text-[#0066A1] hover:bg-white rounded-md transition-all opacity-0 group-hover/icebreaker:opacity-100"
                                title="Copy Icebreaker"
                              >
                                {copiedId === update.id ? <Check size={14} /> : <Copy size={14} />}
                              </button>
                            </div>

                            <div className="flex items-center justify-between mt-1">
                              <a href={update.url} target="_blank" rel="noopener noreferrer" className="text-xs text-[#0066A1] font-medium hover:underline flex items-center gap-1">
                                Read original source <ExternalLink size={12} />
                              </a>
                              {relevantDoc && (
                                <button 
                                  onClick={() => generateCheatSheet(relevantDoc)}
                                  className="text-xs bg-white border border-[#DADCE0] text-[#0066A1] px-3 py-1.5 rounded-full hover:bg-[#E6F0F6] transition-all flex items-center gap-1 font-medium shadow-sm"
                                >
                                  <Sparkles size={12} />
                                  Offering: {relevantDoc.title}
                                </button>
                              )}
                            </div>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                ))
              )}

              {hasMore && liveUpdates.length > 0 && (
                <div className="flex justify-center py-4">
                  <button 
                    onClick={fetchMoreUpdates}
                    disabled={isLoadingUpdates}
                    className="text-sm text-[#0066A1] font-medium flex items-center gap-2 hover:underline"
                  >
                    {isLoadingUpdates ? <Loader2 size={16} className="animate-spin" /> : <ChevronDown size={16} />}
                    Load More Intelligence
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="bg-white rounded-3xl p-6 border border-[#DADCE0] shadow-sm">
            <h3 className="text-lg font-medium text-[#202124] mb-4 flex items-center gap-2">
              <FileText size={20} className="text-[#0066A1]" />
              The Foundation (Atos Docs)
            </h3>
            
            {docs.length === 0 ? (
              <p className="text-sm text-[#5F6368] text-center py-4">No documents available.</p>
            ) : (
              <div className="space-y-3 max-h-[200px] overflow-y-auto pr-2">
                {docs.map(doc => (
                  <div key={doc.id} className="flex items-center justify-between p-3 bg-[#F8F9FA] rounded-xl border border-[#DADCE0]">
                    <div className="flex-1 min-w-0 pr-2">
                      <p className="text-sm font-medium text-[#202124] truncate" title={doc.title}>{doc.title}</p>
                    </div>
                    <button
                      onClick={() => generateCheatSheet(doc)}
                      className="p-1.5 text-[#0066A1] hover:bg-[#E6F0F6] rounded-lg transition-colors flex-shrink-0"
                      title="Generate Cheat Sheet"
                    >
                      <Sparkles size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cheat Sheet Area */}
          {cheatSheetDoc && (
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-white rounded-3xl p-6 border border-[#DADCE0] shadow-sm flex-1 flex flex-col"
            >
              <h3 className="text-lg font-medium text-[#202124] mb-2 flex items-center gap-2">
                <Sparkles size={20} className="text-[#0066A1]" />
                Cheat Sheet
              </h3>
              <p className="text-xs text-[#5F6368] mb-4 truncate">For: {cheatSheetDoc.title}</p>
              
              <div className="flex-1 overflow-y-auto bg-[#F8F9FA] rounded-xl p-4 border border-[#DADCE0]">
                {isGeneratingCheatSheet ? (
                  <div className="h-full flex flex-col items-center justify-center text-[#5F6368]">
                    <Loader2 className="animate-spin mb-2 text-[#0066A1]" size={24} />
                    <span className="text-sm">Analyzing document...</span>
                  </div>
                ) : (
                  <div className="markdown-body text-sm">
                    <Markdown>{cheatSheetText}</Markdown>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </div>

        {/* Right Column: Chat & Audio */}
        <div className="lg:w-96 flex flex-col gap-6">
          <div className="bg-white rounded-3xl p-6 border border-[#DADCE0] shadow-sm flex flex-col h-[600px]">
            <div className="flex flex-col gap-4 mb-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-[#E6F0F6] rounded-xl flex items-center justify-center">
                    <Sparkles className="text-[#0066A1]" size={24} />
                  </div>
                  <div>
                    <h2 className="text-xl font-medium text-[#202124]">Strategy Intersection</h2>
                    <p className="text-sm text-[#5F6368]">AI-powered analysis of news vs. Atos offerings</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto mb-4 space-y-4 pr-2">
              {chatHistory.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-[#5F6368] px-4">
                  <Sparkles size={48} className="text-[#DADCE0] mb-4" />
                  <p className="font-medium text-[#202124] mb-2">How does the news affect Atos?</p>
                  <p className="text-sm max-w-sm">Ask me how today's Google Cloud updates intersect with our Sovereign Cloud or GenAI security strategy.</p>
                </div>
              ) : (
                chatHistory.map((msg, idx) => (
                  <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[80%] rounded-2xl p-4 ${
                      msg.role === 'user' 
                        ? 'bg-[#0066A1] text-white rounded-br-sm' 
                        : 'bg-[#F1F3F4] text-[#202124] rounded-bl-sm'
                    }`}>
                      {msg.role === 'ai' ? (
                        <div className="markdown-body text-sm">
                          <Markdown>{msg.text}</Markdown>
                        </div>
                      ) : (
                        <p className="text-sm">{msg.text}</p>
                      )}
                    </div>
                  </div>
                ))
              )}
              {isAsking && (
                <div className="flex justify-start">
                  <div className="bg-[#F1F3F4] rounded-2xl rounded-bl-sm p-4 flex items-center gap-2">
                    <Loader2 className="animate-spin text-[#0066A1]" size={16} />
                    <span className="text-sm text-[#5F6368]">Searching knowledge base...</span>
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>
          </div>
        </div>
      </div>
      {/* Undo Snackbar */}
      {showUndo && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50 bg-[#202124] text-white px-6 py-4 rounded-2xl shadow-2xl flex items-center gap-4 animate-in fade-in slide-in-from-bottom-4">
          <div className="flex items-center gap-2">
            <AlertCircle size={20} className="text-[#FAD2CF]" />
            <span className="text-sm font-medium">Item removed from feed</span>
          </div>
          <button 
            onClick={handleUndoDelete}
            className="text-[#8AB4F8] hover:text-white text-sm font-bold flex items-center gap-1 transition-colors"
          >
            <Undo2 size={16} /> UNDO
          </button>
        </div>
      )}
    </div>
  );
}
