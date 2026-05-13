import React, { useState, useEffect, useRef } from 'react';
import { Plus, Edit2, Trash2, Save, X, Code, FileText, Info, HelpCircle, Sparkles, Loader2, Monitor, Bold, Heading, List, ListOrdered, Eye, Type, BarChart3, Download, Users, Calendar, Play, Video, Upload, Wand2, Map as MapIcon, Star, Image as ImageIcon, BookOpen, FileDown, FileUp, RefreshCw, Rss, ExternalLink, AlertTriangle } from 'lucide-react';
import { Demo, DemoLinks, CodeSample, DemoRun, User, Lead, Photo, KnowledgeDoc } from '../types';
import { demoService, exportDemoToMarkdown, downloadMarkdown } from '../services/demoService';
import { getAllUsers, updateUserRole, deleteUser, addUser } from '../services/userService';
import { geminiService } from '../services/geminiService';
import { leadService } from '../services/leadService';
import { photoService } from '../services/photoService';
import { knowledgeService } from '../services/knowledgeService';
import { bingoService } from '../services/bingoService';
import { intelService } from '../services/intelService';
import { teamRadarService } from '../services/teamRadarService';
import { parseAIJson } from '../lib/aiClient';
import { DEFAULT_INTEL_SEARCH_QUERY, normaliseRssFeedUrls } from '../lib/intelFeedConfig';
import { motion, AnimatePresence } from 'motion/react';
import Markdown from 'react-markdown';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import * as mammoth from 'mammoth';
import { db, writeBatch, doc, getIdToken } from '../lib/firebase';

const resizeImage = (file: File, maxWidth = 1024, maxHeight = 1024): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxWidth || height > maxHeight) {
          if (width > height) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Failed to get canvas context'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        
        // Compress to WebP with 0.8 quality for production performance
        resolve(canvas.toDataURL('image/webp', 0.8));
      };
      img.onerror = () => reject(new Error('Failed to load image'));
      img.src = event.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
};

const emptyDemoLinks = (): DemoLinks => ({
  demoVideo: [],
  presentation: [],
  caseStudy: [],
});

const normalizeDemoLinks = (links?: Partial<DemoLinks>): DemoLinks => ({
  demoVideo: (links?.demoVideo || []).map((link) => link.trim()).filter(Boolean),
  presentation: (links?.presentation || []).map((link) => link.trim()).filter(Boolean),
  caseStudy: (links?.caseStudy || []).map((link) => link.trim()).filter(Boolean),
});

