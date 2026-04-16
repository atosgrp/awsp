import React, { useState, useEffect, useRef } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, useNavigate, useLocation } from 'react-router-dom';
import { Layout, Shield, Monitor, LogOut, ChevronRight, Search, Menu, X, Play, Loader2, Settings, ExternalLink } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import DemoView from './components/DemoView';
import AdminDashboard from './components/AdminDashboard';
import Networker from './components/Networker';
import Bingo from './components/Bingo';
import TeamGallery from './components/TeamGallery';
import AtosIntel from './components/AtosIntel';
import TeamRadar from './components/TeamRadar';
import HomeDashboard from './components/HomeDashboard';
import Onboarding from './components/Onboarding';
import ProfileSettings from './components/ProfileSettings';
import { demoService } from './services/demoService';
import { User, Demo } from './types';
import { onAuthStateChanged, auth } from './lib/firebase';
import { Toaster, toast } from 'react-hot-toast';

import { AuthProvider, useAuth } from './contexts/AuthContext';

const INACTIVITY_TIMEOUT = 30 * 60 * 1000; // 30 minutes

function AppContent() {
  const { user, loading, isAuthorizing, accessDenied, login, logout, setAccessDenied } = useAuth();
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showProfileSettings, setShowProfileSettings] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const inactivityTimer = useRef<NodeJS.Timeout | null>(null);

 // Router Boundary: Prevent React from "eating" the Google Auth Handshake
  if (window.location.pathname.startsWith('/__/')) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-white">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="animate-spin text-[#0066A1]" size={48} />
          <p className="text-[#0066A1] font-medium animate-pulse">Finalizing Secure Handshake...</p>
        </div>
      </div>
    );
  }

  const resetInactivityTimer = () => {
    if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    if (user) {
      inactivityTimer.current = setTimeout(() => {
        handleLogout();
        toast.error('You have been logged out due to 30 minutes of inactivity.', { duration: 5000 });
      }, INACTIVITY_TIMEOUT);
    }
  };

  useEffect(() => {
    const events = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart'];
    const handleActivity = () => resetInactivityTimer();

    events.forEach(event => window.addEventListener(event, handleActivity));
    resetInactivityTimer();

    return () => {
      events.forEach(event => window.removeEventListener(event, handleActivity));
      if (inactivityTimer.current) clearTimeout(inactivityTimer.current);
    };
  }, [user]);

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const handleLogin = async () => {
    if (isLoggingIn) return;
    setIsLoggingIn(true);
    try {
      await login();
    } catch (error: any) {
      console.error('Login error:', error);
      if (error.code === 'auth/popup-closed-by-user') {
        toast.error('Login window blocked. Please enable popups for this site.', { duration: 5000 });
      } else if (error.code === 'auth/popup-blocked') {
        toast.error('Login popup was blocked by your browser. Please enable popups for this site.', { duration: 5000 });
      } else if (
        // Catch raw Firebase internal error codes (e.g. auth/error-code:-47) that
        // are not meaningful to end users and suggest a transient backend issue.
        typeof error.code === 'string' && error.code.startsWith('auth/error-code:')
      ) {
        toast.error('Sign-in encountered a temporary issue. Please try again.', { duration: 5000 });
      } else {
        toast.error(error.message || 'Login failed');
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  if (isAuthorizing) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-white relative">
        <div className="absolute bottom-4 right-6 text-[10px] font-mono text-[#DADCE0] select-none">
          {APP_VERSION}
        </div>
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="animate-spin text-[#0066A1]" size={48} />
          <p className="text-[#0066A1] font-medium animate-pulse">Securing your session...</p>
        </div>
      </div>
    );
  }

  if (accessDenied) {
    return <AccessDenied email={accessDenied.email} onBack={() => { setAccessDenied(null); handleLogout(); }} />;
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white relative">
        <div className="absolute bottom-4 right-6 text-[10px] font-mono text-[#DADCE0] select-none">
          {APP_VERSION}
        </div>
        <Loader2 className="animate-spin text-[#0066A1]" size={48} />
      </div>
    );
  }


  return (
    <div className="min-h-screen bg-[#F8F9FA]">
      <Toaster />
      {user && (
        <nav className="bg-white border-b border-[#DADCE0] sticky top-0 z-40">
          <div className="px-6 py-3 flex justify-between items-center">
            <div className="flex items-center gap-4 md:gap-8">
              <button 
                className="md:hidden p-2 text-[#5F6368] hover:bg-[#F1F3F4] rounded-full"
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              >
                {isMobileMenuOpen ? <X size={24} /> : <Menu size={24} />}
              </button>
              <Link to="/" className="flex items-center gap-2" onClick={() => setIsMobileMenuOpen(false)}>
                <div className="w-8 h-8 bg-[#0066A1] rounded-lg flex items-center justify-center">
                  <Monitor className="text-white" size={18} />
                </div>
                <span className="font-medium text-[#202124] text-lg tracking-tight hidden sm:block">Atos Go Next</span>
              </Link>
              <div className="hidden md:flex items-center gap-4">
                <Link
                  to="/"
                  className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                    location.pathname === '/' ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                  }`}
                >
                  Home
                </Link>
                <Link
                  to="/demos"
                  className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                    location.pathname.startsWith('/demos') ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                  }`}
                >
                  Demos
                </Link>
                <Link
                  to="/networker"
                  className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                    location.pathname.startsWith('/networker') ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                  }`}
                >
                  Networker
                </Link>
                <Link
                  to="/bingo"
                  className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                    location.pathname.startsWith('/bingo') ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                  }`}
                >
                  Bingo
                </Link>
                <Link
                  to="/gallery"
                  className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                    location.pathname.startsWith('/gallery') ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                  }`}
                >
                  Team Gallery
                </Link>
                <Link
                  to="/pulse"
                  className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                    location.pathname.startsWith('/pulse') ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                  }`}
                >
                  The Pulse
                </Link>
                <Link
                  to="/radar"
                  className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                    location.pathname.startsWith('/radar') ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                  }`}
                >
                  Team Radar
                </Link>
                {user.role === 'admin' && (
                  <Link
                    to="/admin"
                    className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                      location.pathname === '/admin' ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                    }`}
                  >
                    Admin
                  </Link>
                )}
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-right hidden sm:block">
                <p className="text-xs font-medium text-[#202124]">{user.displayName || user.email}</p>
                <p className="text-[10px] text-[#5F6368] uppercase tracking-wider">{user.role}</p>
              </div>
              <button
                onClick={() => setShowProfileSettings(true)}
                className="p-2 text-[#5F6368] hover:bg-[#F1F3F4] rounded-full transition-colors"
                title="Profile Settings"
              >
                <Settings size={20} />
              </button>
              <button
                onClick={handleLogout}
                className="p-2 text-[#5F6368] hover:bg-[#F1F3F4] rounded-full transition-colors"
                title="Logout"
              >
                <LogOut size={20} />
              </button>
            </div>
          </div>

          {/* Mobile Menu */}
          <AnimatePresence>
            {isMobileMenuOpen && (
              <motion.div 
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="md:hidden border-t border-[#DADCE0] bg-white overflow-hidden"
              >
                <div className="flex flex-col p-4 gap-2">
                  <Link
                    to="/"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className={`px-4 py-3 rounded-xl text-sm font-medium transition-colors ${
                      location.pathname === '/' ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                    }`}
                  >
                    Home
                  </Link>
                  <Link
                    to="/demos"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className={`px-4 py-3 rounded-xl text-sm font-medium transition-colors ${
                      location.pathname.startsWith('/demos') ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                    }`}
                  >
                    Demos
                  </Link>
                  <Link
                    to="/networker"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className={`px-4 py-3 rounded-xl text-sm font-medium transition-colors ${
                      location.pathname.startsWith('/networker') ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                    }`}
                  >
                    Networker
                  </Link>
                  <Link
                    to="/bingo"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className={`px-4 py-3 rounded-xl text-sm font-medium transition-colors ${
                      location.pathname.startsWith('/bingo') ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                    }`}
                  >
                    Bingo
                  </Link>
                  <Link
                    to="/gallery"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className={`px-4 py-3 rounded-xl text-sm font-medium transition-colors ${
                      location.pathname.startsWith('/gallery') ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                    }`}
                  >
                    Team Gallery
                  </Link>
                  <Link
                    to="/pulse"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className={`px-4 py-3 rounded-xl text-sm font-medium transition-colors ${
                      location.pathname.startsWith('/pulse') ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                    }`}
                  >
                    The Pulse
                  </Link>
                  <Link
                    to="/radar"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className={`px-4 py-3 rounded-xl text-sm font-medium transition-colors ${
                      location.pathname.startsWith('/radar') ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                    }`}
                  >
                    Team Radar
                  </Link>
                  {user.role === 'admin' && (
                    <Link
                      to="/admin"
                      onClick={() => setIsMobileMenuOpen(false)}
                      className={`px-4 py-3 rounded-xl text-sm font-medium transition-colors ${
                        location.pathname === '/admin' ? 'bg-[#E6F0F6] text-[#004F80]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
                      }`}
                    >
                      Admin
                    </Link>
                  )}
                  <div className="mt-2 pt-4 border-t border-[#F1F3F4] sm:hidden">
                    <p className="text-sm font-medium text-[#202124] px-4">{user.email}</p>
                    <p className="text-xs text-[#5F6368] uppercase tracking-wider px-4 mt-1">{user.role}</p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </nav>
      )}

      <Routes>
        <Route path="/" element={user ? <HomeDashboard user={user} /> : <LandingPage onLogin={handleLogin} isLoggingIn={isLoggingIn} />} />
        <Route path="/admin" element={user?.role === 'admin' ? <AdminDashboard user={user} /> : <LandingPage onLogin={handleLogin} isLoggingIn={isLoggingIn} />} />
        <Route path="/demos" element={user ? <DemoList /> : <LandingPage onLogin={handleLogin} isLoggingIn={isLoggingIn} />} />
        <Route path="/demos/:id" element={user ? <DemoView /> : <LandingPage onLogin={handleLogin} isLoggingIn={isLoggingIn} />} />
        <Route path="/networker" element={user ? <Networker user={user} /> : <LandingPage onLogin={handleLogin} isLoggingIn={isLoggingIn} />} />
        <Route path="/bingo" element={user ? <Bingo user={user} /> : <LandingPage onLogin={handleLogin} isLoggingIn={isLoggingIn} />} />
        <Route path="/gallery" element={user ? <TeamGallery user={user} /> : <LandingPage onLogin={handleLogin} isLoggingIn={isLoggingIn} />} />
        <Route path="/pulse" element={user ? <AtosIntel user={user} /> : <LandingPage onLogin={handleLogin} isLoggingIn={isLoggingIn} />} />
        <Route path="/radar" element={user ? <TeamRadar user={user} /> : <LandingPage onLogin={handleLogin} isLoggingIn={isLoggingIn} />} />
      </Routes>

      {showProfileSettings && user && (
        <ProfileSettings user={user} onClose={() => setShowProfileSettings(false)} />
      )}
    </div>
  );
}

