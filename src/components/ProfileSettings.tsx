import React, { useState } from 'react';
import { motion } from 'motion/react';
import { User } from '../types';
import { demoService } from '../services/demoService';
import { Loader2, X, User as UserIcon } from 'lucide-react';

interface ProfileSettingsProps {
  user: User;
  onClose: () => void;
}

export default function ProfileSettings({ user, onClose }: ProfileSettingsProps) {
  const [firstName, setFirstName] = useState(user.firstName || '');
  const [lastName, setLastName] = useState(user.lastName || '');
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    if (!firstName.trim() || !lastName.trim()) {
      alert('Please enter both your first and last name.');
      return;
    }

    setIsSaving(true);
    try {
      await demoService.updateUserProfile(user.id, firstName.trim(), lastName.trim());
      onClose();
    } catch (error) {
      console.error('[ProfileSettings] Profile save failed:', error);
      const message = error instanceof Error ? error.message : 'Failed to save profile. Please try again.';
      alert(message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="bg-white rounded-3xl p-6 md:p-8 max-w-md w-full shadow-xl"
      >
        <div className="flex justify-between items-center mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-[#E6F0F6] rounded-xl flex items-center justify-center">
              <UserIcon className="text-[#0066A1]" size={24} />
            </div>
            <h2 className="text-xl font-medium text-[#202124]">Profile Settings</h2>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-[#F1F3F4] rounded-full transition-colors">
            <X size={20} className="text-[#5F6368]" />
          </button>
        </div>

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

        <div className="flex justify-end gap-3">
          <button
            onClick={onClose}
            className="px-6 py-2 text-[#5F6368] font-medium hover:bg-[#F1F3F4] rounded-xl transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={isSaving || !firstName.trim() || !lastName.trim() || (firstName === user.firstName && lastName === user.lastName)}
            className="px-6 py-2 bg-[#0066A1] text-white font-medium rounded-xl hover:bg-[#00558A] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="animate-spin" size={18} /> : null}
            Save Changes
          </button>
        </div>
      </motion.div>
    </div>
  );
}
