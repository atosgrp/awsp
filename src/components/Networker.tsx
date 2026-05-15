import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Plus, Camera, Edit3, Mic, X, Star, Save, ExternalLink, Loader2, Search, Upload, Sparkles, Mail, Send, Edit2, Trash2, Globe, Linkedin } from 'lucide-react';
import { User, Lead, KnowledgeDoc, LiveBriefing } from '../types';
import { leadService } from '../services/leadService';
import { geminiService } from '../services/geminiService';
import { knowledgeService } from '../services/knowledgeService';
import { intelService } from '../services/intelService';
import { DEFAULT_SITE_CONFIG, siteConfigService } from '../services/siteConfigService';
import { Html5Qrcode } from 'html5-qrcode';

interface NetworkerProps {
  user: User;
}

const AREAS_OF_INTEREST = [
  'AI/GenAI',
  'Security',
  'Cloud Migration',
  'Edge',
  'Sovereign Cloud'
];

const ATOS_ANCHORS = [
  "Legacy to AI (Bridging fragmented data estates to AI-ready platforms)",
  "Sovereignty by Design (Security and compliance for regulated environments)",
  "Safe Modernization (Modernizing mission-critical apps without the risk)",
  "The Power of We (13-year Google partnership + 3,000 certifications)"
];

const ICEBREAKER_STYLES = [
  "The Visionary (future-looking)",
  "The Operator (efficiency-focused)",
  "The Specialist (technical/security focused)"
];

