import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { User } from '../types';
import { demoService } from '../services/demoService';
import { Loader2, User as UserIcon } from 'lucide-react';

interface OnboardingProps {
  user: User;
  onComplete: () => void;
}

export default function Onboarding({ user, onComplete }: OnboardingProps) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    // Try to extract name from email if possible
    if (user.email) {
      const parts = user.email.split('@')[0].split('.');
      if (parts.length >= 2) {
        setFirstName(parts[0].charAt(0).toUpperCase() + parts[0].slice(1));
        setLastName(parts[1].charAt(0).toUpperCase() + parts[1].slice(1));
      }
    }
  }, [user.email]);

  const handleSave = async () => {
    if (!firstName.trim() || !lastName.trim()) {
      alert('Please enter both your first and last name.');
      return;
    }

    setIsSaving(true);
    console.log(`[Onboarding] Saving profile for user: ${user.id}`);
    try {
      await demoService.updateUserProfile(user.id, firstName.trim(), lastName.trim());
      console.log('[Onboarding] ✅ Profile saved successfully');
      onComplete();
    } catch (error) {
      console.error('[Onboarding] Profile save failed:', error);
      const message = error instanceof Error ? error.message : 'Failed to save profile. Please try again.';
      alert(message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-4 relative">
      <div className="absolute bottom-4 right-6 text-[10px] font-mono text-[#DADCE0] select-none">
        v1.2.4
      </div>
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white rounded-3xl p-8 max-w-md w-full shadow-lg border border-[#DADCE0]"
      >
        <div className="w-16 h-16 bg-[#E6F0F6] rounded-2xl flex items-center justify-center mb-6 mx-auto">
          <UserIcon className="text-[#0066A1]" size={32} />
        </div>
        
        <h1 className="text-2xl font-medium text-center text-[#202124] mb-2">Welcome to Atos Next</h1>
        <p className="text-center text-[#5F6368] mb-8">Let's personalize your experience. How should we address you?</p>

        <div className="space-y-4 mb-8">
          <div>
            <label className="block text-sm font-medium text-[#5F6368] mb-1">First Name</label>
            <input
              type="text"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="w-full px-4 py-3 rounded-xl border border-[#DADCE0] focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
              placeholder="e.g. Jane"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#5F6368] mb-1">Last Name</label>
            <input
              type="text"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="w-full px-4 py-3 rounded-xl border border-[#DADCE0] focus:ring-2 focus:ring-[#0066A1] focus:border-transparent outline-none"
              placeholder="e.g. Doe"
            />
          </div>
        </div>

        <button
          onClick={handleSave}
          disabled={isSaving || !firstName.trim() || !lastName.trim()}
          className="w-full py-3 bg-[#0066A1] text-white font-medium rounded-xl hover:bg-[#00558A] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {isSaving ? <Loader2 className="animate-spin" size={20} /> : null}
          Confirm & Continue
        </button>
      </motion.div>
    </div>
  );
}