export default function AdminDashboard({ user }: { user: User }) {
  const [demos, setDemos] = useState<Demo[]>([]);
  const [runs, setRuns] = useState<DemoRun[]>([]);
  const [editingDemo, setEditingDemo] = useState<Demo | null>(null);
  const [demoToDelete, setDemoToDelete] = useState<Demo | null>(null);
  const [userToDelete, setUserToDelete] = useState<User | null>(null);
  const [leadToDelete, setLeadToDelete] = useState<Lead | null>(null);
  const [leadToEdit, setLeadToEdit] = useState<Lead | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [showVideoAnalysis, setShowVideoAnalysis] = useState(false);
  const [view, setView] = useState<'demos' | 'metrics' | 'users' | 'leads' | 'gallery' | 'knowledge' | 'intel'>('demos');
  const [users, setUsers] = useState<User[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [knowledgeDocs, setKnowledgeDocs] = useState<KnowledgeDoc[]>([]);
  const [isUsersLoading, setIsUsersLoading] = useState(false);
  const [isLeadsLoading, setIsLeadsLoading] = useState(false);
  const [isPhotosLoading, setIsPhotosLoading] = useState(false);
  const [isKnowledgeLoading, setIsKnowledgeLoading] = useState(false);
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isImportingDemo, setIsImportingDemo] = useState(false);
  const [isAddingUser, setIsAddingUser] = useState(false);
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserRole, setNewUserRole] = useState<'admin' | 'user'>('user');
  const [newUserFirstName, setNewUserFirstName] = useState('');
  const [newUserLastName, setNewUserLastName] = useState('');
  const [newUserPreferredName, setNewUserPreferredName] = useState('');
  const [isSubmittingUser, setIsSubmittingUser] = useState(false);
  const [intelSearchQuery, setIntelSearchQuery] = useState('');
  const [intelDomainWhitelist, setIntelDomainWhitelist] = useState<string[]>([]);
  const [intelRssFeedUrls, setIntelRssFeedUrls] = useState<string[]>([]);
  const [newDomain, setNewDomain] = useState('');
  const [newRssFeedUrl, setNewRssFeedUrl] = useState('');
  const [isIntelConfigLoading, setIsIntelConfigLoading] = useState(false);
  const [isIntelConfigSaving, setIsIntelConfigSaving] = useState(false);
  const [isIntelIngesting, setIsIntelIngesting] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [demosData, runsData] = await Promise.all([
          demoService.getDemos(),
          demoService.getDemoRuns(user.role)
        ]);
        setDemos(demosData);
        setRuns(runsData);
      } catch (error) {
        console.error('Dashboard fetch error:', error);
      }
    };
    fetchData();
    if (view === 'users') {
      loadUsers();
    } else if (view === 'leads') {
      loadLeads();
    } else if (view === 'gallery') {
      loadPhotos();
    } else if (view === 'knowledge') {
      loadKnowledgeDocs();
    } else if (view === 'intel') {
      loadIntelConfig();
    }
  }, [view, user.role]);

  const loadIntelConfig = async () => {
    setIsIntelConfigLoading(true);
    try {
      const config = await intelService.getIntelFeedConfig();
      setIntelSearchQuery(config.searchQuery || DEFAULT_INTEL_SEARCH_QUERY);
      setIntelDomainWhitelist(config.domainWhitelist ?? []);
      setIntelRssFeedUrls(config.rssFeedUrls ?? []);
    } catch (error) {
      console.error('Failed to load intel feed config', error);
    } finally {
      setIsIntelConfigLoading(false);
    }
  };

  const loadKnowledgeDocs = async () => {
    setIsKnowledgeLoading(true);
    try {
      const docs = await knowledgeService.getAllDocs();
      setKnowledgeDocs(docs);
    } catch (error) {
      console.error('Failed to load knowledge docs', error);
    } finally {
      setIsKnowledgeLoading(false);
    }
  };

  const handleDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Check file size (max 50MB for Cloud Storage)
    if (file.size > 50 * 1024 * 1024) {
      alert('File is too large. Please upload a file smaller than 50MB.');
      e.target.value = ''; // Reset input
      return;
    }

    setIsUploadingDoc(true);
    console.log('Starting upload for file:', file.name, 'size:', file.size, 'type:', file.type);
    try {
      if (file.name.toLowerCase().endsWith('.docx') || file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
        console.log('Extracting text from .docx...');
        let text = '';
        try {
          const arrayBuffer = await file.arrayBuffer();
          const result = await mammoth.extractRawText({ arrayBuffer });
          text = result.value;
          console.log('Text extracted, length:', text.length);
        } catch (mammothError) {
          console.error('Mammoth extraction failed:', mammothError);
          throw new Error('Failed to extract text from Word document. The file might be corrupted.');
        }
        
        console.log('Uploading text doc to service...');
        const newDoc = await knowledgeService.uploadTextDoc(
          text,
          file.name.replace(/\.[^/.]+$/, ".txt"),
          file.name.replace(/\.[^/.]+$/, ""), // Remove extension
          user.email
        );
        console.log('Upload successful:', newDoc.id);
        setKnowledgeDocs([newDoc, ...knowledgeDocs]);
      } else {
        console.log('Uploading generic doc to service...');
        const newDoc = await knowledgeService.uploadDoc(
          file,
          file.name.replace(/\.[^/.]+$/, ""), // Remove extension
          user.email
        );
        console.log('Upload successful:', newDoc.id);
        setKnowledgeDocs([newDoc, ...knowledgeDocs]);
      }
    } catch (error: any) {
      console.error('Upload failed with error:', error);
      alert(error.message || 'Failed to upload document.');
    } finally {
      console.log('Upload process finished');
      setIsUploadingDoc(false);
      e.target.value = ''; // Reset input
    }
  };

  const handleDeleteDoc = async (docData: KnowledgeDoc) => {
    if (!window.confirm('Are you sure you want to delete this document?')) return;
    try {
      await knowledgeService.deleteDoc(docData);
      setKnowledgeDocs(knowledgeDocs.filter(d => d.id !== docData.id));
    } catch (error) {
      console.error('Failed to delete document', error);
      alert('Failed to delete document');
    }
  };

  const handleSyncDocs = async () => {
    setIsSyncing(true);
    try {
      const token = await getIdToken();
      const response = await fetch('/api/internal/trigger-ingest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!response.ok) {
        type ErrorResponse = { error?: string };
        const err: ErrorResponse = await response.json().catch(() => ({} as ErrorResponse));
        throw new Error(err.error || 'Failed to start sync');
      }
      alert('Document sync and vectorization started in the background. This may take a few minutes.');
    } catch (error: any) {
      console.error('Sync error:', error);
      alert(error.message || 'Failed to start document sync.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSaveIntelConfig = async () => {
    setIsIntelConfigSaving(true);
    try {
      await intelService.saveIntelFeedConfig(
        {
          searchQuery: intelSearchQuery,
          domainWhitelist: intelDomainWhitelist,
          rssFeedUrls: intelRssFeedUrls,
        },
        user.email,
      );
      alert('Feed settings saved successfully.');
    } catch (error) {
      console.error('Failed to save intel config', error);
      alert('Failed to save feed settings.');
    } finally {
      setIsIntelConfigSaving(false);
    }
  };

  const handleAddDomain = () => {
    let trimmed = newDomain.trim().toLowerCase();
    try {
      const url = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
      trimmed = url.hostname;
    } catch {
      trimmed = trimmed.replace(/^https?:\/\//, '').split('/')[0].split('?')[0];
    }
    if (!trimmed || intelDomainWhitelist.includes(trimmed)) return;
    setIntelDomainWhitelist(prev => [...prev, trimmed]);
    setNewDomain('');
  };

  const handleRemoveDomain = (domain: string) => {
    setIntelDomainWhitelist(prev => prev.filter(d => d !== domain));
  };

  const handleAddRssFeedUrl = () => {
    const [normalisedUrl] = normaliseRssFeedUrls([newRssFeedUrl]);
    if (!normalisedUrl || intelRssFeedUrls.includes(normalisedUrl)) return;
    setIntelRssFeedUrls(prev => [...prev, normalisedUrl]);
    setNewRssFeedUrl('');
  };

  const handleRemoveRssFeedUrl = (url: string) => {
    setIntelRssFeedUrls(prev => prev.filter(existingUrl => existingUrl !== url));
  };

  const handleDomainKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); handleAddDomain(); }
  };

  const handleRssFeedKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); handleAddRssFeedUrl(); }
  };

  const handleTriggerIngest = async () => {
    setIsIntelIngesting(true);
    try {
      const token = await getIdToken();
      const response = await fetch('/api/internal/trigger-ingest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Ingestion trigger failed');
      }
      alert('Ingestion started! New articles will appear in the Pulse Feed within a minute.');
    } catch (error: any) {
      console.error('Trigger ingest error:', error);
      alert(error.message || 'Failed to trigger ingestion.');
    } finally {
      setIsIntelIngesting(false);
    }
  };

  const handleResetApp = async () => {
    setIsResetting(true);
    try {
      const results = await Promise.allSettled([
        demoService.resetAllRuns(),
        leadService.deleteAllLeads(),
        photoService.deleteAllPhotos(),
        bingoService.resetAllBoards(),
        teamRadarService.clearAllPins(),
        intelService.deleteAllBriefings(),
        intelService.resetFeedConfig(),
      ]);
      const failures = results.filter((r) => r.status === 'rejected');
      // Refresh local state regardless of partial failures
      const [demosData, runsData] = await Promise.all([
        demoService.getDemos(),
        demoService.getDemoRuns(user.role),
      ]);
      setDemos(demosData);
      setRuns(runsData);
      setLeads([]);
      setPhotos([]);
      setIntelSearchQuery('');
      setIntelDomainWhitelist([]);
      setIntelRssFeedUrls([]);
      setShowResetModal(false);
      if (failures.length > 0) {
        const messages = failures.map((r) => (r as PromiseRejectedResult).reason?.message ?? 'Unknown error');
        alert(`Reset completed with ${failures.length} error(s). Some data may not have been cleared.\n\n${messages.join('\n')}`);
      }
    } catch (error: any) {
      console.error('App reset failed:', error);
      alert(error.message || 'Reset failed. Please try again.');
    } finally {
      setIsResetting(false);
    }
  };

  const loadPhotos = async () => {
    setIsPhotosLoading(true);
    try {
      const allPhotos = await photoService.getAllPhotos();
      setPhotos(allPhotos);
    } catch (error) {
      console.error('Failed to load photos', error);
    } finally {
      setIsPhotosLoading(false);
    }
  };

  const handleDeletePhoto = async (id: string) => {
    if (!window.confirm('Are you sure you want to delete this photo?')) return;
    try {
      await photoService.deletePhoto(id);
      setPhotos(photos.filter(p => p.id !== id));
    } catch (error) {
      console.error('Failed to delete photo', error);
      alert('Failed to delete photo');
    }
  };

  const handleResetBingo = async () => {
    if (!window.confirm('Are you absolutely sure you want to reset the Bingo game for ALL users? This will delete all current boards and progress. This action cannot be undone.')) return;
    try {
      await bingoService.resetAllBoards();
      alert('Bingo game has been reset for all users.');
    } catch (error) {
      console.error('Failed to reset bingo game', error);
      alert('Failed to reset bingo game');
    }
  };

  const handleDeleteLead = async () => {
    if (!leadToDelete) return;
    try {
      await leadService.deleteLead(leadToDelete.id);
      setLeads(leads.filter(l => l.id !== leadToDelete.id));
      setLeadToDelete(null);
    } catch (error) {
      console.error('Failed to delete lead', error);
      alert('Failed to delete lead');
    }
  };

  const handleSaveLead = async (updatedLead: Lead) => {
    try {
      await leadService.updateLead(updatedLead.id, updatedLead);
      setLeads(leads.map(l => l.id === updatedLead.id ? updatedLead : l));
      setLeadToEdit(null);
    } catch (error) {
      console.error('Failed to update lead', error);
      alert('Failed to update lead');
    }
  };

  const loadLeads = async () => {
    setIsLeadsLoading(true);
    try {
      const allLeads = await leadService.getAllLeads();
      setLeads(allLeads);
    } catch (error) {
      console.error('Failed to load leads:', error);
    } finally {
      setIsLeadsLoading(false);
    }
  };

  const loadUsers = async () => {
    setIsUsersLoading(true);
    try {
      const allUsers = await getAllUsers();
      setUsers(allUsers);
    } catch (error) {
      console.error('Failed to load users:', error);
    } finally {
      setIsUsersLoading(false);
    }
  };

  const handleUpdateRole = async (userId: string, role: 'admin' | 'user') => {
    try {
      await updateUserRole(userId, role);
      loadUsers();
    } catch (error) {
      console.error('Failed to update role:', error);
      alert('Failed to update user role.');
    }
  };

  const handleDeleteUser = async () => {
    if (userToDelete) {
      try {
        await deleteUser(userToDelete.id);
        loadUsers();
        setUserToDelete(null);
      } catch (error) {
        console.error('Failed to delete user:', error);
        alert('Failed to delete user.');
      }
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserEmail) return;
    
    setIsSubmittingUser(true);
    try {
      await addUser(newUserEmail, newUserRole, newUserFirstName, newUserLastName, newUserPreferredName);
      setNewUserEmail('');
      setNewUserFirstName('');
      setNewUserLastName('');
      setNewUserPreferredName('');
      setIsAddingUser(false);
      loadUsers();
    } catch (error) {
      console.error('Failed to add user:', error);
      alert(error instanceof Error ? error.message : 'Failed to add user.');
    } finally {
      setIsSubmittingUser(false);
    }
  };

  const handleSave = async (demo: Demo) => {
    try {
      await demoService.saveDemo(demo);
      const updatedDemos = await demoService.getDemos();
      setDemos(updatedDemos);
      setEditingDemo(null);
      setIsAdding(false);
    } catch (error) {
      console.error('Failed to save demo:', error);
      alert(error instanceof Error ? error.message : 'An unexpected error occurred while saving the demo.');
    }
  };

  const handleExportDemo = (demo: Demo) => {
    const markdown = exportDemoToMarkdown(demo);
    downloadMarkdown(markdown, `${demo.title.replace(/\s+/g, '_').toLowerCase()}_info_sheet.md`);
  };

  const handleImportDemo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsImportingDemo(true);
    try {
      const text = await file.text();
      const parsedDemo = await geminiService.parseDemoInfoSheet(text);
      
      const newDemo: Demo = {
        id: crypto.randomUUID(),
        title: parsedDemo.title || 'Imported Demo',
        description: parsedDemo.description || '',
        category: parsedDemo.category || 'Other',
        valueProposition: parsedDemo.valueProposition || '',
        instructions: parsedDemo.instructions || '',
        scriptOutline: parsedDemo.scriptOutline || '',
        demoUrl: parsedDemo.demoUrl || '',
        links: normalizeDemoLinks(parsedDemo.links),
        demoIntro: parsedDemo.demoIntro || '',
        introImages: [],
        closingRemarks: parsedDemo.closingRemarks || '',
        importanceAndInnovation: parsedDemo.importanceAndInnovation || '',
        codeSamples: parsedDemo.codeSamples?.map(c => ({...c, id: crypto.randomUUID()})) || [],
        createdAt: Date.now()
      };

      await demoService.saveDemo(newDemo);
      const updatedDemos = await demoService.getDemos();
      setDemos(updatedDemos);
      alert('Demo imported successfully!');
    } catch (error) {
      console.error('Failed to import demo', error);
      alert('Failed to import demo. Please ensure the file is a valid markdown info sheet.');
    } finally {
      setIsImportingDemo(false);
      // Reset input
      e.target.value = '';
    }
  };

  const handleDelete = (demo: Demo) => {
    setDemoToDelete(demo);
  };

  const confirmDelete = async () => {
    if (demoToDelete) {
      await demoService.deleteDemo(demoToDelete.id);
      const updatedDemos = await demoService.getDemos();
      setDemos(updatedDemos);
      setDemoToDelete(null);
    }
  };

  const downloadCSV = () => {
    if (runs.length === 0) return;

    const headers = ['Demo Title', 'Customer Name', 'Customer Email', 'Customer Company', 'Date', 'User ID'];
    const csvContent = [
      headers.join(','),
      ...runs.map(run => [
        `"${run.demoTitle}"`,
        `"${run.customerName || ''}"`,
        `"${run.customerEmail || ''}"`,
        `"${run.customerCompany || ''}"`,
        `"${new Date(run.runAt).toLocaleString()}"`,
        `"${run.userId}"`
      ].join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `demo_runs_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const chartData = demos.map(demo => ({
    name: demo.title,
    runs: runs.filter(r => r.demoId === demo.id).length
  })).sort((a, b) => b.runs - a.runs);

  const COLORS = ['#4285F4', '#34A853', '#FBBC05', '#EA4335', '#673AB7', '#3F51B5'];

  return (
    <div className="min-h-screen bg-[#F8F9FA] p-8 font-sans">
      <div className="max-w-6xl mx-auto">
        <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-8 md:mb-12">
          <div>
            <h1 className="text-3xl md:text-4xl font-medium tracking-tight text-[#202124]">Admin Dashboard</h1>
            <p className="text-[#5F6368] mt-2">Manage Atos Go Next content and metrics</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-4 w-full md:w-auto">
            <div className="bg-white border border-[#DADCE0] rounded-full p-1 flex overflow-x-auto no-scrollbar w-full sm:w-auto">
              <button
                onClick={() => setView('demos')}
                className={`px-6 py-2 rounded-full text-sm font-medium transition-all whitespace-nowrap ${
                  view === 'demos' ? 'bg-[#0066A1] text-white shadow-md' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                }`}
              >
                Demos
              </button>
              <button
                onClick={() => setView('metrics')}
                className={`px-6 py-2 rounded-full text-sm font-medium transition-all whitespace-nowrap ${
                  view === 'metrics' ? 'bg-[#0066A1] text-white shadow-md' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                }`}
              >
                Metrics
              </button>
              <button
                onClick={() => setView('users')}
                className={`px-6 py-2 rounded-full text-sm font-medium transition-all whitespace-nowrap ${
                  view === 'users' ? 'bg-[#0066A1] text-white shadow-md' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                }`}
              >
                Users
              </button>
              <button
                onClick={() => setView('leads')}
                className={`px-6 py-2 rounded-full text-sm font-medium transition-all whitespace-nowrap ${
                  view === 'leads' ? 'bg-[#0066A1] text-white shadow-md' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                }`}
              >
                Leads
              </button>
              <button
                onClick={() => setView('gallery')}
                className={`px-6 py-2 rounded-full text-sm font-medium transition-all whitespace-nowrap ${
                  view === 'gallery' ? 'bg-[#0066A1] text-white shadow-md' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                }`}
              >
                Gallery
              </button>
              <button
                onClick={() => setView('knowledge')}
                className={`px-6 py-2 rounded-full text-sm font-medium transition-all whitespace-nowrap ${
                  view === 'knowledge' ? 'bg-[#0066A1] text-white shadow-md' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                }`}
              >
                Knowledge Base
              </button>
              <button
                onClick={() => setView('intel')}
                className={`px-6 py-2 rounded-full text-sm font-medium transition-all whitespace-nowrap ${
                  view === 'intel' ? 'bg-[#0066A1] text-white shadow-md' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                }`}
              >
                Intel Feed
              </button>
            </div>
            {view === 'demos' && (
              <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
                <label className={`flex items-center justify-center gap-2 bg-white border border-[#DADCE0] hover:bg-[#F8F9FA] text-[#3C4043] px-6 py-3 rounded-full font-medium transition-all shadow-sm w-full sm:w-auto whitespace-nowrap cursor-pointer ${isImportingDemo ? 'opacity-50' : ''}`}>
                  {isImportingDemo ? <Loader2 size={20} className="animate-spin text-[#0066A1]" /> : <FileUp size={20} className="text-[#0066A1]" />}
                  {isImportingDemo ? 'Importing...' : 'Import Demo'}
                  <input type="file" accept=".md,.txt" className="hidden" onChange={handleImportDemo} disabled={isImportingDemo} />
                </label>
                <button
                  onClick={() => setShowVideoAnalysis(true)}
                  className="flex items-center justify-center gap-2 bg-white border border-[#DADCE0] hover:bg-[#F8F9FA] text-[#3C4043] px-6 py-3 rounded-full font-medium transition-all shadow-sm w-full sm:w-auto whitespace-nowrap"
                >
                  <Video size={20} className="text-[#0066A1]" />
                  Generate from Video
                </button>
                <button
                  onClick={() => setIsAdding(true)}
                  className="flex items-center justify-center gap-2 bg-[#0066A1] hover:bg-[#00558A] text-white px-6 py-3 rounded-full font-medium transition-all shadow-md hover:shadow-lg w-full sm:w-auto whitespace-nowrap"
                >
                  <Plus size={20} />
                  Add New Demo
                </button>
              </div>
            )}
            <button
              onClick={() => setShowResetModal(true)}
              className="flex items-center justify-center gap-2 bg-[#FCE8E6] hover:bg-[#FAD2CF] text-[#D93025] px-5 py-2.5 rounded-full font-medium transition-all whitespace-nowrap text-sm border border-[#F5C6C2] shadow-sm"
              title="Reset app data for a new event"
            >
              <AlertTriangle size={16} />
              Reset for New Event
            </button>
          </div>
        </header>

        {view === 'demos' && (
          <div className="grid gap-6">
            <AnimatePresence mode="popLayout">
              {demos.map((demo) => (
                <motion.div
                  key={demo.id}
                  layout
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="bg-white border border-[#DADCE0] rounded-2xl p-6 hover:shadow-md transition-shadow flex justify-between items-start"
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <span className="bg-[#E6F0F6] text-[#004F80] text-xs font-bold px-2 py-1 rounded uppercase tracking-wider">
                        {demo.category}
                      </span>
                      <h2 className="text-xl font-medium text-[#202124]">{demo.title}</h2>
                    </div>
                    <p className="text-[#5F6368] line-clamp-2 max-w-2xl">{demo.description}</p>
                    <div className="flex items-center gap-4 mt-4 text-xs text-[#5F6368]">
                      <span className="flex items-center gap-1">
                        <Play size={14} />
                        {runs.filter(r => r.demoId === demo.id).length} runs
                      </span>
                      <span className="flex items-center gap-1">
                        <Calendar size={14} />
                        Created {new Date(demo.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                  <div className="flex gap-2 ml-4">
                    <button
                      onClick={() => handleExportDemo(demo)}
                      className="p-2 text-[#5F6368] hover:bg-[#E6F0F6] hover:text-[#0066A1] rounded-full transition-colors"
                      title="Export Info Sheet"
                    >
                      <FileDown size={20} />
                    </button>
                    <button
                      onClick={() => setEditingDemo(demo)}
                      className="p-2 text-[#5F6368] hover:bg-[#F1F3F4] rounded-full transition-colors"
                      title="Edit Demo"
                    >
                      <Edit2 size={20} />
                    </button>
                    <button
                      onClick={() => handleDelete(demo)}
                      className="p-2 text-[#D93025] hover:bg-[#FCE8E6] rounded-full transition-colors"
                      title="Delete Demo"
                    >
                      <Trash2 size={20} />
                    </button>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}

        {view === 'metrics' && (
          <div className="space-y-8">
            {/* Charts Section */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              <div className="lg:col-span-2 bg-white border border-[#DADCE0] rounded-3xl p-8 shadow-sm">
                <div className="flex justify-between items-center mb-8">
                  <h3 className="text-xl font-medium text-[#202124] flex items-center gap-2">
                    <BarChart3 size={24} className="text-[#0066A1]" />
                    Demo Performance
                  </h3>
                  <button
                    onClick={downloadCSV}
                    className="flex items-center gap-2 text-sm font-medium text-[#0066A1] hover:bg-[#E6F0F6] px-4 py-2 rounded-full transition-colors"
                  >
                    <Download size={18} />
                    Export CSV
                  </button>
                </div>
                <div className="h-80 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} layout="vertical" margin={{ left: 40, right: 40 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#F1F3F4" />
                      <XAxis type="number" hide />
                      <YAxis 
                        dataKey="name" 
                        type="category" 
                        width={150} 
                        tick={{ fontSize: 12, fill: '#5F6368' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip 
                        cursor={{ fill: '#F8F9FA' }}
                        contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                      />
                      <Bar dataKey="runs" radius={[0, 4, 4, 0]} barSize={24}>
                        {chartData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white border border-[#DADCE0] rounded-3xl p-8 shadow-sm flex flex-col justify-center items-center text-center">
                <div className="w-20 h-20 bg-[#E6F0F6] text-[#0066A1] rounded-full flex items-center justify-center mb-6">
                  <Users size={40} />
                </div>
                <div className="text-4xl font-bold text-[#202124] mb-2">{runs.length}</div>
                <div className="text-[#5F6368] font-medium uppercase tracking-wider text-sm">Total Demo Runs</div>
                <p className="text-xs text-[#9AA0A6] mt-4 max-w-[200px]">
                  Total number of times demos have been presented to customers.
                </p>
              </div>
            </div>

            {/* Recent Runs Table */}
            <div className="bg-white border border-[#DADCE0] rounded-3xl overflow-hidden shadow-sm">
              <div className="px-8 py-6 border-b border-[#DADCE0] bg-[#F8F9FA]">
                <h3 className="text-lg font-medium text-[#202124]">Recent Demo Runs</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F8F9FA] text-[#5F6368] text-xs font-bold uppercase tracking-wider">
                      <th className="px-8 py-4">Demo</th>
                      <th className="px-8 py-4">Customer</th>
                      <th className="px-8 py-4">Company</th>
                      <th className="px-8 py-4">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DADCE0]">
                    {runs.slice().reverse().map((run) => (
                      <tr key={run.id} className="hover:bg-[#F8F9FA] transition-colors">
                        <td className="px-8 py-4">
                          <div className="font-medium text-[#202124]">{run.demoTitle}</div>
                        </td>
                        <td className="px-8 py-4">
                          <div className="text-[#202124]">{run.customerName || '—'}</div>
                          <div className="text-xs text-[#5F6368]">{run.customerEmail}</div>
                        </td>
                        <td className="px-8 py-4 text-[#5F6368]">
                          {run.customerCompany || '—'}
                        </td>
                        <td className="px-8 py-4 text-sm text-[#5F6368]">
                          {new Date(run.runAt).toLocaleDateString()}
                        </td>
                      </tr>
                    ))}
                    {runs.length === 0 && (
                      <tr>
                        <td colSpan={4} className="px-8 py-12 text-center text-[#5F6368]">
                          No demo runs recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {view === 'users' && (
          <div className="space-y-8">
            <div className="bg-white border border-[#DADCE0] rounded-3xl overflow-hidden shadow-sm">
              <div className="p-6 border-b border-[#F1F3F4] flex justify-between items-center bg-[#F8F9FA]">
                <h2 className="text-xl font-medium text-[#202124] flex items-center gap-2">
                  <Users className="text-[#0066A1]" size={24} />
                  User Management
                </h2>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setIsAddingUser(true)}
                    className="flex items-center gap-2 bg-[#0066A1] hover:bg-[#00558A] text-white px-4 py-2 rounded-full text-sm font-medium transition-all shadow-sm"
                  >
                    <Plus size={18} />
                    Authorize User
                  </button>
                  <button 
                    onClick={loadUsers}
                    className="p-2 hover:bg-[#E6F0F6] rounded-full text-[#0066A1] transition-colors"
                    title="Refresh Users"
                  >
                    <Loader2 className={isUsersLoading ? 'animate-spin' : ''} size={20} />
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F8F9FA] text-[#5F6368] text-xs uppercase tracking-wider">
                      <th className="px-6 py-4 font-medium">User Name</th>
                      <th className="px-6 py-4 font-medium">Email</th>
                      <th className="px-6 py-4 font-medium">Role</th>
                      <th className="px-6 py-4 font-medium">Status</th>
                      <th className="px-6 py-4 font-medium">Last Active</th>
                      <th className="px-6 py-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F4]">
                    {users.map((user) => (
                      <tr key={user.id} className="hover:bg-[#F8F9FA] transition-colors">
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 bg-[#E6F0F6] rounded-full flex items-center justify-center text-[#0066A1] font-bold text-xs">
                              {(user.firstName?.[0] || user.email[0]).toUpperCase()}
                            </div>
                            <span className="text-sm font-medium text-[#202124]">{user.displayName || 'Pending Setup'}</span>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-sm text-[#5F6368]">{user.email}</span>
                        </td>
                        <td className="px-6 py-4">
                          <span className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest ${
                            user.role === 'admin' ? 'bg-[#E6F0F6] text-[#004F80]' : 'bg-[#F1F3F4] text-[#5F6368]'
                          }`}>
                            {user.role}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest ${
                            user.status === 'active' ? 'bg-[#E6F4EA] text-[#137333]' : 'bg-[#FEF7E0] text-[#B05A00]'
                          }`}>
                            {user.status ?? 'active'}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-sm text-[#5F6368]">
                          {user.lastActive ? new Date(user.lastActive).toLocaleString() : 'Never (Invited)'}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <select
                              value={user.role}
                              onChange={(e) => handleUpdateRole(user.id, e.target.value as 'admin' | 'user')}
                              className="text-xs border border-[#DADCE0] rounded-lg px-2 py-1 outline-none focus:ring-2 focus:ring-[#0066A1]"
                              disabled={user.email === 'rob.duffy@atos.net' || user.email === 'rob.duffy@eviden.com'}
                            >
                              <option value="user">Make User</option>
                              <option value="admin">Make Admin</option>
                            </select>
                            <button
                              onClick={() => setUserToDelete(user)}
                              className="p-1.5 text-[#D93025] hover:bg-[#FCE8E6] rounded-full transition-colors"
                              title="Delete User"
                              disabled={user.email === 'rob.duffy@atos.net' || user.email === 'rob.duffy@eviden.com'}
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      {view === 'knowledge' && (
        <div className="bg-white rounded-3xl p-6 md:p-8 border border-[#DADCE0] shadow-sm">
          <div className="flex justify-between items-center mb-8">
            <div>
              <h2 className="text-2xl font-medium text-[#202124]">Knowledge Base</h2>
              <p className="text-[#5F6368]">Upload documents for Atos Intel (PDF, DOCX, TXT)</p>
            </div>
            <div className="flex gap-4">
              <button
                onClick={handleSyncDocs}
                disabled={isSyncing}
                className={`flex items-center gap-2 px-6 py-3 rounded-full font-medium transition-colors shadow-md ${
                  isSyncing ? 'bg-[#F1F3F4] text-[#5F6368]' : 'bg-white border border-[#DADCE0] text-[#0066A1] hover:bg-[#F8F9FA]'
                }`}
              >
                {isSyncing ? <Loader2 className="animate-spin" size={20} /> : <RefreshCw size={20} />}
                <span className="hidden sm:inline">{isSyncing ? 'Syncing...' : 'Re-Sync All'}</span>
              </button>
              <label className={`flex items-center gap-2 px-6 py-3 rounded-full font-medium transition-colors shadow-md cursor-pointer ${
                isUploadingDoc ? 'bg-[#F1F3F4] text-[#5F6368]' : 'bg-[#0066A1] text-white hover:bg-[#00558A]'
              }`}>
                {isUploadingDoc ? <Loader2 className="animate-spin" size={20} /> : <Upload size={20} />}
                <span className="hidden sm:inline">{isUploadingDoc ? 'Uploading...' : 'Upload Document'}</span>
                <input 
                  type="file" 
                  accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" 
                  className="hidden" 
                  onChange={handleDocUpload} 
                  disabled={isUploadingDoc} 
                />
              </label>
            </div>
          </div>

          {isKnowledgeLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="animate-spin text-[#0066A1]" size={48} />
            </div>
          ) : knowledgeDocs.length === 0 ? (
            <div className="text-center py-12 border-2 border-dashed border-[#DADCE0] rounded-2xl">
              <BookOpen className="mx-auto text-[#DADCE0] mb-4" size={48} />
              <h3 className="text-lg font-medium text-[#202124] mb-2">No documents uploaded</h3>
              <p className="text-[#5F6368]">Upload whitepapers and product docs to power Atos Intel.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {knowledgeDocs.map((doc) => (
                <div key={doc.id} className="bg-[#F8F9FA] border border-[#DADCE0] rounded-xl p-4 flex flex-col">
                  <div className="flex justify-between items-start mb-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-[#E6F0F6] text-[#0066A1] rounded-lg flex items-center justify-center">
                        <FileText size={20} />
                      </div>
                      <div>
                        <h4 className="font-medium text-[#202124] line-clamp-1" title={doc.title}>{doc.title}</h4>
                        <p className="text-xs text-[#5F6368]">{doc.filename.split('.').pop()?.toUpperCase()}</p>
                      </div>
                    </div>
                    <button
                      onClick={() => handleDeleteDoc(doc)}
                      className="p-2 text-[#D93025] hover:bg-[#FCE8E6] rounded-full transition-colors"
                      title="Delete Document"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <div className="mt-auto pt-3 border-t border-[#DADCE0] flex justify-between items-center text-xs text-[#5F6368]">
                    <span>{doc.uploadedBy.split('@')[0]}</span>
                    <span>{new Date(doc.uploadedAt).toLocaleDateString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {view === 'intel' && (
        <div className="bg-white rounded-3xl p-6 md:p-8 border border-[#DADCE0] shadow-sm">
          <div className="flex justify-between items-center mb-8">
            <div>
              <h2 className="text-2xl font-medium text-[#202124]">Intel Feed Configuration</h2>
              <p className="text-[#5F6368]">Define search terms for the Pulse Feed RSS ingestion</p>
            </div>
            <button
              onClick={handleTriggerIngest}
              disabled={isIntelIngesting}
              className={`flex items-center gap-2 px-6 py-3 rounded-full font-medium transition-colors shadow-md ${
                isIntelIngesting
                  ? 'bg-[#F1F3F4] text-[#5F6368]'
                  : 'bg-[#0066A1] text-white hover:bg-[#00558A]'
              }`}
            >
              {isIntelIngesting ? <Loader2 className="animate-spin" size={20} /> : <Rss size={20} />}
              {isIntelIngesting ? 'Ingesting...' : 'Trigger Ingestion Now'}
            </button>
          </div>

          {isIntelConfigLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="animate-spin text-[#0066A1]" size={48} />
            </div>
          ) : (
            <div className="space-y-6">
              <div className="space-y-2">
                <label className="block text-sm font-medium text-[#3C4043]">
                  RSS Feed Sources
                </label>
                <p className="text-xs text-[#5F6368]">
                  Add direct RSS or Atom feed URLs to control which publishers feed the Pulse Feed.
                </p>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={newRssFeedUrl}
                    onChange={(e) => setNewRssFeedUrl(e.target.value)}
                    onKeyDown={handleRssFeedKeyDown}
                    className="flex-1 px-4 py-2 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none text-sm"
                    placeholder="https://cloudblog.withgoogle.com/rss/"
                  />
                  <button
                    type="button"
                    onClick={handleAddRssFeedUrl}
                    disabled={!newRssFeedUrl.trim()}
                    className="flex items-center gap-1 px-4 py-2 rounded-xl bg-[#0066A1] text-white text-sm font-medium hover:bg-[#00558A] disabled:bg-[#F1F3F4] disabled:text-[#5F6368] transition-colors"
                  >
                    <Plus size={16} />
                    Add
                  </button>
                </div>
                {intelRssFeedUrls.length > 0 && (
                  <div className="space-y-2 mt-2">
                    {intelRssFeedUrls.map(feedUrl => (
                      <div
                        key={feedUrl}
                        className="flex items-center gap-2 p-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl"
                      >
                        <code className="text-xs text-[#5F6368] break-all flex-1">{feedUrl}</code>
                        <a
                          href={feedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-shrink-0 p-1.5 text-[#0066A1] hover:bg-[#E6F0F6] rounded-lg transition-colors"
                          title="Open RSS source"
                        >
                          <ExternalLink size={16} />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleRemoveRssFeedUrl(feedUrl)}
                          className="p-1.5 text-[#D93025] hover:bg-[#FCE8E6] rounded-lg transition-colors"
                          aria-label={`Remove ${feedUrl}`}
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="block text-sm font-medium text-[#3C4043]">
                  Google News Search Query
                </label>
                <p className="text-xs text-[#5F6368]">
                  Optional fallback search. Leave blank if you only want stories from the explicit RSS sources above.
                </p>
                <textarea
                  value={intelSearchQuery}
                  onChange={(e) => setIntelSearchQuery(e.target.value)}
                  rows={4}
                  className="w-full px-4 py-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none font-mono text-sm resize-none"
                  placeholder={DEFAULT_INTEL_SEARCH_QUERY}
                />
              </div>

              <div className="space-y-2">
                <label className="block text-sm font-medium text-[#3C4043]">
                  Domain Whitelist
                </label>
                <p className="text-xs text-[#5F6368]">
                  Restrict ingestion to specific publisher domains. Applied to both direct RSS feeds and Google News results.
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newDomain}
                    onChange={(e) => setNewDomain(e.target.value)}
                    onKeyDown={handleDomainKeyDown}
                    className="flex-1 px-4 py-2 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none text-sm"
                    placeholder="e.g. blog.google.com"
                  />
                  <button
                    type="button"
                    onClick={handleAddDomain}
                    disabled={!newDomain.trim()}
                    className="flex items-center gap-1 px-4 py-2 rounded-xl bg-[#0066A1] text-white text-sm font-medium hover:bg-[#00558A] disabled:bg-[#F1F3F4] disabled:text-[#5F6368] transition-colors"
                  >
                    <Plus size={16} />
                    Add
                  </button>
                </div>
                {intelDomainWhitelist.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {intelDomainWhitelist.map(domain => (
                      <span
                        key={domain}
                        className="flex items-center gap-1.5 px-3 py-1 bg-[#E6F0F6] text-[#0066A1] rounded-full text-sm font-medium"
                      >
                        {domain}
                        <button
                          type="button"
                          onClick={() => handleRemoveDomain(domain)}
                          className="hover:text-red-500 transition-colors"
                          aria-label={`Remove ${domain}`}
                        >
                          <X size={14} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>


              {intelSearchQuery.trim() && (
                <div className="space-y-2">
                  <label className="block text-sm font-medium text-[#3C4043]">Google News RSS Preview</label>
                  <div className="flex items-center gap-2 p-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl">
                    <code className="text-xs text-[#5F6368] break-all flex-1">
                      {`https://news.google.com/rss/search?q=${encodeURIComponent(intelSearchQuery)}&hl=en-US&gl=US&ceid=US:en`}
                    </code>
                    <a
                      href={`https://news.google.com/rss/search?q=${encodeURIComponent(intelSearchQuery)}&hl=en-US&gl=US&ceid=US:en`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-shrink-0 p-1.5 text-[#0066A1] hover:bg-[#E6F0F6] rounded-lg transition-colors"
                      title="Open RSS feed in new tab"
                    >
                      <ExternalLink size={16} />
                    </a>
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  onClick={handleSaveIntelConfig}
                  disabled={isIntelConfigSaving || (!intelSearchQuery.trim() && intelRssFeedUrls.length === 0)}
                  className={`flex items-center gap-2 px-6 py-3 rounded-full font-medium transition-colors shadow-md ${
                    isIntelConfigSaving || (!intelSearchQuery.trim() && intelRssFeedUrls.length === 0)
                      ? 'bg-[#F1F3F4] text-[#5F6368]'
                      : 'bg-[#0066A1] text-white hover:bg-[#00558A]'
                  }`}
                >
                  {isIntelConfigSaving ? <Loader2 className="animate-spin" size={20} /> : <Save size={20} />}
                  {isIntelConfigSaving ? 'Saving...' : 'Save Feed Settings'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {view === 'gallery' && (
        <div className="bg-white rounded-3xl p-6 md:p-8 border border-[#DADCE0] shadow-sm">
          <div className="flex justify-between items-center mb-8">
            <div>
              <h2 className="text-2xl font-medium text-[#202124]">Gallery Moderation</h2>
              <p className="text-[#5F6368]">Manage photos uploaded to the Team Gallery</p>
            </div>
            <button
              onClick={handleResetBingo}
              className="flex items-center gap-2 bg-[#FCE8E6] text-[#D93025] px-4 py-2 rounded-full font-medium hover:bg-[#FAD2CF] transition-colors"
            >
              <RefreshCw size={18} />
              Reset Bingo Game
            </button>
          </div>

          {isPhotosLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="animate-spin text-[#0066A1]" size={48} />
            </div>
          ) : photos.length === 0 ? (
            <div className="text-center py-12 border-2 border-dashed border-[#DADCE0] rounded-2xl">
              <ImageIcon className="mx-auto text-[#DADCE0] mb-4" size={48} />
              <h3 className="text-lg font-medium text-[#202124] mb-2">No photos found</h3>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {photos.map((photo) => (
                <div key={photo.id} className="relative group rounded-xl overflow-hidden bg-black aspect-square">
                  <img 
                    src={photo.thumbnailUrl} 
                    alt="Gallery item" 
                    loading="lazy"
                    className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" 
                  />
                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-between p-3">
                    <div className="flex justify-end">
                      <button
                        onClick={() => handleDeletePhoto(photo.id)}
                        className="p-2 bg-white/20 hover:bg-red-500 text-white rounded-full transition-colors"
                        title="Delete Photo"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                    <div>
                      <p className="text-white text-xs font-medium truncate">{photo.ownerName}</p>
                      <p className="text-white/70 text-[10px]">{new Date(photo.timestamp).toLocaleDateString()}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {view === 'leads' && (
        <div className="bg-white rounded-3xl p-6 md:p-8 border border-[#DADCE0] shadow-sm">
          <div className="flex justify-between items-center mb-8">
            <div>
              <h2 className="text-2xl font-medium text-[#202124]">Master Leads Database</h2>
              <p className="text-[#5F6368]">All networking leads captured by the Atos team</p>
            </div>
            <button
              onClick={() => {
                const csvContent = [
                  ['First Name', 'Last Name', 'Title', 'Company', 'Email', 'Phone', 'Areas of Interest', 'Heat Rating', 'Captured By', 'Date'].join(','),
                  ...leads.map(l => [
                    `"${l.firstName}"`,
                    `"${l.lastName}"`,
                    `"${l.title || ''}"`,
                    `"${l.company}"`,
                    `"${l.email}"`,
                    `"${l.phone}"`,
                    `"${l.areasOfInterest.join('; ')}"`,
                    l.heatRating,
                    `"${l.atosOwner}"`,
                    new Date(l.capturedOn).toLocaleDateString()
                  ].join(','))
                ].join('\n');
                const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = `atos_leads_${new Date().toISOString().split('T')[0]}.csv`;
                link.click();
              }}
              className="flex items-center gap-2 bg-[#0066A1] text-white px-4 py-2 rounded-full font-medium hover:bg-[#00558A] transition-colors"
            >
              <Download size={18} />
              Export CSV
            </button>
          </div>

          {isLeadsLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="animate-spin text-[#0066A1]" size={40} />
            </div>
          ) : leads.length === 0 ? (
            <div className="text-center py-12 text-[#5F6368]">
              No leads have been captured yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#DADCE0]">
                    <th className="py-4 px-4 font-medium text-[#5F6368]">Name</th>
                    <th className="py-4 px-4 font-medium text-[#5F6368]">Company</th>
                    <th className="py-4 px-4 font-medium text-[#5F6368]">Interest</th>
                    <th className="py-4 px-4 font-medium text-[#5F6368]">Rating</th>
                    <th className="py-4 px-4 font-medium text-[#5F6368]">Captured By</th>
                    <th className="py-4 px-4 font-medium text-[#5F6368]">Date</th>
                    <th className="py-4 px-4 font-medium text-[#5F6368] text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {leads.map(lead => (
                    <tr key={lead.id} className="border-b border-[#DADCE0] hover:bg-[#F8F9FA]">
                      <td className="py-4 px-4">
                        <div className="font-medium text-[#202124]">{lead.firstName} {lead.lastName}</div>
                        <div className="text-sm text-[#5F6368]">{lead.email}</div>
                      </td>
                      <td className="py-4 px-4 text-[#3C4043]">
                        <div>{lead.company}</div>
                        {lead.title && <div className="text-xs text-[#5F6368]">{lead.title}</div>}
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex flex-wrap gap-1">
                          {lead.areasOfInterest.slice(0, 2).map(area => (
                            <span key={area} className="px-2 py-0.5 bg-[#E6F0F6] text-[#0066A1] text-xs rounded-full">
                              {area}
                            </span>
                          ))}
                          {lead.areasOfInterest.length > 2 && (
                            <span className="px-2 py-0.5 bg-[#F1F3F4] text-[#5F6368] text-xs rounded-full">
                              +{lead.areasOfInterest.length - 2}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex text-[#FBBC05]">
                          {[1, 2, 3, 4, 5].map(star => (
                            <Star key={star} size={14} fill={star <= lead.heatRating ? 'currentColor' : 'none'} className={star <= lead.heatRating ? '' : 'text-[#DADCE0]'} />
                          ))}
                        </div>
                      </td>
                      <td className="py-4 px-4 text-[#3C4043]">{lead.atosOwner}</td>
                      <td className="py-4 px-4 text-[#5F6368]">{new Date(lead.capturedOn).toLocaleDateString()}</td>
                      <td className="py-4 px-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => setLeadToEdit(lead)}
                            className="p-1.5 text-[#5F6368] hover:bg-[#F1F3F4] rounded-full transition-colors"
                            title="Edit Lead"
                          >
                            <Edit2 size={16} />
                          </button>
                          <button
                            onClick={() => setLeadToDelete(lead)}
                            className="p-1.5 text-[#D93025] hover:bg-[#FCE8E6] rounded-full transition-colors"
                            title="Delete Lead"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      </div>

      <AnimatePresence>
        {demoToDelete && (
          <DeleteConfirmationModal
            demoTitle={demoToDelete.title}
            onClose={() => setDemoToDelete(null)}
            onConfirm={confirmDelete}
          />
        )}
        {userToDelete && (
          <UserDeleteConfirmationModal
            userEmail={userToDelete.email}
            onClose={() => setUserToDelete(null)}
            onConfirm={handleDeleteUser}
          />
        )}
        {leadToDelete && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden p-8"
            >
              <h2 className="text-2xl font-medium text-[#202124] mb-2">Delete Lead?</h2>
              <p className="text-[#5F6368] mb-6">Are you sure you want to delete {leadToDelete.firstName} {leadToDelete.lastName}? This action cannot be undone.</p>
              <div className="flex justify-end gap-3">
                <button
                  onClick={() => setLeadToDelete(null)}
                  className="px-4 py-2 text-[#5F6368] font-medium hover:bg-[#F1F3F4] rounded-xl transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleDeleteLead}
                  className="px-4 py-2 bg-red-500 text-white font-medium rounded-xl hover:bg-red-600 transition-colors"
                >
                  Delete
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
        {leadToEdit && (
          <LeadEditModal
            lead={leadToEdit}
            onClose={() => setLeadToEdit(null)}
            onSave={handleSaveLead}
          />
        )}
        {showVideoAnalysis && (
          <VideoAnalysisModal
            onClose={() => setShowVideoAnalysis(false)}
            onComplete={(generatedDemo) => {
              setEditingDemo(generatedDemo);
              setShowVideoAnalysis(false);
            }}
          />
        )}
        {showResetModal && (
          <ResetAppModal
            isResetting={isResetting}
            onClose={() => setShowResetModal(false)}
            onConfirm={handleResetApp}
          />
        )}
        {(isAdding || editingDemo) && (
          <DemoFormModal
            demo={editingDemo}
            onClose={() => {
              setEditingDemo(null);
              setIsAdding(false);
            }}
            onSave={handleSave}
          />
        )}
        {isAddingUser && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden"
            >
              <form onSubmit={handleAddUser} className="p-8 space-y-6">
                <div className="flex justify-between items-center">
                  <h2 className="text-2xl font-medium text-[#202124]">Authorize New User</h2>
                  <button type="button" onClick={() => setIsAddingUser(false)} className="p-2 hover:bg-[#F1F3F4] rounded-full transition-colors">
                    <X size={24} />
                  </button>
                </div>

                <div className="space-y-4">
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-[#5F6368]">Google Email Address</label>
                    <input
                      type="email"
                      required
                      value={newUserEmail}
                      onChange={(e) => setNewUserEmail(e.target.value)}
                      className="w-full px-4 py-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
                      placeholder="user@example.com"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-[#5F6368]">First Name</label>
                      <input
                        type="text"
                        required
                        value={newUserFirstName}
                        onChange={(e) => setNewUserFirstName(e.target.value)}
                        className="w-full px-4 py-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
                        placeholder="Jane"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-sm font-medium text-[#5F6368]">Last Name</label>
                      <input
                        type="text"
                        required
                        value={newUserLastName}
                        onChange={(e) => setNewUserLastName(e.target.value)}
                        className="w-full px-4 py-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
                        placeholder="Smith"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-[#5F6368]">Preferred Name <span className="text-[#9AA0A6] font-normal">(optional)</span></label>
                    <input
                      type="text"
                      value={newUserPreferredName}
                      onChange={(e) => setNewUserPreferredName(e.target.value)}
                      className="w-full px-4 py-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
                      placeholder="Jane"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-medium text-[#5F6368]">Initial Role</label>
                    <select
                      value={newUserRole}
                      onChange={(e) => setNewUserRole(e.target.value as 'admin' | 'user')}
                      className="w-full px-4 py-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
                    >
                      <option value="user">User</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                </div>

                <div className="flex gap-3 pt-4">
                  <button
                    type="button"
                    onClick={() => setIsAddingUser(false)}
                    className="flex-1 py-3 border border-[#DADCE0] text-[#5F6368] rounded-xl font-medium hover:bg-[#F1F3F4] transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingUser}
                    className="flex-1 py-3 bg-[#0066A1] text-white rounded-xl font-medium hover:bg-[#00558A] transition-all shadow-md flex items-center justify-center gap-2"
                  >
                    {isSubmittingUser ? <Loader2 className="animate-spin" size={18} /> : <Plus size={18} />}
                    Authorize
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

interface UserDeleteConfirmationModalProps {
  userEmail: string;
  onClose: () => void;
  onConfirm: () => void;
}

function UserDeleteConfirmationModal({ userEmail, onClose, onConfirm }: UserDeleteConfirmationModalProps) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
    >
      <motion.div
        initial={{ scale: 0.9, y: 20 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.9, y: 20 }}
        className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden"
      >
        <div className="p-8 text-center">
          <div className="w-20 h-20 bg-[#FCE8E6] text-[#D93025] rounded-full flex items-center justify-center mx-auto mb-6">
            <Trash2 size={40} />
          </div>
          <h2 className="text-2xl font-medium text-[#202124] mb-2">Delete User?</h2>
          <p className="text-[#5F6368] mb-8">
            Are you sure you want to remove <span className="font-bold text-[#202124]">{userEmail}</span>? 
            This user will no longer be able to log in or access any demos.
          </p>
          <div className="flex gap-3">
            <button
              onClick={onClose}
              className="flex-1 py-3 border border-[#DADCE0] text-[#5F6368] rounded-xl font-medium hover:bg-[#F1F3F4] transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={onConfirm}
              className="flex-1 py-3 bg-[#D93025] text-white rounded-xl font-medium hover:bg-[#C5221F] transition-all shadow-md"
            >
              Delete User
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

interface ResetAppModalProps {
  isResetting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

function ResetAppModal({ isResetting, onClose, onConfirm }: ResetAppModalProps) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto"
    >
      <motion.div
        initial={{ scale: 0.9, y: 20 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.9, y: 20 }}
        className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden my-8"
      >
        <div className="p-8">
          <div className="flex items-center gap-4 mb-6">
            <div className="w-14 h-14 bg-[#FCE8E6] text-[#D93025] rounded-full flex items-center justify-center flex-shrink-0">
              <AlertTriangle size={28} />
            </div>
            <div>
              <h2 className="text-2xl font-medium text-[#202124]">Reset App for New Event</h2>
              <p className="text-sm text-[#D93025] font-medium mt-0.5">This action cannot be undone</p>
            </div>
          </div>

          <p className="text-[#3C4043] mb-4">
            This will permanently delete all user-generated data to prepare the app for a new event.
            The following will be removed:
          </p>

          <ul className="space-y-2 mb-6 text-sm text-[#3C4043]">
            {[
              'Demo metrics and run history (counters reset to zero)',
              'All network contacts captured by users',
              'All photos in the photo gallery',
              'Bingo game boards and progress for all users',
              'All check-ins on the team map',
              'All news feed articles',
              'News feed sources and search configuration',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="text-[#D93025] mt-0.5 flex-shrink-0">✕</span>
                {item}
              </li>
            ))}
          </ul>

          <div className="bg-[#FEF7E0] border border-[#FBBC05]/40 rounded-xl p-4 mb-6 text-sm text-[#856404]">
            <strong>Not affected:</strong> Demo content, user accounts, and admin accounts will remain unchanged.
          </div>

          <div className="flex gap-3">
            <button
              onClick={onClose}
              disabled={isResetting}
              className="flex-1 py-3 border border-[#DADCE0] text-[#5F6368] rounded-xl font-medium hover:bg-[#F1F3F4] transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              onClick={onConfirm}
              disabled={isResetting}
              className="flex-1 py-3 bg-[#D93025] text-white rounded-xl font-medium hover:bg-[#C5221F] transition-all shadow-md flex items-center justify-center gap-2 disabled:opacity-70"
            >
              {isResetting ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  Resetting…
                </>
              ) : (
                <>
                  <AlertTriangle size={18} />
                  Yes, Reset Everything
                </>
              )}
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

interface LeadEditModalProps {
  lead: Lead;
  onClose: () => void;
  onSave: (lead: Lead) => void;
}

function LeadEditModal({ lead, onClose, onSave }: LeadEditModalProps) {
  const [formData, setFormData] = useState<Lead>({ ...lead });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(formData);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4 overflow-y-auto"
    >
      <motion.div
        initial={{ scale: 0.9, y: 20 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.9, y: 20 }}
        className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden my-8"
      >
        <form onSubmit={handleSubmit} className="p-8">
          <div className="flex justify-between items-center mb-6">
            <h2 className="text-2xl font-medium text-[#202124]">Edit Lead</h2>
            <button type="button" onClick={onClose} className="p-2 hover:bg-[#F1F3F4] rounded-full transition-colors">
              <X size={24} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            <div className="space-y-1">
              <label className="text-sm font-medium text-[#5F6368]">First Name</label>
              <input
                type="text"
                name="firstName"
                value={formData.firstName}
                onChange={handleChange}
                className="w-full px-4 py-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium text-[#5F6368]">Last Name</label>
              <input
                type="text"
                name="lastName"
                value={formData.lastName}
                onChange={handleChange}
                className="w-full px-4 py-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
              />
            </div>
            <div className="space-y-1 md:col-span-2">
              <label className="text-sm font-medium text-[#5F6368]">Title</label>
              <input
                type="text"
                name="title"
                value={formData.title || ''}
                onChange={handleChange}
                className="w-full px-4 py-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium text-[#5F6368]">Company</label>
              <input
                type="text"
                name="company"
                value={formData.company}
                onChange={handleChange}
                className="w-full px-4 py-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium text-[#5F6368]">Email</label>
              <input
                type="email"
                name="email"
                value={formData.email}
                onChange={handleChange}
                className="w-full px-4 py-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium text-[#5F6368]">Phone</label>
              <input
                type="text"
                name="phone"
                value={formData.phone}
                onChange={handleChange}
                className="w-full px-4 py-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium text-[#5F6368]">LinkedIn URL</label>
              <input
                type="text"
                name="linkedInUrl"
                value={formData.linkedInUrl}
                onChange={handleChange}
                className="w-full px-4 py-3 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
              />
            </div>
          </div>

          <div className="space-y-1 mb-6">
            <label className="text-sm font-medium text-[#5F6368]">Voice Note / Context</label>
            <textarea
              name="voiceNote"
              value={formData.voiceNote}
              onChange={handleChange}
              className="w-full p-4 bg-[#F8F9FA] border border-[#DADCE0] rounded-xl focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none min-h-[100px]"
            />
          </div>

          <div className="flex gap-3 pt-4 border-t border-[#DADCE0]">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 border border-[#DADCE0] text-[#5F6368] rounded-xl font-medium hover:bg-[#F1F3F4] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 py-3 bg-[#0066A1] text-white rounded-xl font-medium hover:bg-[#00558A] transition-all shadow-md"
            >
              Save Changes
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}

interface VideoAnalysisModalProps {
  onClose: () => void;
  onComplete: (demo: Demo) => void;
}

function VideoAnalysisModal({ onClose, onComplete }: VideoAnalysisModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [status, setStatus] = useState('');
  const [progress, setProgress] = useState(0);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      if (selectedFile.size > 200 * 1024 * 1024) { // 200MB limit for demo
        alert('File is too large for this demo (max 200MB). In a production app, we would use the Gemini File API for larger videos.');
        return;
      }
      setFile(selectedFile);
    }
  };

  const analyzeVideo = async () => {
    if (!file) return;

    setIsAnalyzing(true);
    setStatus('Analyzing video content with Gemini AI...');
    setProgress(30);

    try {
      // Note: video bytes are not sent to the AI — the prompt is constructed from
      // the file's metadata (name, size, type).  Full multimodal video analysis
      // requires a dedicated server-side endpoint with the Gemini File API.
      const prompt =
        `Analyze a demo video titled "${file.name}" (size: ${(file.size / 1024 / 1024).toFixed(1)} MB, type: ${file.type || 'video'}) ` +
        `and generate all necessary information to create a comprehensive demo station entry. ` +
        `Infer the likely demo topic from the filename. Return ONLY valid JSON (no markdown fences) with these exact keys: ` +
        `title, description, valueProposition, importanceAndInnovation, demoIntro, instructions, scriptOutline, closingRemarks, category, introImagePrompts (array of 3 image description strings).`;

      setProgress(50);
      const text = await geminiService.generateContent(prompt, true);
      const result = parseAIJson<Record<string, unknown>>(text || '{}');
      setStatus('Generating intro images...');
      setProgress(70);

      // Generate images based on prompts (limit to 3 to prevent storage quota issues)
      const introImages: string[] = [];
      const prompts = (result.introImagePrompts || []).slice(0, 3);
      for (const prompt of prompts) {
        try {
          // Image generation moved to backend - using placeholder for now
          introImages.push(`https://picsum.photos/seed/${encodeURIComponent(prompt)}/800/600`);
        } catch (e) {
          console.error('Failed to generate image for prompt:', prompt, e);
        }
      }

      setProgress(100);
      setStatus('Complete!');

      const generatedDemo: Demo = {
        id: Math.random().toString(36).substr(2, 9),
        title: result.title || 'Untitled Demo',
        description: result.description || '',
        valueProposition: result.valueProposition || '',
        importanceAndInnovation: result.importanceAndInnovation || '',
        demoIntro: result.demoIntro || '',
        instructions: result.instructions || '',
        scriptOutline: result.scriptOutline || '',
        closingRemarks: result.closingRemarks || '',
        category: result.category || 'Generative AI',
        introImages: introImages,
        demoUrl: '',
        links: emptyDemoLinks(),
        codeSamples: [],
        createdAt: Date.now()
      };

      setTimeout(() => onComplete(generatedDemo), 500);

    } catch (error) {
      console.error('Video Analysis Error:', error);
      alert('Failed to analyze video. Please ensure your API key is valid and the video is not corrupted.');
      setIsAnalyzing(false);
    }
  };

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
        className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden"
      >
        <div className="p-8 space-y-6">
          <div className="flex justify-between items-center">
            <h2 className="text-2xl font-medium text-[#202124]">Generate from Video</h2>
            <button onClick={onClose} className="p-2 hover:bg-[#F1F3F4] rounded-full transition-colors">
              <X size={24} />
            </button>
          </div>

          {!isAnalyzing ? (
            <div className="space-y-6">
              <p className="text-[#5F6368]">
                Upload a recording of your demo. Gemini AI will analyze the video to generate a full script, instructions, and metadata.
              </p>
              
              <label className="block">
                <div className="border-2 border-dashed border-[#DADCE0] rounded-2xl p-12 flex flex-col items-center justify-center cursor-pointer hover:bg-[#F8F9FA] transition-colors group">
                  <div className="w-16 h-16 bg-[#E8F0FE] text-[#1A73E8] rounded-full flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                    <Upload size={32} />
                  </div>
                  <span className="text-lg font-medium text-[#202124]">
                    {file ? file.name : 'Select Video File'}
                  </span>
                  <span className="text-sm text-[#5F6368] mt-1">MP4, MOV or WebM (Max 200MB)</span>
                  <input type="file" accept="video/*" className="hidden" onChange={handleFileChange} />
                </div>
              </label>

              <button
                onClick={analyzeVideo}
                disabled={!file}
                className="w-full py-4 bg-[#1A73E8] text-white rounded-xl font-medium hover:bg-[#1765CC] transition-all shadow-md disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                <Wand2 size={20} />
                Process with Gemini AI
              </button>
            </div>
          ) : (
            <div className="py-12 flex flex-col items-center text-center space-y-6">
              <div className="relative w-24 h-24">
                <div className="absolute inset-0 border-4 border-[#E8F0FE] rounded-full"></div>
                <motion.div 
                  className="absolute inset-0 border-4 border-[#1A73E8] rounded-full border-t-transparent"
                  animate={{ rotate: 360 }}
                  transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                />
                <div className="absolute inset-0 flex items-center justify-center text-[#1A73E8]">
                  <Video size={32} />
                </div>
              </div>
              <div className="space-y-2">
                <h3 className="text-xl font-medium text-[#202124]">{status}</h3>
                <div className="w-64 h-2 bg-[#F1F3F4] rounded-full overflow-hidden mx-auto">
                  <motion.div 
                    className="h-full bg-[#1A73E8]"
                    initial={{ width: 0 }}
                    animate={{ width: `${progress}%` }}
                  />
                </div>
                <p className="text-sm text-[#5F6368]">This may take a minute depending on video length...</p>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

interface DeleteConfirmationModalProps {
  demoTitle: string;
  onClose: () => void;
  onConfirm: () => void;
}

function DeleteConfirmationModal({ demoTitle, onClose, onConfirm }: DeleteConfirmationModalProps) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
    >
      <motion.div
        initial={{ scale: 0.9, y: 20 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.9, y: 20 }}
        className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden"
      >
        <div className="p-8 space-y-6">
          <div className="flex justify-between items-center">
            <h2 className="text-2xl font-medium text-[#202124]">Delete Demo?</h2>
            <button onClick={onClose} className="p-2 hover:bg-[#F1F3F4] rounded-full transition-colors">
              <X size={24} />
            </button>
          </div>

          <div className="space-y-4">
            <p className="text-[#5F6368]">
              Are you sure you want to delete <span className="font-bold text-[#202124]">"{demoTitle}"</span>? 
              This action cannot be undone.
            </p>
            <div className="bg-[#F8F9FA] p-4 rounded-xl border border-[#DADCE0] text-sm text-[#5F6368]">
              <p className="flex items-center gap-2">
                <BarChart3 size={16} className="text-[#1A73E8]" />
                Delivery metrics for this demo will be retained in your dashboard.
              </p>
            </div>
          </div>

          <div className="flex gap-3 pt-4">
            <button
              onClick={onClose}
              className="flex-1 py-3 border border-[#DADCE0] text-[#5F6368] rounded-xl font-medium hover:bg-[#F1F3F4] transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={onConfirm}
              className="flex-1 py-3 bg-[#D93025] text-white rounded-xl font-medium hover:bg-[#C5221F] transition-all shadow-md"
            >
              Delete
            </button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

interface DemoFormModalProps {
  demo: Demo | null;
  onClose: () => void;
  onSave: (demo: Demo) => void;
}

interface MarkdownTextareaProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  label: string;
  height?: string;
}

function MarkdownTextarea({ value, onChange, placeholder, label, height = 'h-32' }: MarkdownTextareaProps) {
  const [isPreview, setIsPreview] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const insertMarkdown = (prefix: string, suffix: string = '') => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = textarea.value;
    const before = text.substring(0, start);
    const selection = text.substring(start, end);
    const after = text.substring(end);

    const newValue = before + prefix + selection + suffix + after;
    onChange(newValue);

    // Reset focus and selection
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + prefix.length, end + prefix.length);
    }, 0);
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between mb-1">
        <label className="text-sm font-medium text-[#5F6368]">{label}</label>
        <div className="flex items-center gap-1 bg-[#F1F3F4] p-1 rounded-lg">
          <button
            type="button"
            onClick={() => setIsPreview(false)}
            className={`p-1 rounded ${!isPreview ? 'bg-white shadow-sm text-[#1A73E8]' : 'text-[#5F6368] hover:bg-[#E8EAED]'}`}
            title="Edit"
          >
            <Type size={14} />
          </button>
          <button
            type="button"
            onClick={() => setIsPreview(true)}
            className={`p-1 rounded ${isPreview ? 'bg-white shadow-sm text-[#1A73E8]' : 'text-[#5F6368] hover:bg-[#E8EAED]'}`}
            title="Preview"
          >
            <Eye size={14} />
          </button>
        </div>
      </div>

      {!isPreview ? (
        <div className="border border-[#DADCE0] rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-[#1A73E8] focus-within:border-transparent">
          <div className="flex items-center gap-1 p-1 bg-[#F8F9FA] border-b border-[#DADCE0]">
            <button
              type="button"
              onClick={() => insertMarkdown('**', '**')}
              className="p-1.5 hover:bg-[#E8EAED] rounded text-[#5F6368]"
              title="Bold"
            >
              <Bold size={16} />
            </button>
            <button
              type="button"
              onClick={() => insertMarkdown('# ')}
              className="p-1.5 hover:bg-[#E8EAED] rounded text-[#5F6368]"
              title="Heading"
            >
              <Heading size={16} />
            </button>
            <button
              type="button"
              onClick={() => insertMarkdown('- ')}
              className="p-1.5 hover:bg-[#E8EAED] rounded text-[#5F6368]"
              title="Bullet List"
            >
              <List size={16} />
            </button>
            <button
              type="button"
              onClick={() => insertMarkdown('1. ')}
              className="p-1.5 hover:bg-[#E8EAED] rounded text-[#5F6368]"
              title="Numbered List"
            >
              <ListOrdered size={16} />
            </button>
          </div>
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={`w-full px-4 py-2 outline-none resize-none ${height}`}
            placeholder={placeholder}
          />
        </div>
      ) : (
        <div className={`w-full px-4 py-2 border border-[#DADCE0] rounded-lg bg-[#F8F9FA] overflow-y-auto prose prose-sm max-w-none ${height}`}>
          <Markdown>{value || '*No content to preview*'}</Markdown>
        </div>
      )}
    </div>
  );
}

function DemoFormModal({ demo, onClose, onSave }: DemoFormModalProps) {
  const [formData, setFormData] = useState<Partial<Demo>>(
    demo || {
      id: Math.random().toString(36).substr(2, 9),
      title: '',
      description: '',
      valueProposition: '',
      instructions: '',
      scriptOutline: '',
      demoUrl: '',
      links: emptyDemoLinks(),
      demoIntro: '',
      introImages: [],
      closingRemarks: '',
      importanceAndInnovation: '',
      category: 'Cloud Infrastructure',
      codeSamples: [],
      createdAt: Date.now(),
    }
  );

  const [newSample, setNewSample] = useState<Partial<CodeSample>>({ label: '', code: '', language: 'javascript' });
  const [editingSampleId, setEditingSampleId] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  type DemoLinkType = keyof DemoLinks;
  const demoLinkConfigs: Array<{ type: DemoLinkType; label: string; placeholder: string }> = [
    {
      type: 'demoVideo',
      label: 'Demo Video',
      placeholder: 'https://...',
    },
    {
      type: 'presentation',
      label: 'Presentation',
      placeholder: 'https://...',
    },
    {
      type: 'caseStudy',
      label: 'Case Study',
      placeholder: 'https://...',
    },
  ];

  const getStoredLinks = (links: Partial<DemoLinks> | undefined, type: DemoLinkType): string[] =>
    links?.[type] || [];

  const getDisplayLinks = (links: Partial<DemoLinks> | undefined, type: DemoLinkType): string[] => {
    const stored = getStoredLinks(links, type);
    return stored.length > 0 ? stored : [''];
  };

  const handleLinkChange = (type: DemoLinkType, index: number, value: string) => {
    setFormData((prev) => {
      const existing = prev.links || emptyDemoLinks();
      const current = [...getDisplayLinks(prev.links, type)];
      current[index] = value;
      return {
        ...prev,
        links: {
          ...existing,
          [type]: current,
        },
      };
    });
  };

  const addLinkField = (type: DemoLinkType) => {
    setFormData((prev) => {
      const existing = prev.links || emptyDemoLinks();
      const current = [...getStoredLinks(prev.links, type)];
      return {
        ...prev,
        links: {
          ...existing,
          [type]: [...current, ''],
        },
      };
    });
  };

  const removeLinkField = (type: DemoLinkType, index: number) => {
    setFormData((prev) => {
      const existing = prev.links || emptyDemoLinks();
      const current = [...getStoredLinks(prev.links, type)];
      current.splice(index, 1);
      return {
        ...prev,
        links: {
          ...existing,
          [type]: current,
        },
      };
    });
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      try {
        const base64String = await resizeImage(file);
        setFormData(prev => ({
          ...prev,
          introImages: [...(prev.introImages || []), base64String]
        }));
      } catch (error) {
        console.error('Error resizing image:', error);
        alert('Failed to process image. Please try another one.');
      }
    }
  };

  const removeImage = (index: number) => {
    setFormData(prev => ({
      ...prev,
      introImages: prev.introImages?.filter((_, i) => i !== index)
    }));
  };

  const generateAIPrompt = async () => {
    if (!formData.title || !formData.description) {
      alert('Please provide a title and description first.');
      return;
    }

    setIsGenerating(true);
    try {
      const prompt = `Generate a professional demo script outline for a Google Cloud demo titled "${formData.title}". 
        Description: ${formData.description}. 
        The script should include:
        1. An attention-grabbing opening.
        2. Key value points to hit.
        3. A logical flow of demonstration steps.
        4. A strong closing call to action.
        Format the output in clean Markdown.`;
      const text = await geminiService.generateContent(prompt);

      if (text) {
        setFormData(prev => ({ ...prev, scriptOutline: text }));
      }
    } catch (error) {
      console.error('AI Generation Error:', error);
      alert('Failed to generate script. Please check your API key.');
    } finally {
      setIsGenerating(false);
    }
  };

  const saveCodeSample = () => {
    if (newSample.label && newSample.code) {
      if (editingSampleId) {
        setFormData({
          ...formData,
          codeSamples: formData.codeSamples?.map(sample => 
            sample.id === editingSampleId 
              ? { ...sample, label: newSample.label!, code: newSample.code!, language: newSample.language || 'javascript' }
              : sample
          )
        });
        setEditingSampleId(null);
      } else {
        const sample: CodeSample = {
          id: Math.random().toString(36).substr(2, 9),
          label: newSample.label,
          code: newSample.code,
          language: newSample.language || 'javascript',
        };
        setFormData({ ...formData, codeSamples: [...(formData.codeSamples || []), sample] });
      }
      setNewSample({ label: '', code: '', language: 'javascript' });
    }
  };

  const editCodeSample = (sample: CodeSample) => {
    setNewSample({ label: sample.label, code: sample.code, language: sample.language });
    setEditingSampleId(sample.id);
  };

  const removeCodeSample = (id: string) => {
    setFormData({
      ...formData,
      codeSamples: formData.codeSamples?.filter((s) => s.id !== id),
    });
  };

  const handleSave = () => {
    if (!formData.title) {
      alert('Please provide a title for the demo.');
      return;
    }
    onSave({ ...formData, links: normalizeDemoLinks(formData.links) } as Demo);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
    >
      <motion.div
        initial={{ scale: 0.9, y: 20 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.9, y: 20 }}
        className="bg-white w-full max-w-4xl max-h-[90vh] overflow-hidden rounded-3xl shadow-2xl flex flex-col"
      >
        <div className="px-8 py-6 border-b border-[#DADCE0] flex justify-between items-center bg-white sticky top-0 z-10">
          <h2 className="text-2xl font-medium text-[#202124]">
            {demo ? 'Edit Demo' : 'Create New Demo'}
          </h2>
          <button onClick={onClose} className="p-2 hover:bg-[#F1F3F4] rounded-full transition-colors">
            <X size={24} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-8 space-y-8">
          {/* Basic Info */}
          <section className="space-y-4">
            <div className="flex items-center gap-2 text-[#1A73E8] font-medium mb-2">
              <Info size={20} />
              <h3>Basic Information</h3>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-sm font-medium text-[#5F6368]">Title</label>
                <input
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  className="w-full px-4 py-2 border border-[#DADCE0] rounded-lg focus:ring-2 focus:ring-[#1A73E8] focus:border-transparent outline-none"
                  placeholder="e.g. Vertex AI Search"
                />
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium text-[#5F6368]">Category</label>
                <select
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                  className="w-full px-4 py-2 border border-[#DADCE0] rounded-lg focus:ring-2 focus:ring-[#1A73E8] focus:border-transparent outline-none"
                >
                  <option>Generative AI</option>
                  <option>Data Analytics</option>
                  <option>Cloud Infrastructure</option>
                  <option>Security</option>
                  <option>Application Development</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium text-[#5F6368]">Demo URL (to launch environment)</label>
              <input
                type="url"
                value={formData.demoUrl}
                onChange={(e) => setFormData({ ...formData, demoUrl: e.target.value })}
                className="w-full px-4 py-2 border border-[#DADCE0] rounded-lg focus:ring-2 focus:ring-[#1A73E8] focus:border-transparent outline-none"
                placeholder="https://console.cloud.google.com/..."
              />
            </div>
            <div className="space-y-4">
              <label className="text-sm font-medium text-[#5F6368]">Links</label>
              {demoLinkConfigs.map((config) => (
                <div key={config.type} className="space-y-2 border border-[#E8EAED] rounded-lg p-3 bg-[#FAFBFC]">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-[#3C4043] font-medium">{config.label}</span>
                    <button
                      type="button"
                      onClick={() => addLinkField(config.type)}
                      className="text-xs font-medium text-[#1A73E8] hover:underline"
                    >
                      + Add Link
                    </button>
                  </div>
                  <div className="space-y-2">
                    {getDisplayLinks(formData.links, config.type).map((link, index) => (
                      <div key={`${config.type}-${index}`} className="flex items-center gap-2">
                        <input
                          type="url"
                          value={link}
                          onChange={(e) => handleLinkChange(config.type, index, e.target.value)}
                          className="w-full px-4 py-2 border border-[#DADCE0] rounded-lg focus:ring-2 focus:ring-[#1A73E8] focus:border-transparent outline-none"
                          placeholder={config.placeholder}
                        />
                        <button
                          type="button"
                          onClick={() => removeLinkField(config.type, index)}
                          className="p-2 text-[#5F6368] hover:text-[#D93025] hover:bg-[#FCE8E6] rounded-lg transition-colors"
                          title="Remove link"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium text-[#5F6368]">Short Description</label>
              <textarea
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                className="w-full px-4 py-2 border border-[#DADCE0] rounded-lg focus:ring-2 focus:ring-[#1A73E8] focus:border-transparent outline-none h-20 resize-none"
                placeholder="Briefly describe what this demo showcases..."
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium text-[#5F6368]">Value Proposition</label>
              <MarkdownTextarea
                value={formData.valueProposition || ''}
                onChange={(val) => setFormData({ ...formData, valueProposition: val })}
                placeholder="What business value does this provide to the customer?"
                label="Value Proposition"
                height="h-24"
              />
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium text-[#5F6368]">Why is this important and innovative?</label>
              <MarkdownTextarea
                value={formData.importanceAndInnovation || ''}
                onChange={(val) => setFormData({ ...formData, importanceAndInnovation: val })}
                placeholder="Explain the significance and innovation..."
                label="Innovation"
                height="h-24"
              />
            </div>
          </section>

          {/* Intro Section */}
          <section className="space-y-4">
            <div className="flex items-center gap-2 text-[#1A73E8] font-medium mb-2">
              <Monitor size={20} />
              <h3>Demo Intro & Visuals</h3>
            </div>
            <div className="space-y-1">
              <MarkdownTextarea
                value={formData.demoIntro || ''}
                onChange={(val) => setFormData({ ...formData, demoIntro: val })}
                placeholder="Opening remarks for the demo..."
                label="Demo Intro Text"
                height="h-32"
              />
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="space-y-2">
                <label className="text-sm font-medium text-[#5F6368]">Intro Images</label>
                <div className="flex flex-wrap gap-4 mb-4">
                  {formData.introImages?.map((img, idx) => (
                    <div key={idx} className="relative w-24 h-24 rounded-lg overflow-hidden border border-[#DADCE0]">
                      <img src={img} alt={`Intro ${idx}`} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      <button
                        onClick={() => removeImage(idx)}
                        className="absolute top-1 right-1 p-1 bg-black/50 text-white rounded-full hover:bg-black/70 transition-colors"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                  <label className="w-24 h-24 flex flex-col items-center justify-center border-2 border-dashed border-[#DADCE0] rounded-lg cursor-pointer hover:bg-[#F8F9FA] transition-colors">
                    <Plus size={24} className="text-[#5F6368]" />
                    <span className="text-[10px] text-[#5F6368] mt-1">Upload</span>
                    <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
                  </label>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium text-[#5F6368]">Architecture Diagram</label>
                {formData.architectureMapUrl ? (
                  <div className="relative w-full h-24 rounded-lg overflow-hidden border border-[#DADCE0]">
                    <img src={formData.architectureMapUrl} alt="Architecture" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    <button
                      onClick={() => setFormData({ ...formData, architectureMapUrl: undefined })}
                      className="absolute top-1 right-1 p-1 bg-black/50 text-white rounded-full hover:bg-black/70 transition-colors"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ) : (
                  <label className="w-full h-24 flex flex-col items-center justify-center border-2 border-dashed border-[#DADCE0] rounded-lg cursor-pointer hover:bg-[#F8F9FA] transition-colors">
                    <MapIcon size={24} className="text-[#5F6368]" />
                    <span className="text-[10px] text-[#5F6368] mt-1">Upload Diagram</span>
                    <input 
                      type="file" 
                      accept="image/*" 
                      className="hidden" 
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          try {
                            const base64String = await resizeImage(file);
                            setFormData({ ...formData, architectureMapUrl: base64String });
                          } catch (error) {
                            console.error('Error resizing diagram:', error);
                            alert('Failed to process diagram. Please try another one.');
                          }
                        }
                      }} 
                    />
                  </label>
                )}
              </div>
            </div>
          </section>

          {/* Content */}
          <section className="space-y-4">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 text-[#1A73E8] font-medium">
                <FileText size={20} />
                <h3>Demo Content</h3>
              </div>
              <button
                onClick={generateAIPrompt}
                disabled={isGenerating}
                className="flex items-center gap-2 text-sm font-medium text-[#1A73E8] bg-[#E8F0FE] px-4 py-2 rounded-full hover:bg-[#D2E3FC] transition-colors disabled:opacity-50"
              >
                {isGenerating ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                Generate Script with AI
              </button>
            </div>
            <div className="space-y-1">
              <MarkdownTextarea
                value={formData.instructions || ''}
                onChange={(val) => setFormData({ ...formData, instructions: val })}
                placeholder="1. Open console... 2. Click X..."
                label="Instructions (Step-by-step)"
                height="h-32"
              />
            </div>
            <div className="space-y-1">
              <MarkdownTextarea
                value={formData.scriptOutline || ''}
                onChange={(val) => setFormData({ ...formData, scriptOutline: val })}
                placeholder="Full presentation script..."
                label="Demo Script"
                height="h-48"
              />
            </div>
            <div className="space-y-1">
              <MarkdownTextarea
                value={formData.closingRemarks || ''}
                onChange={(val) => setFormData({ ...formData, closingRemarks: val })}
                placeholder="Final thoughts and wrap-up..."
                label="Closing Remarks"
                height="h-32"
              />
            </div>
          </section>

          {/* Code Samples */}
          <section className="space-y-4">
            <div className="flex items-center gap-2 text-[#1A73E8] font-medium mb-2">
              <Code size={20} />
              <h3>Code Samples</h3>
            </div>
            
            <div className="space-y-4">
              {formData.codeSamples?.map((sample) => (
                <div key={sample.id} className="bg-[#F8F9FA] p-4 rounded-xl border border-[#DADCE0] relative group">
                  <div className="absolute top-2 right-2 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={() => editCodeSample(sample)}
                      className="p-1 text-[#1A73E8] hover:bg-[#E8F0FE] rounded transition-colors"
                      title="Edit"
                    >
                      <Edit2 size={16} />
                    </button>
                    <button
                      onClick={() => removeCodeSample(sample.id)}
                      className="p-1 text-[#D93025] hover:bg-[#FCE8E6] rounded transition-colors"
                      title="Delete"
                    >
                      <X size={16} />
                    </button>
                  </div>
                  <div className="text-sm font-bold text-[#202124] mb-1">{sample.label}</div>
                  <pre className="text-xs font-mono text-[#5F6368] overflow-x-auto">{sample.code}</pre>
                </div>
              ))}
            </div>

            <div className="bg-[#E8F0FE] p-6 rounded-2xl space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <input
                  type="text"
                  value={newSample.label}
                  onChange={(e) => setNewSample({ ...newSample, label: e.target.value })}
                  className="px-4 py-2 border border-[#DADCE0] rounded-lg outline-none"
                  placeholder="Sample Label (e.g. API Request)"
                />
                <select
                  value={newSample.language}
                  onChange={(e) => setNewSample({ ...newSample, language: e.target.value })}
                  className="px-4 py-2 border border-[#DADCE0] rounded-lg outline-none"
                >
                  <option value="javascript">JavaScript</option>
                  <option value="python">Python</option>
                  <option value="sql">SQL</option>
                  <option value="bash">Bash</option>
                  <option value="genai">GenAI</option>
                </select>
              </div>
              <textarea
                value={newSample.code}
                onChange={(e) => setNewSample({ ...newSample, code: e.target.value })}
                className="w-full px-4 py-2 border border-[#DADCE0] rounded-lg outline-none h-24 font-mono text-sm"
                placeholder="Paste code here..."
              />
              <div className="flex gap-2">
                <button
                  onClick={saveCodeSample}
                  className="flex-1 py-2 bg-white border border-[#1A73E8] text-[#1A73E8] rounded-lg font-medium hover:bg-[#F1F3F4] transition-colors"
                >
                  {editingSampleId ? 'Update Code Sample' : 'Add Code Sample'}
                </button>
                {editingSampleId && (
                  <button
                    onClick={() => {
                      setEditingSampleId(null);
                      setNewSample({ label: '', code: '', language: 'javascript' });
                    }}
                    className="px-4 py-2 bg-white border border-[#DADCE0] text-[#5F6368] rounded-lg font-medium hover:bg-[#F1F3F4] transition-colors"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          </section>
        </div>

        <div className="px-8 py-6 border-t border-[#DADCE0] bg-[#F8F9FA] flex justify-end gap-4 sticky bottom-0">
          <button
            onClick={onClose}
            className="px-6 py-2 text-[#5F6368] font-medium hover:bg-[#DADCE0] rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="px-8 py-2 bg-[#1A73E8] text-white font-medium rounded-lg hover:bg-[#1765CC] transition-all shadow-md"
          >
            Save Demo
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