export default function Networker({ user }: NetworkerProps) {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [showFabMenu, setShowFabMenu] = useState(false);
  const [view, setView] = useState<'list' | 'scan' | 'manual' | 'review' | 'followup'>('list');
  
  const [currentLead, setCurrentLead] = useState<Partial<Lead>>({});
  const [isProcessing, setIsProcessing] = useState(false);
  const [knowledgeDocs, setKnowledgeDocs] = useState<KnowledgeDoc[]>([]);
  const [draftEmail, setDraftEmail] = useState('');
  const [isDrafting, setIsDrafting] = useState(false);
  const [isWeaving, setIsWeaving] = useState(false);
  const [leadToDelete, setLeadToDelete] = useState<string | null>(null);
  const [liveUpdates, setLiveUpdates] = useState<LiveBriefing[]>([]);
  const [siteConfig, setSiteConfig] = useState(DEFAULT_SITE_CONFIG);
  
  const [draftIcebreaker, setDraftIcebreaker] = useState<string>('');
  const [isGeneratingIcebreaker, setIsGeneratingIcebreaker] = useState(false);
  const [currentAnchorIndex, setCurrentAnchorIndex] = useState(0);
  const [currentStyleIndex, setCurrentStyleIndex] = useState(0);

  useEffect(() => {
    loadLeads();
    let unsubscribe: (() => void) | undefined;
    const unsubscribeSite = siteConfigService.subscribeToSiteConfig(setSiteConfig);
    const initDocs = async () => {
      unsubscribe = await loadDocs();
    };
    initDocs();
    return () => {
      if (unsubscribe) unsubscribe();
      unsubscribeSite();
    };
  }, [user.id]);

  const loadDocs = async () => {
    try {
      const docs = await knowledgeService.getAllDocs();
      setKnowledgeDocs(docs);
      
      // Subscribe to live updates from Firestore
      const unsubscribe = intelService.subscribeToBriefings((updates) => {
        setLiveUpdates(updates);
      });
      
      return unsubscribe;
    } catch (error) {
      console.error('Failed to load docs', error);
    }
  };

  const handleDraftFollowUp = async (lead: Lead) => {
    setCurrentLead(lead);
    setView('followup');
    setIsDrafting(true);
    setDraftEmail('');
    setDraftIcebreaker('');
    try {
      const email = await geminiService.draftFollowUpEmail(lead, knowledgeDocs, liveUpdates, user);
      setDraftEmail(email);
    } catch (error) {
      console.error('Failed to draft email', error);
      setDraftEmail('Error drafting email. Please try again.');
    } finally {
      setIsDrafting(false);
    }
  };

  const handleSendEmail = () => {
    const subject = encodeURIComponent(`Following up from ${siteConfig.eventName} - Atos`);
    const body = encodeURIComponent(draftEmail);
    window.location.href = `mailto:${currentLead.email}?subject=${subject}&body=${body}`;
    setView('list');
  };

  const handleGenerateIcebreaker = async (forceNew: boolean = false) => {
    if (!currentLead.areasOfInterest || currentLead.areasOfInterest.length === 0 || liveUpdates.length === 0) {
      alert("No relevant intel found for this lead's interests.");
      return;
    }

    setIsGeneratingIcebreaker(true);
    setDraftIcebreaker('');
    try {
      let newAnchorIndex = currentAnchorIndex;
      let newStyleIndex = currentStyleIndex;

      if (forceNew) {
        newAnchorIndex = (currentAnchorIndex + 1) % ATOS_ANCHORS.length;
        newStyleIndex = (currentStyleIndex + 1) % ICEBREAKER_STYLES.length;
        setCurrentAnchorIndex(newAnchorIndex);
        setCurrentStyleIndex(newStyleIndex);
      }

      const anchor = ATOS_ANCHORS[newAnchorIndex];
      const style = ICEBREAKER_STYLES[newStyleIndex];

      const icebreaker = await geminiService.generateDynamicIcebreaker(currentLead, liveUpdates, anchor, style);
      setDraftIcebreaker(icebreaker);
    } catch (error) {
      console.error('Failed to generate icebreaker', error);
    } finally {
      setIsGeneratingIcebreaker(false);
    }
  };

  const handleWeaveIcebreaker = async () => {
    if (!draftIcebreaker) return;
    setIsWeaving(true);
    try {
      const newEmail = await geminiService.weaveIntelIntoEmail(draftEmail, draftIcebreaker);
      setDraftEmail(newEmail);
      setDraftIcebreaker(''); // Clear after weaving
    } catch (error) {
      console.error('Failed to weave intel', error);
    } finally {
      setIsWeaving(false);
    }
  };

  const loadLeads = async () => {
    setLoading(true);
    try {
      const data = await leadService.getLeadsForUser(user.id);
      setLeads(data);
    } catch (error) {
      console.error('Failed to load leads', error);
    } finally {
      setLoading(false);
    }
  };

  const startScan = () => {
    setView('scan');
    setShowFabMenu(false);
    setCurrentLead({});
  };

  const startManual = () => {
    setView('manual');
    setShowFabMenu(false);
    setCurrentLead({
      atosOwner: user.displayName || user.email,
      atosOwnerId: user.id,
      areasOfInterest: [],
      heatRating: 0
    });
  };

  const handleDeleteLead = async (leadId: string) => {
    try {
      await leadService.deleteLead(leadId);
      await loadLeads();
      setLeadToDelete(null);
    } catch (error) {
      console.error('Failed to delete lead', error);
      // alert('Failed to delete lead. Please try again.');
    }
  };

  const handleSaveLead = async () => {
    setIsProcessing(true);
    try {
      const leadToSave = {
        ...currentLead,
        atosOwner: user.displayName || user.email,
        atosOwnerId: user.id,
        capturedOn: currentLead.capturedOn || Date.now(),
        firstName: currentLead.firstName || '',
        lastName: currentLead.lastName || '',
        title: currentLead.title || '',
        company: currentLead.company || '',
        email: currentLead.email || '',
        phone: currentLead.phone || '',
        areasOfInterest: currentLead.areasOfInterest || [],
        heatRating: currentLead.heatRating || 0,
        voiceNote: currentLead.voiceNote || '',
        linkedInUrl: currentLead.linkedInUrl || '',
        badgePhotoUrl: currentLead.badgePhotoUrl || ''
      } as Lead;

      if (currentLead.id) {
        await leadService.updateLead(currentLead.id, leadToSave);
      } else {
        await leadService.createLead(leadToSave);
        
        // Webhook for high value leads
        if (leadToSave.heatRating >= 4) {
          try {
            // In a real app, this would be a real Google Chat webhook URL
            const webhookUrl = import.meta.env.VITE_CHAT_WEBHOOK_URL;
            if (webhookUrl) {
              await fetch(webhookUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  text: `🔥 High-Value Lead Captured!\n*Owner:* ${leadToSave.atosOwner}\n*Lead:* ${leadToSave.firstName} ${leadToSave.lastName} (${leadToSave.company})\n*Interest:* ${leadToSave.areasOfInterest.join(', ')}\n*Rating:* ${leadToSave.heatRating}/5`
                })
              });
            }
          } catch (e) {
            console.error('Webhook failed', e);
          }
        }
      }

      await loadLeads();
      setView('list');
    } catch (error) {
      console.error('Failed to save lead', error);
      alert('Failed to save lead. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-4 md:p-8 relative min-h-[calc(100vh-64px)]">
      {view === 'list' && (
        <>
          <div className="flex justify-between items-center mb-8">
            <div>
               <h1 className="text-3xl font-medium text-[#202124]">Atos Networker</h1>
               <p className="text-[#5F6368]">{`Your captured leads from ${siteConfig.eventName}`}</p>
            </div>
          </div>

          {loading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="animate-spin text-[#0066A1]" size={40} />
            </div>
          ) : leads.length === 0 ? (
            <div className="text-center py-16 bg-white rounded-3xl border border-[#DADCE0]">
              <div className="w-16 h-16 bg-[#E6F0F6] text-[#0066A1] rounded-full flex items-center justify-center mx-auto mb-4">
                <Search size={32} />
              </div>
              <h3 className="text-xl font-medium text-[#202124] mb-2">No leads yet</h3>
              <p className="text-[#5F6368]">Tap the + button to capture your first lead.</p>
            </div>
          ) : (
            <div className="grid gap-4">
              {leads.map(lead => (
                <div key={lead.id} className="bg-white border border-[#DADCE0] rounded-2xl p-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 hover:shadow-md transition-shadow">
                  <div className="flex items-center gap-4">
                    {(lead.badgeThumbnailUrl || lead.badgePhotoUrl) && (
                      <img src={lead.badgeThumbnailUrl || lead.badgePhotoUrl} alt="Badge" className="w-16 h-16 rounded-full object-cover border border-[#DADCE0] shrink-0" />
                    )}
                    <div>
                      <h3 className="text-xl font-medium text-[#202124]">{lead.firstName} {lead.lastName}</h3>
                      <p className="text-[#5F6368]">{lead.title ? `${lead.title} at ` : ''}{lead.company} • {lead.email}</p>
                      <div className="flex gap-2 mt-3 flex-wrap">
                        {lead.areasOfInterest.map(area => (
                          <span key={area} className="px-2.5 py-1 bg-[#F1F3F4] text-[#3C4043] text-xs font-medium rounded-full">
                            {area}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleDraftFollowUp(lead)}
                        className="p-2 text-[#0066A1] hover:bg-[#E6F0F6] rounded-full transition-colors"
                        title="Instant Follow-up"
                      >
                        <Sparkles size={20} />
                      </button>
                      <button
                        onClick={() => {
                          setCurrentLead(lead);
                          setView('manual');
                        }}
                        className="p-2 text-[#5F6368] hover:bg-[#F1F3F4] rounded-full transition-colors"
                        title="Edit Lead"
                      >
                        <Edit2 size={20} />
                      </button>
                      <button
                        onClick={() => setLeadToDelete(lead.id)}
                        className="p-2 text-red-500 hover:bg-red-50 rounded-full transition-colors"
                        title="Delete Lead"
                      >
                        <Trash2 size={20} />
                      </button>
                      <div className="flex text-[#FBBC05]">
                        {[1, 2, 3, 4, 5].map(star => (
                          <Star key={star} size={16} fill={star <= lead.heatRating ? 'currentColor' : 'none'} className={star <= lead.heatRating ? '' : 'text-[#DADCE0]'} />
                        ))}
                      </div>
                    </div>
                    {lead.linkedInUrl && (
                      <a href={lead.linkedInUrl} target="_blank" rel="noreferrer" className="p-2 text-[#0066A1] hover:bg-[#E6F0F6] rounded-full transition-colors">
                        <Linkedin size={20} />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* FAB */}
          <div className="fixed bottom-8 right-8 z-50 flex flex-col items-end gap-4">
            <AnimatePresence>
              {showFabMenu && (
                <motion.div
                  initial={{ opacity: 0, y: 20, scale: 0.8 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 20, scale: 0.8 }}
                  className="flex flex-col gap-3"
                >
                  <button
                    onClick={startScan}
                    className="flex items-center gap-3 bg-white text-[#3C4043] px-6 py-3 rounded-full shadow-lg border border-[#DADCE0] hover:bg-[#F8F9FA] transition-colors font-medium"
                  >
                    <Camera size={20} className="text-[#0066A1]" />
                    Scan Badge/Card
                  </button>
                  <button
                    onClick={startManual}
                    className="flex items-center gap-3 bg-white text-[#3C4043] px-6 py-3 rounded-full shadow-lg border border-[#DADCE0] hover:bg-[#F8F9FA] transition-colors font-medium"
                  >
                    <Edit3 size={20} className="text-[#0066A1]" />
                    Enter Manually
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
            <button
              onClick={() => setShowFabMenu(!showFabMenu)}
              className="w-16 h-16 bg-[#0066A1] text-white rounded-full shadow-xl flex items-center justify-center hover:bg-[#00558A] transition-colors"
            >
              <Plus size={32} className={`transition-transform duration-300 ${showFabMenu ? 'rotate-45' : ''}`} />
            </button>
          </div>
        </>
      )}

      {view === 'followup' && (
        <div className="bg-white rounded-3xl p-6 md:p-8 border border-[#DADCE0] shadow-sm max-w-2xl mx-auto">
          <div className="flex justify-between items-center mb-6">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-[#E6F0F6] rounded-xl flex items-center justify-center">
                <Sparkles className="text-[#0066A1]" size={24} />
              </div>
              <div>
                <h2 className="text-xl font-medium text-[#202124]">Instant Follow-up</h2>
                <p className="text-sm text-[#5F6368]">Drafting email for {currentLead.firstName} {currentLead.lastName}</p>
              </div>
            </div>
            <button onClick={() => setView('list')} className="p-2 hover:bg-[#F1F3F4] rounded-full"><X size={20} /></button>
          </div>

          {isDrafting ? (
            <div className="flex flex-col items-center justify-center py-12 text-[#5F6368]">
              <Loader2 className="animate-spin mb-4 text-[#0066A1]" size={40} />
              <p>Gemini is crafting the perfect email...</p>
              <p className="text-xs mt-2 text-center max-w-sm">Combining their interests with Atos Intel and your voice notes.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {draftIcebreaker ? (
                <div className="bg-[#E6F0F6] p-4 rounded-xl border border-[#0066A1]">
                  <div className="flex justify-between items-start mb-2">
                    <p className="text-xs font-semibold text-[#0066A1] uppercase tracking-wider">Strategic Icebreaker</p>
                    <div className="flex gap-2">
                      <button 
                        onClick={() => handleGenerateIcebreaker(true)}
                        disabled={isGeneratingIcebreaker}
                        className="text-[#0066A1] hover:bg-[#D3E3F1] p-1 rounded-md transition-colors flex items-center gap-1 text-xs font-medium"
                      >
                        {isGeneratingIcebreaker ? <Loader2 className="animate-spin" size={14} /> : <Sparkles size={14} />}
                        Re-roll
                      </button>
                    </div>
                  </div>
                  <p className="text-sm text-[#202124] italic mb-3">"{draftIcebreaker}"</p>
                  <div className="flex justify-between items-center">
                    <div className="text-[10px] text-[#5F6368] flex gap-2">
                      <span className="bg-white px-2 py-1 rounded border border-[#DADCE0]">{ICEBREAKER_STYLES[currentStyleIndex].split(' ')[0]}</span>
                      <span className="bg-white px-2 py-1 rounded border border-[#DADCE0] truncate max-w-[150px]">{ATOS_ANCHORS[currentAnchorIndex].split(' (')[0]}</span>
                    </div>
                    <button 
                      onClick={handleWeaveIcebreaker}
                      disabled={isWeaving}
                      className="bg-[#0066A1] text-white px-3 py-1.5 rounded-lg text-xs font-medium hover:bg-[#00558A] transition-colors flex items-center gap-1"
                    >
                      {isWeaving ? <Loader2 className="animate-spin" size={14} /> : <Edit2 size={14} />}
                      Insert into Email
                    </button>
                  </div>
                </div>
              ) : (
                <button 
                  onClick={() => handleGenerateIcebreaker(false)}
                  disabled={isGeneratingIcebreaker || liveUpdates.length === 0}
                  className="w-full py-2 px-4 bg-[#F8F9FA] border border-[#0066A1] text-[#0066A1] rounded-xl text-sm font-medium hover:bg-[#E6F0F6] transition-colors flex items-center justify-center gap-2"
                >
                  {isGeneratingIcebreaker ? <Loader2 className="animate-spin" size={16} /> : <Globe size={16} />}
                  Generate Strategic Icebreaker
                </button>
              )}

              <div className="bg-[#F8F9FA] p-4 rounded-xl border border-[#DADCE0]">
                <p className="text-sm font-medium text-[#5F6368] mb-1">To: {currentLead.email}</p>
                <p className="text-sm font-medium text-[#5F6368]">{`Subject: Following up from ${siteConfig.eventName} - Atos`}</p>
              </div>
              
              <textarea
                value={draftEmail}
                onChange={(e) => setDraftEmail(e.target.value)}
                className="w-full h-64 p-4 bg-white border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none resize-none"
              />

              <div className="flex gap-4 mt-4">
                <button 
                  onClick={() => handleDraftFollowUp(currentLead as Lead)} 
                  className="flex-1 py-3 text-[#0066A1] font-medium bg-[#E6F0F6] hover:bg-[#D3E3F1] rounded-xl transition-colors flex items-center justify-center gap-2"
                >
                  <Sparkles size={18} />
                  Regenerate
                </button>
                <button 
                  onClick={handleSendEmail} 
                  className="flex-1 py-3 bg-[#0066A1] text-white font-medium rounded-xl hover:bg-[#00558A] transition-colors shadow-md flex items-center justify-center gap-2"
                >
                  <Send size={18} />
                  Send via Email
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {view === 'scan' && (
        <ScannerView 
          onCancel={() => setView('list')} 
          onCapture={(data) => {
            setCurrentLead({ ...currentLead, ...data });
            setView('review');
          }} 
        />
      )}

      {view === 'manual' && (
        <ManualEntryView 
          lead={currentLead}
          onChange={(updates) => setCurrentLead(prev => ({ ...prev, ...(typeof updates === 'function' ? updates(prev) : updates) }))}
          onCancel={() => setView('list')}
          onNext={() => setView('review')}
        />
      )}

      {view === 'review' && (
        <ReviewView
          lead={currentLead}
          onChange={(updates) => setCurrentLead(prev => ({ ...prev, ...(typeof updates === 'function' ? updates(prev) : updates) }))}
          onCancel={() => setView('list')}
          onSave={handleSaveLead}
          isProcessing={isProcessing}
        />
      )}

      {/* Delete Confirmation Modal */}
      {leadToDelete && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full">
            <h3 className="text-xl font-medium text-[#202124] mb-2">Delete Lead?</h3>
            <p className="text-[#5F6368] mb-6">Are you sure you want to delete this lead? This action cannot be undone.</p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setLeadToDelete(null)}
                className="px-4 py-2 text-[#5F6368] font-medium hover:bg-[#F1F3F4] rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => handleDeleteLead(leadToDelete)}
                className="px-4 py-2 bg-red-500 text-white font-medium rounded-xl hover:bg-red-600 transition-colors"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// --- Subcomponents ---

function ScannerView({ onCancel, onCapture }: { onCancel: () => void, onCapture: (data: any) => void }) {
  const [isProcessing, setIsProcessing] = useState(false);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsProcessing(true);

    try {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const dataUrl = reader.result as string;
        const base64data = dataUrl.split(',')[1];
        const data = await geminiService.extractContactFromImage(base64data, file.type);
        onCapture({ ...data, badgePhotoUrl: dataUrl });
      };
      reader.readAsDataURL(file);
    } catch (err) {
      console.error(err);
      setIsProcessing(false);
    }
  };

  return (
    <div className="bg-white rounded-3xl p-6 border border-[#DADCE0] shadow-sm max-w-md mx-auto">
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-xl font-medium text-[#202124]">Scan Badge or Card</h2>
        <button onClick={onCancel} className="p-2 hover:bg-[#F1F3F4] rounded-full"><X size={20} /></button>
      </div>
      
      <div className="relative rounded-2xl overflow-hidden bg-[#F8F9FA] aspect-[3/4] mb-6 flex flex-col items-center justify-center border-2 border-dashed border-[#DADCE0]">
        {isProcessing ? (
          <div className="flex flex-col items-center gap-4">
            <Loader2 className="animate-spin text-[#0066A1]" size={40} />
            <p className="text-[#5F6368] font-medium">Extracting details...</p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4 p-6 text-center">
            <div className="w-16 h-16 bg-[#E6F0F6] text-[#0066A1] rounded-full flex items-center justify-center">
              <Camera size={32} />
            </div>
            <div>
              <p className="text-[#202124] font-medium mb-1">Take a photo</p>
              <p className="text-sm text-[#5F6368]">Capture a badge or business card to automatically extract contact info.</p>
            </div>
          </div>
        )}
      </div>

      <label className="w-full py-4 bg-[#0066A1] text-white rounded-xl font-medium flex items-center justify-center gap-2 cursor-pointer hover:bg-[#00558A] transition-colors">
        <Camera size={20} />
        Take Photo
        <input type="file" accept="image/*" capture="environment" className="hidden" onChange={handleImageUpload} disabled={isProcessing} />
      </label>
    </div>
  );
}

function ManualEntryView({ lead, onChange, onCancel, onNext }: { lead: Partial<Lead>, onChange: (updates: Partial<Lead> | ((prev: Partial<Lead>) => Partial<Lead>)) => void, onCancel: () => void, onNext: () => void }) {
  
  const [recordingField, setRecordingField] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const startRecording = async (field: string) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = async () => {
        const mimeType = mediaRecorder.mimeType || 'audio/webm';
        const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
        const reader = new FileReader();
        reader.readAsDataURL(audioBlob);
        reader.onloadend = async () => {
          const base64data = (reader.result as string).split(',')[1];
          try {
            const text = await geminiService.transcribeAudio(base64data, mimeType);
            onChange(prev => ({ [field]: text.trim() }));
          } catch (e) {
            console.error('Transcription failed', e);
          }
          setRecordingField(null);
        };
      };

      mediaRecorder.start();
      setRecordingField(field);
    } catch (err) {
      console.error("Microphone access denied", err);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream.getTracks().forEach(t => t.stop());
    }
  };

  const renderField = (label: string, field: keyof Lead) => (
    <div className="space-y-1">
      <label className="text-xs font-bold text-[#5F6368] uppercase ml-1">{label}</label>
      <div className="relative">
        <input
          type="text"
          value={(lead[field] as string) || ''}
          onChange={(e) => onChange({ [field]: e.target.value })}
          className="w-full pl-4 pr-12 py-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
        />
        <button
          onMouseDown={() => startRecording(field)}
          onMouseUp={stopRecording}
          onMouseLeave={stopRecording}
          onTouchStart={() => startRecording(field)}
          onTouchEnd={stopRecording}
          className={`absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full transition-colors ${
            recordingField === field ? 'bg-red-100 text-red-600' : 'text-[#5F6368] hover:bg-[#E6F0F6] hover:text-[#0066A1]'
          }`}
        >
          <Mic size={18} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="bg-white rounded-3xl p-6 md:p-8 border border-[#DADCE0] shadow-sm">
      <div className="flex justify-between items-center mb-8">
        <h2 className="text-2xl font-medium text-[#202124]">Manual Entry</h2>
        <button onClick={onCancel} className="p-2 hover:bg-[#F1F3F4] rounded-full"><X size={20} /></button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
        {renderField("First Name", "firstName")}
        {renderField("Last Name", "lastName")}
        {renderField("Title", "title")}
        {renderField("Company", "company")}
        {renderField("Email", "email")}
        {renderField("Phone", "phone")}
      </div>

      <div className="flex gap-4">
        <button onClick={onCancel} className="flex-1 py-3 text-[#5F6368] font-medium hover:bg-[#F1F3F4] rounded-xl transition-colors">
          Cancel
        </button>
        <button onClick={onNext} className="flex-1 py-3 bg-[#0066A1] text-white font-medium rounded-xl hover:bg-[#00558A] transition-colors shadow-md">
          Next: Review & Enrich
        </button>
      </div>
    </div>
  );
}

function ReviewView({ lead, onChange, onCancel, onSave, isProcessing }: { lead: Partial<Lead>, onChange: (updates: Partial<Lead> | ((prev: Partial<Lead>) => Partial<Lead>)) => void, onCancel: () => void, onSave: () => void, isProcessing: boolean }) {
  const [isSearchingLinkedIn, setIsSearchingLinkedIn] = useState(false);
  const [isRecordingNote, setIsRecordingNote] = useState(false);
  const [isEditingContact, setIsEditingContact] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (!lead.linkedInUrl && lead.firstName && lead.company) {
      searchLinkedIn();
    }
  }, []);

  const searchLinkedIn = async () => {
    setIsSearchingLinkedIn(true);
    try {
      const url = await geminiService.searchLinkedIn(lead.firstName || '', lead.lastName || '', lead.company || '');
      if (url) {
        onChange({ linkedInUrl: url });
      }
    } catch (e) {
      console.error('LinkedIn search failed', e);
    } finally {
      setIsSearchingLinkedIn(false);
    }
  };

  const toggleArea = (area: string) => {
    const current = lead.areasOfInterest || [];
    if (current.includes(area)) {
      onChange({ areasOfInterest: current.filter(a => a !== area) });
    } else {
      onChange({ areasOfInterest: [...current, area] });
    }
  };

  const toggleRecordingNote = async () => {
    if (isRecordingNote) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
        mediaRecorderRef.current.stream.getTracks().forEach(t => t.stop());
      }
      setIsRecordingNote(false);
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mediaRecorder = new MediaRecorder(stream);
        mediaRecorderRef.current = mediaRecorder;
        audioChunksRef.current = [];

        mediaRecorder.ondataavailable = (e) => {
          if (e.data.size > 0) audioChunksRef.current.push(e.data);
        };

        mediaRecorder.onstop = async () => {
          const mimeType = mediaRecorder.mimeType || 'audio/webm';
          const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
          const reader = new FileReader();
          reader.readAsDataURL(audioBlob);
          reader.onloadend = async () => {
            const base64data = (reader.result as string).split(',')[1];
            try {
              const text = await geminiService.transcribeAudio(base64data, mimeType);
              // Use a functional update to avoid stale state
              onChange(prev => ({ voiceNote: (prev.voiceNote ? prev.voiceNote + '\n' : '') + text.trim() }));
            } catch (e) {
              console.error('Transcription failed', e);
            }
          };
        };

        mediaRecorder.start();
        setIsRecordingNote(true);
      } catch (err) {
        console.error("Microphone access denied", err);
      }
    }
  };

  return (
    <div className="bg-white rounded-3xl p-6 md:p-8 border border-[#DADCE0] shadow-sm">
      <div className="flex justify-between items-center mb-8">
        <h2 className="text-2xl font-medium text-[#202124]">Review & Enrich</h2>
        <button onClick={onCancel} className="p-2 hover:bg-[#F1F3F4] rounded-full"><X size={20} /></button>
      </div>

      <div className="bg-[#F8F9FA] rounded-2xl p-6 mb-8 border border-[#DADCE0] flex flex-col md:flex-row gap-6 items-start">
        {lead.badgePhotoUrl && (
          <img src={lead.badgePhotoUrl} alt="Badge" className="w-24 h-24 rounded-xl object-cover border border-[#DADCE0] shrink-0" />
        )}
        <div className="flex-1">
          <div className="flex justify-between items-center mb-3 gap-3">
            <h3 className="text-xl font-medium text-[#202124]">{lead.firstName} {lead.lastName}</h3>
            <button
              onClick={() => setIsEditingContact(prev => !prev)}
              className="px-3 py-1.5 rounded-full text-sm font-medium border border-[#DADCE0] bg-white text-[#3C4043] hover:bg-[#F1F3F4] transition-colors flex items-center gap-1 shrink-0"
            >
              <Edit2 size={14} />
              {isEditingContact ? 'Done' : 'Edit'}
            </button>
          </div>
          <p className="text-[#5F6368] mb-4">{lead.title ? `${lead.title} at ` : ''}{lead.company} • {lead.email}</p>

          {isEditingContact && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
              <input
                type="text"
                value={lead.firstName || ''}
                onChange={(e) => onChange({ firstName: e.target.value })}
                placeholder="First name"
                className="w-full px-3 py-2 bg-white border border-[#DADCE0] rounded-lg focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
              />
              <input
                type="text"
                value={lead.lastName || ''}
                onChange={(e) => onChange({ lastName: e.target.value })}
                placeholder="Last name"
                className="w-full px-3 py-2 bg-white border border-[#DADCE0] rounded-lg focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
              />
              <input
                type="text"
                value={lead.company || ''}
                onChange={(e) => onChange({ company: e.target.value })}
                placeholder="Company"
                className="w-full px-3 py-2 bg-white border border-[#DADCE0] rounded-lg focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
              />
            </div>
          )}
          
          <div className="flex items-center gap-4">
            {isSearchingLinkedIn ? (
              <div className="flex items-center gap-2 text-sm text-[#5F6368]">
                <Loader2 className="animate-spin" size={16} /> Finding LinkedIn...
              </div>
            ) : lead.linkedInUrl ? (
              <a href={lead.linkedInUrl} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm font-medium text-[#0066A1] hover:underline">
                <ExternalLink size={16} /> View LinkedIn Profile
              </a>
            ) : (
              <button onClick={searchLinkedIn} className="text-sm font-medium text-[#0066A1] hover:underline">
                Search LinkedIn
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="mb-8">
        <label className="block text-sm font-bold text-[#5F6368] uppercase mb-3">Areas of Interest</label>
        <div className="flex flex-wrap gap-2">
          {AREAS_OF_INTEREST.map(area => {
            const isSelected = (lead.areasOfInterest || []).includes(area);
            return (
              <button
                key={area}
                onClick={() => toggleArea(area)}
                className={`px-4 py-2 rounded-full text-sm font-medium transition-colors border ${
                  isSelected 
                    ? 'bg-[#E6F0F6] border-[#0066A1] text-[#0066A1]' 
                    : 'bg-white border-[#DADCE0] text-[#5F6368] hover:bg-[#F8F9FA]'
                }`}
              >
                {area}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mb-8">
        <label className="block text-sm font-bold text-[#5F6368] uppercase mb-3">Heat Rating</label>
        <div className="flex gap-2">
          {[1, 2, 3, 4, 5].map(star => (
            <button
              key={star}
              onClick={() => onChange({ heatRating: star })}
              className={`p-2 rounded-full transition-colors ${
                star <= (lead.heatRating || 0) ? 'text-[#FBBC05]' : 'text-[#DADCE0] hover:text-[#FCE8B2]'
              }`}
            >
              <Star size={32} fill={star <= (lead.heatRating || 0) ? 'currentColor' : 'none'} />
            </button>
          ))}
        </div>
      </div>

      <div className="mb-8">
        <div className="flex justify-between items-center mb-3">
          <label className="block text-sm font-bold text-[#5F6368] uppercase">Voice Note / Context</label>
          <button 
            onClick={toggleRecordingNote}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
              isRecordingNote ? 'bg-red-100 text-red-600' : 'bg-[#E6F0F6] text-[#0066A1] hover:bg-[#D0E3F0]'
            }`}
          >
            {isRecordingNote ? <><Loader2 className="animate-spin" size={16} /> Recording...</> : <><Mic size={16} /> Record Note</>}
          </button>
        </div>
        <textarea
          value={lead.voiceNote || ''}
          onChange={(e) => onChange({ voiceNote: e.target.value })}
          className="w-full p-4 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none min-h-[100px]"
          placeholder="Meeting context will appear here..."
        />
      </div>

      <button
        onClick={onSave}
        disabled={isProcessing}
        className="w-full py-4 bg-[#34A853] text-white rounded-xl font-medium text-lg hover:bg-[#2D9249] transition-all shadow-md flex items-center justify-center gap-2"
      >
        {isProcessing ? <Loader2 className="animate-spin" size={24} /> : <Save size={24} />}
        SAVE TO ATOS CENTRAL
      </button>
    </div>
  );
}
