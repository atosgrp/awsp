import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { 
  ChevronLeft, 
  Play, 
  FileText, 
  Map, 
  Code, 
  Copy, 
  Check, 
  ExternalLink,
  Info,
  Lightbulb,
  Monitor,
  Sparkles,
  X,
  Share2,
  Video,
  BookOpen,
  Link2
} from 'lucide-react';
import { Demo, CodeSample } from '../types';
import { demoService, exportDemoToMarkdown, downloadMarkdown } from '../services/demoService';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';

interface LaunchModalProps {
  demoTitle: string;
  onClose: () => void;
  onConfirm: (customer: { name: string; email: string; company: string }) => void;
}

function LaunchModal({ demoTitle, onClose, onConfirm }: LaunchModalProps) {
  const [customer, setCustomer] = useState({ name: '', email: '', company: '' });

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
    >
      <motion.div
        initial={{ scale: 0.9, y: 20 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.9, y: 20 }}
        className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden"
      >
        <div className="p-8 space-y-6">
          <div className="text-center">
            <div className="w-16 h-16 bg-[#E6F0F6] text-[#0066A1] rounded-full flex items-center justify-center mx-auto mb-4">
              <Play size={32} fill="currentColor" />
            </div>
            <h2 className="text-2xl font-medium text-[#202124]">Launch Demo</h2>
            <p className="text-[#5F6368] mt-1">{demoTitle}</p>
          </div>

          <div className="space-y-4">
            <p className="text-sm text-[#5F6368] text-center italic">
              Optional: Capture customer information for follow-up.
            </p>
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-[#5F6368] uppercase ml-1">Customer Name</label>
                <input
                  type="text"
                  value={customer.name}
                  onChange={(e) => setCustomer({ ...customer, name: e.target.value })}
                  className="w-full px-4 py-2 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
                  placeholder="e.g. John Doe"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-[#5F6368] uppercase ml-1">Email Address</label>
                <input
                  type="email"
                  value={customer.email}
                  onChange={(e) => setCustomer({ ...customer, email: e.target.value })}
                  className="w-full px-4 py-2 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
                  placeholder="e.g. john@example.com"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-[#5F6368] uppercase ml-1">Company</label>
                <input
                  type="text"
                  value={customer.company}
                  onChange={(e) => setCustomer({ ...customer, company: e.target.value })}
                  className="w-full px-4 py-2 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
                  placeholder="e.g. Acme Corp"
                />
              </div>
            </div>
          </div>

          <div className="flex gap-3 pt-2">
            <button
              onClick={onClose}
              className="flex-1 py-3 text-[#5F6368] font-medium hover:bg-[#F1F3F4] rounded-xl transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={() => onConfirm(customer)}
              className="flex-1 py-3 bg-[#0066A1] text-white font-medium rounded-xl hover:bg-[#00558A] transition-all shadow-md"
            >
              Start Demo
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

interface ImageModalProps {
  src: string;
  onClose: () => void;
}

function ImageModal({ src, onClose }: ImageModalProps) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 backdrop-blur-md p-4 cursor-zoom-out"
    >
      <motion.div
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.9, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="relative max-w-7xl max-h-[90vh] w-full flex items-center justify-center"
      >
        <button
          onClick={onClose}
          className="absolute -top-12 right-0 p-2 text-white hover:bg-white/10 rounded-full transition-colors"
        >
          <X size={32} />
        </button>
        <img
          src={src}
          alt="Full size"
          className="max-w-full max-h-[90vh] object-contain rounded-lg shadow-2xl"
          referrerPolicy="no-referrer"
        />
      </motion.div>
    </motion.div>
  );
}

export default function DemoView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [demo, setDemo] = useState<Demo | null>(null);
  const [activeTab, setActiveTab] = useState<'value-prop' | 'innovation' | 'instructions' | 'intro' | 'script' | 'architecture' | 'code' | 'wrapup' | 'resources'>('value-prop');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showLaunchModal, setShowLaunchModal] = useState(false);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState(false);

  useEffect(() => {
    const fetchDemo = async () => {
      const allDemos = await demoService.getDemos();
      const found = allDemos.find(d => d.id === id);
      if (found) {
        setDemo(found);
      } else {
        navigate('/demos');
      }
    };
    fetchDemo();
  }, [id, navigate]);

  if (!demo) return null;

  const copyToClipboard = (text: string, sampleId: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(sampleId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleLaunch = () => {
    setShowLaunchModal(true);
  };

  const confirmLaunch = async (customer: { name: string; email: string; company: string }) => {
    if (demo) {
      await demoService.recordDemoRun({
        demoId: demo.id,
        demoTitle: demo.title,
        customerName: customer.name,
        customerEmail: customer.email,
        customerCompany: customer.company
      });

      if (demo.demoUrl) {
        window.open(demo.demoUrl, '_blank');
      } else {
        alert('No Demo URL provided for this demo.');
      }
    }
    setShowLaunchModal(false);
  };

  const handleShare = () => {
    const url = window.location.href;
    navigator.clipboard.writeText(url);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  const handleExport = () => {
    const markdown = exportDemoToMarkdown(demo);
    downloadMarkdown(markdown, `${demo.title.replace(/\s+/g, '_').toLowerCase()}_info_sheet.md`);
  };

  return (
    <div className="min-h-[calc(100vh-64px)] bg-[#F8F9FA] flex flex-col">
      {/* Top Bar */}
      <div className="bg-white border-b border-[#DADCE0] px-4 md:px-8 py-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 sticky top-[64px] z-30">
        <div className="flex items-start md:items-center gap-4">
          <Link to="/demos" className="p-2 hover:bg-[#F1F3F4] rounded-full transition-colors mt-1 md:mt-0">
            <ChevronLeft size={24} />
          </Link>
          <div>
            <div className="flex items-center gap-2 mb-0.5">
              <span className="text-[10px] font-bold text-[#004F80] bg-[#E6F0F6] px-1.5 py-0.5 rounded uppercase tracking-wider">
                {demo.category}
              </span>
              <h1 className="text-xl font-medium text-[#202124]">{demo.title}</h1>
            </div>
            <p className="text-sm text-[#5F6368]">{demo.description}</p>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row items-center gap-3 w-full md:w-auto pl-12 md:pl-0">
          <button 
            onClick={handleExport}
            className="flex items-center justify-center gap-2 bg-white border border-[#DADCE0] hover:bg-[#F8F9FA] text-[#5F6368] px-4 py-2.5 rounded-full font-medium transition-all shadow-sm w-full sm:w-auto"
          >
            <FileText size={18} />
            Export Info Sheet
          </button>
          <button 
            onClick={handleShare}
            className="flex items-center justify-center gap-2 bg-white border border-[#DADCE0] hover:bg-[#F8F9FA] text-[#5F6368] px-4 py-2.5 rounded-full font-medium transition-all shadow-sm w-full sm:w-auto"
          >
            {isCopied ? <Check size={18} className="text-[#34A853]" /> : <Share2 size={18} />}
            {isCopied ? 'Copied!' : 'Share Link'}
          </button>
          <button 
            onClick={handleLaunch}
            className="flex items-center justify-center gap-2 bg-[#34A853] hover:bg-[#2D9249] text-white px-6 py-2.5 rounded-full font-medium transition-all shadow-md hover:shadow-lg w-full sm:w-auto"
          >
            <Play size={18} fill="currentColor" />
            Launch Environment
          </button>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        <AnimatePresence>
          {showLaunchModal && demo && (
            <LaunchModal
              demoTitle={demo.title}
              onClose={() => setShowLaunchModal(false)}
              onConfirm={confirmLaunch}
            />
          )}
          {selectedImage && (
            <ImageModal
              src={selectedImage}
              onClose={() => setSelectedImage(null)}
            />
          )}
        </AnimatePresence>
        {/* Main Content Area */}
        <div className="flex-1 flex flex-col overflow-hidden bg-white">
          {/* Tabs */}
          <div className="flex border-b border-[#DADCE0] px-4 md:px-8 bg-white overflow-x-auto no-scrollbar">
            <TabButton 
              active={activeTab === 'value-prop'} 
              onClick={() => setActiveTab('value-prop')}
              icon={<Lightbulb size={18} />}
              label="Value Proposition"
            />
            <TabButton 
              active={activeTab === 'innovation'} 
              onClick={() => setActiveTab('innovation')}
              icon={<Sparkles size={18} />}
              label="Innovation"
            />
            <TabButton 
              active={activeTab === 'instructions'} 
              onClick={() => setActiveTab('instructions')}
              icon={<Info size={18} />}
              label="Instructions"
            />
            <TabButton 
              active={activeTab === 'intro'} 
              onClick={() => setActiveTab('intro')}
              icon={<Monitor size={18} />}
              label="Intro"
            />
            <TabButton 
              active={activeTab === 'script'} 
              onClick={() => setActiveTab('script')}
              icon={<FileText size={18} />}
              label="Script"
            />
            <TabButton 
              active={activeTab === 'architecture'} 
              onClick={() => setActiveTab('architecture')}
              icon={<Map size={18} />}
              label="Visuals"
            />
            <TabButton 
              active={activeTab === 'code'} 
              onClick={() => setActiveTab('code')}
              icon={<Code size={18} />}
              label="Code"
            />
            <TabButton 
              active={activeTab === 'wrapup'} 
              onClick={() => setActiveTab('wrapup')}
              icon={<Check size={18} />}
              label="Wrap-up"
            />
            <TabButton
              active={activeTab === 'resources'}
              onClick={() => setActiveTab('resources')}
              icon={<Link2 size={18} />}
              label="Resources"
            />
          </div>

          {/* Tab Content */}
          <div className="flex-1 overflow-y-auto p-8">
            <AnimatePresence mode="wait">
              {activeTab === 'value-prop' && (
                <motion.div
                  key="value-prop"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  className="max-w-4xl mx-auto space-y-8"
                >
                  <div className="prose prose-lg max-w-none text-[#3C4043] bg-[#F8F9FA] p-8 rounded-2xl border border-[#DADCE0]">
                    <Markdown>{demo.valueProposition}</Markdown>
                  </div>
                </motion.div>
              )}

              {activeTab === 'innovation' && (
                <motion.div
                  key="innovation"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  className="max-w-4xl mx-auto space-y-8"
                >
                  <div className="prose prose-lg max-w-none text-[#3C4043] bg-[#E8F0FE] p-8 rounded-2xl border border-[#D2E3FC]">
                    <Markdown>{demo.importanceAndInnovation}</Markdown>
                  </div>
                </motion.div>
              )}

              {activeTab === 'instructions' && (
                <motion.div
                  key="instructions"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  className="max-w-4xl mx-auto space-y-8"
                >
                  <div className="prose prose-lg max-w-none text-[#3C4043]">
                    <Markdown>{demo.instructions}</Markdown>
                  </div>
                </motion.div>
              )}

              {activeTab === 'intro' && (
                <motion.div
                  key="intro"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  className="max-w-4xl mx-auto space-y-8"
                >
                  <div className="prose prose-lg max-w-none text-[#3C4043]">
                    <Markdown>{demo.demoIntro}</Markdown>
                  </div>
                </motion.div>
              )}

              {activeTab === 'script' && (
                <motion.div
                  key="script"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="max-w-3xl mx-auto"
                >
                  <div className="prose prose-lg max-w-none text-[#3C4043]">
                    <Markdown>{demo.scriptOutline}</Markdown>
                  </div>
                </motion.div>
              )}

              {activeTab === 'architecture' && (
                <motion.div
                  key="architecture"
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="max-w-5xl mx-auto space-y-12"
                >
                  {demo.architectureMapUrl && (
                    <section className="space-y-4">
                      <div className="flex items-center gap-2 text-[#0066A1] font-medium">
                        <Map size={20} />
                        <h3 className="text-lg">Architecture Diagram</h3>
                      </div>
                      <div className="flex justify-center">
                        <img 
                          src={demo.architectureMapUrl} 
                          alt="Architecture Map" 
                          className="max-w-full rounded-2xl shadow-2xl border border-[#DADCE0] cursor-zoom-in"
                          referrerPolicy="no-referrer"
                          onClick={() => setSelectedImage(demo.architectureMapUrl!)}
                        />
                      </div>
                    </section>
                  )}

                  {demo.introImages && demo.introImages.length > 0 && (
                    <section className="space-y-4">
                      <div className="flex items-center gap-2 text-[#0066A1] font-medium">
                        <Monitor size={20} />
                        <h3 className="text-lg">Demo Visuals</h3>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {demo.introImages.map((img, idx) => (
                          <motion.div 
                            key={idx}
                            whileHover={{ scale: 1.02 }}
                            className="rounded-2xl overflow-hidden shadow-lg border border-[#DADCE0] cursor-zoom-in"
                            onClick={() => setSelectedImage(img)}
                          >
                            <img src={img} alt={`Visual ${idx}`} className="w-full h-64 object-cover" referrerPolicy="no-referrer" />
                          </motion.div>
                        ))}
                      </div>
                    </section>
                  )}

                  {!demo.architectureMapUrl && (!demo.introImages || demo.introImages.length === 0) && (
                    <div className="h-full flex flex-col items-center justify-center text-center py-20">
                      <div className="bg-[#F8F9FA] border-2 border-dashed border-[#DADCE0] rounded-3xl p-12 max-w-md">
                        <Map size={64} className="text-[#DADCE0] mx-auto mb-4" />
                        <h3 className="text-xl font-medium text-[#202124] mb-2">No Visual Aids Provided</h3>
                        <p className="text-[#5F6368]">The admin hasn't uploaded any visual materials for this demo yet.</p>
                      </div>
                    </div>
                  )}
                </motion.div>
              )}

              {activeTab === 'code' && (
                <motion.div
                  key="code"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  className="max-w-4xl mx-auto space-y-6"
                >
                  {demo.codeSamples.length > 0 ? (
                    demo.codeSamples.map((sample) => (
                      <div key={sample.id} className="bg-[#1E1E1E] rounded-2xl overflow-hidden shadow-xl">
                        <div className="bg-[#2D2D2D] px-6 py-3 flex justify-between items-center border-b border-[#3D3D3D]">
                          <div className="flex items-center gap-3">
                            <span className="text-xs font-bold text-[#808080] uppercase tracking-widest">{sample.language}</span>
                            <span className="text-sm font-medium text-[#E0E0E0]">{sample.label}</span>
                          </div>
                          <button 
                            onClick={() => copyToClipboard(sample.code, sample.id)}
                            className="flex items-center gap-2 text-xs font-medium text-[#E0E0E0] hover:text-white transition-colors"
                          >
                            {copiedId === sample.id ? (
                              <><Check size={14} className="text-[#34A853]" /> Copied!</>
                            ) : (
                              <><Copy size={14} /> Copy Code</>
                            )}
                          </button>
                        </div>
                        <div className="p-6 overflow-x-auto">
                          <pre className="text-sm font-mono text-[#D4D4D4] leading-relaxed">
                            <code>{sample.code}</code>
                          </pre>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-20">
                      <Code size={48} className="text-[#DADCE0] mx-auto mb-4" />
                      <p className="text-[#5F6368]">No code samples available for this demo.</p>
                    </div>
                  )}
                </motion.div>
              )}

              {activeTab === 'wrapup' && (
                <motion.div
                  key="wrapup"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  className="max-w-3xl mx-auto"
                >
                  <div className="bg-[#F8F9FA] border border-[#DADCE0] rounded-3xl p-12 text-center">
                    <Check size={64} className="text-[#34A853] mx-auto mb-6" />
                    <h2 className="text-3xl font-medium text-[#202124] mb-6">Closing Remarks</h2>
                    <div className="prose prose-lg max-w-none text-[#3C4043]">
                      <Markdown>{demo.closingRemarks}</Markdown>
                    </div>
                  </div>
                </motion.div>
              )}

              {activeTab === 'resources' && (
                <motion.div
                  key="resources"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  className="max-w-3xl mx-auto space-y-8"
                >
                  {(!demo.demoVideoLinks?.length && !demo.presentationLinks?.length && !demo.caseStudyLinks?.length) ? (
                    <div className="text-center py-20">
                      <Link2 size={48} className="text-[#DADCE0] mx-auto mb-4" />
                      <p className="text-[#5F6368]">No additional resources have been added for this demo.</p>
                    </div>
                  ) : (
                    <>
                      {demo.demoVideoLinks && demo.demoVideoLinks.length > 0 && (
                        <section className="space-y-4">
                          <div className="flex items-center gap-2 text-[#EA4335] font-medium">
                            <Video size={20} />
                            <h3 className="text-lg">Demo Videos</h3>
                          </div>
                          <div className="space-y-3">
                            {demo.demoVideoLinks.map((link) => (
                              <a
                                key={link.id}
                                href={link.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-3 p-4 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl hover:bg-[#FEF0EE] hover:border-[#EA4335] transition-all group"
                              >
                                <ExternalLink size={18} className="text-[#EA4335] shrink-0" />
                                <span className="font-medium text-[#202124] group-hover:text-[#EA4335] transition-colors">{link.label}</span>
                              </a>
                            ))}
                          </div>
                        </section>
                      )}

                      {demo.presentationLinks && demo.presentationLinks.length > 0 && (
                        <section className="space-y-4">
                          <div className="flex items-center gap-2 text-[#FBBC05] font-medium">
                            <FileText size={20} />
                            <h3 className="text-lg">Presentations</h3>
                          </div>
                          <div className="space-y-3">
                            {demo.presentationLinks.map((link) => (
                              <a
                                key={link.id}
                                href={link.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-3 p-4 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl hover:bg-[#FFFBEA] hover:border-[#FBBC05] transition-all group"
                              >
                                <ExternalLink size={18} className="text-[#FBBC05] shrink-0" />
                                <span className="font-medium text-[#202124] group-hover:text-[#B8860B] transition-colors">{link.label}</span>
                              </a>
                            ))}
                          </div>
                        </section>
                      )}

                      {demo.caseStudyLinks && demo.caseStudyLinks.length > 0 && (
                        <section className="space-y-4">
                          <div className="flex items-center gap-2 text-[#34A853] font-medium">
                            <BookOpen size={20} />
                            <h3 className="text-lg">Customer Case Studies</h3>
                          </div>
                          <div className="space-y-3">
                            {demo.caseStudyLinks.map((link) => (
                              <a
                                key={link.id}
                                href={link.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-3 p-4 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl hover:bg-[#E6F4EA] hover:border-[#34A853] transition-all group"
                              >
                                <ExternalLink size={18} className="text-[#34A853] shrink-0" />
                                <span className="font-medium text-[#202124] group-hover:text-[#34A853] transition-colors">{link.label}</span>
                              </a>
                            ))}
                          </div>
                        </section>
                      )}
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}

function TabButton({ active, onClick, icon, label }: { active: boolean, onClick: () => void, icon: React.ReactNode, label: string }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 px-6 py-4 text-sm font-medium transition-all relative whitespace-nowrap ${
        active ? 'text-[#0066A1]' : 'text-[#5F6368] hover:text-[#202124]'
      }`}
    >
      {icon}
      {label}
      {active && (
        <motion.div 
          layoutId="activeTab"
          className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#0066A1]"
        />
      )}
    </button>
  );
}