const APP_VERSION = "v1.2.4";

function AccessDenied({ email, onBack }: { email: string, onBack: () => void }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center bg-[#F8F9FA]">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="max-w-md w-full bg-white p-12 rounded-[2.5rem] shadow-xl border border-[#DADCE0]"
      >
        <div className="w-20 h-20 bg-red-50 rounded-3xl flex items-center justify-center mx-auto mb-8">
          <Shield className="text-red-500" size={40} />
        </div>
        <h1 className="text-2xl font-medium text-[#202124] mb-4">Access Denied</h1>
        <div className="bg-[#F8F9FA] p-4 rounded-2xl mb-6 border border-[#DADCE0]">
          <p className="text-sm text-[#5F6368] mb-1">Identity Verified</p>
          <p className="font-medium text-[#202124] break-all">{email}</p>
        </div>
        <p className="text-[#5F6368] mb-10 leading-relaxed">
          You are not on the guest list. Please contact your Atos Admin to request access to this platform.
        </p>
        <button
          onClick={onBack}
          className="w-full py-4 bg-[#0066A1] text-white rounded-full font-medium hover:bg-[#00558A] transition-all shadow-lg flex items-center justify-center gap-2"
        >
          Return to Login
        </button>
      </motion.div>
    </div>
  );
}

function LandingPage({ onLogin, isLoggingIn }: { onLogin: () => void, isLoggingIn: boolean }) {
  const isIframe = window.self !== window.top;

  return (
    <div className="min-h-[calc(100vh-64px)] flex flex-col items-center justify-center p-6 text-center bg-white relative">
      <div className="absolute bottom-4 right-6 text-[10px] font-mono text-[#DADCE0] select-none">
        {APP_VERSION}
      </div>
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-2xl"
      >
        <div className="w-20 h-20 bg-[#0066A1] rounded-3xl flex items-center justify-center mx-auto mb-8 shadow-xl shadow-blue-100">
          <Monitor className="text-white" size={40} />
        </div>
        <h1 className="text-4xl md:text-5xl font-medium text-[#202124] tracking-tight mb-6">
          Atos Go Next
        </h1>
        <p className="text-lg md:text-xl text-[#5F6368] mb-12 leading-relaxed px-4">
          The professional platform for launching, managing, and delivering world-class demonstrations.
        </p>
        <div className="flex flex-col items-center gap-4 justify-center">
          <button
            onClick={onLogin}
            disabled={isLoggingIn}
            className="px-8 md:px-12 py-4 bg-[#0066A1] text-white rounded-full font-medium text-lg hover:bg-[#00558A] transition-all shadow-lg hover:shadow-xl flex items-center justify-center gap-3 w-full sm:w-auto disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isLoggingIn ? (
              <Loader2 className="animate-spin" size={24} />
            ) : (
              <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" alt="Google" className="w-6 h-6 bg-white p-1 rounded-full" referrerPolicy="no-referrer" />
            )}
            {isLoggingIn ? 'Signing in...' : 'Sign in with Google'}
            {!isLoggingIn && <ChevronRight size={20} />}
          </button>

          {isIframe && (
            <div className="mt-8 p-6 bg-[#F8F9FA] rounded-2xl border border-[#DADCE0] max-w-sm">
              <p className="text-sm text-[#5F6368] mb-4">
                Having trouble logging in? Browsers often block authentication inside previews.
              </p>
              <a 
                href={window.location.href} 
                target="_blank" 
                rel="noopener noreferrer"
                className="text-[#0066A1] font-medium text-sm hover:underline flex items-center justify-center gap-2"
              >
                Open in New Tab to Login
                <ExternalLink size={14} />
              </a>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}

function DemoList() {
  const [demos, setDemos] = useState<Demo[]>([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    const fetchDemos = async () => {
      const data = await demoService.getDemos();
      setDemos(data);
      setLoading(false);
    };
    fetchDemos();
  }, []);

  if (loading) {
    return (
      <div className="min-h-[calc(100vh-64px)] flex items-center justify-center bg-white">
        <Loader2 className="animate-spin text-[#0066A1]" size={48} />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-8 md:mb-12">
        <div>
          <h1 className="text-3xl md:text-4xl font-medium tracking-tight text-[#202124]">Demo Library</h1>
          <p className="text-[#5F6368] mt-2">Select a demo to launch and view presentation materials</p>
        </div>
        <div className="relative w-full md:w-auto">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-[#5F6368]" size={20} />
          <input 
            type="text" 
            placeholder="Search demos..." 
            className="pl-12 pr-6 py-3 bg-white border border-[#DADCE0] rounded-full w-full md:w-80 focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none transition-all shadow-sm"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
        {demos.map((demo) => (
          <motion.div
            key={demo.id}
            whileHover={{ y: -6, scale: 1.01 }}
            transition={{ duration: 0.2 }}
            onClick={() => navigate(`/demos/${demo.id}`)}
            className="bg-white border border-[#DADCE0] rounded-3xl p-8 shadow-sm hover:shadow-xl hover:border-[#0066A1]/30 transition-all duration-300 cursor-pointer group flex flex-col h-full"
          >
            <div className="flex justify-between items-start mb-6">
              <span className="text-[10px] font-bold text-[#004F80] bg-[#E6F0F6] px-2.5 py-1 rounded-full uppercase tracking-widest">
                {demo.category}
              </span>
              <div className="p-2 bg-[#F8F9FA] rounded-full text-[#5F6368] group-hover:bg-[#E6F0F6] group-hover:text-[#0066A1] transition-colors">
                <Play size={16} fill="currentColor" />
              </div>
            </div>
            <h3 className="text-2xl font-medium text-[#202124] mb-3 group-hover:text-[#0066A1] transition-colors">{demo.title}</h3>
            <p className="text-[#5F6368] text-sm leading-relaxed mb-8 flex-1">{demo.description}</p>
            <div className="pt-6 border-t border-[#F1F3F4] flex items-center justify-between">
              <span className="text-xs font-medium text-[#5F6368]">
                {demo.codeSamples.length} Code Samples
              </span>
              <div className="flex items-center text-[#0066A1] font-medium text-sm">
                Open Demo
                <ChevronRight size={16} className="ml-1 group-hover:translate-x-1 transition-transform" />
              </div>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Router>
      <AuthProvider>
        <Toaster position="top-right" />
        <AppContent />
      </AuthProvider>
    </Router>
  );
}
