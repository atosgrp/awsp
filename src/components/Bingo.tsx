import React, { useState, useEffect, useRef } from 'react';
import { Camera, CheckCircle, Loader2, Upload, X } from 'lucide-react';
import { User, BingoBoard, BingoTile } from '../types';
import { bingoService } from '../services/bingoService';
import { photoService } from '../services/photoService';
import { geminiService } from '../services/geminiService';
import { motion, AnimatePresence } from 'motion/react';

interface BingoProps {
  user: User;
}

const resizeImage = (file: File, maxWidth = 800, maxHeight = 800): Promise<string> => {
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
        
        resolve(canvas.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = () => reject(new Error('Failed to load image'));
      img.src = event.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
};

export default function Bingo({ user }: BingoProps) {
  const [board, setBoard] = useState<BingoBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedTile, setSelectedTile] = useState<BingoTile | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [verificationResult, setVerificationResult] = useState<{ verified: boolean, reason: string, confidence: number } | null>(null);

  useEffect(() => {
    loadBoard();
  }, [user.id]);

  const loadBoard = async () => {
    setLoading(true);
    try {
      const b = await bingoService.getOrCreateBoard(user.id, user.email);
      setBoard(b);
    } catch (error) {
      console.error('Failed to load board', error);
    } finally {
      setLoading(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedTile || !board) return;

    setIsProcessing(true);
    setVerificationResult(null);

    try {
      // Create high-res and low-res versions
      const highResBase64 = await resizeImage(file, 1024, 1024);
      const lowResBase64 = await resizeImage(file, 200, 200);
      
      const base64Data = highResBase64.split(',')[1];

      // Verify with Gemini
      const result = await geminiService.verifyBingoChallenge(base64Data, 'image/jpeg', selectedTile.challenge);
      
      setVerificationResult(result);

      if (result.verified) {
        // Create photo record
        const photo = await photoService.createPhoto({
          url: highResBase64,
          thumbnailUrl: lowResBase64,
          ownerId: user.id,
          ownerName: user.firstName ? `${user.firstName} ${user.lastName?.charAt(0) || ''}`.trim() : user.email.split('@')[0],
          timestamp: Date.now(),
          bingoChallenge: selectedTile.challenge,
          type: 'bingo'
        });

        // Update board
        const updatedTiles = board.tiles.map(t => {
          if (t.id === selectedTile.id) {
            return { ...t, completed: true, photoId: photo.id, thumbnailUrl: lowResBase64 };
          }
          return t;
        });

        const completedCount = updatedTiles.filter(t => t.completed).length;

        await bingoService.updateBoard(board.id, {
          tiles: updatedTiles,
          completedCount
        });

        setBoard({ ...board, tiles: updatedTiles, completedCount });
        
        // Close modal after a short delay
        setTimeout(() => {
          setSelectedTile(null);
          setVerificationResult(null);
        }, 2500);
      }
    } catch (err) {
      console.error(err);
      alert('Failed to process image. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  if (loading || !board) {
    return (
      <div className="min-h-[calc(100vh-64px)] flex items-center justify-center">
        <Loader2 className="animate-spin text-[#0066A1]" size={48} />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto p-4 md:p-8 min-h-[calc(100vh-64px)]">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h1 className="text-3xl font-medium text-[#202124]">Atos Bingo</h1>
          <p className="text-[#5F6368]">Complete challenges to fill your board!</p>
        </div>
        <div className="bg-[#E6F0F6] text-[#0066A1] px-4 py-2 rounded-full font-medium">
          {board.completedCount} / 25 Completed
        </div>
      </div>

      <div className="bg-white p-4 rounded-3xl border border-[#DADCE0] shadow-sm">
        <div className="grid grid-cols-5 gap-2 md:gap-4 aspect-square">
          {board.tiles.map((tile) => (
            <button
              key={tile.id}
              onClick={() => !tile.completed && setSelectedTile(tile)}
              className={`relative rounded-xl overflow-hidden flex items-center justify-center p-2 text-center transition-transform hover:scale-[1.02] ${
                tile.completed ? 'bg-black' : 'bg-[#F8F9FA] border-2 border-dashed border-[#DADCE0] hover:border-[#0066A1]'
              }`}
            >
              {tile.completed && tile.thumbnailUrl ? (
                <>
                  <img src={tile.thumbnailUrl} alt="Completed" className="absolute inset-0 w-full h-full object-cover opacity-80" />
                  <div className="absolute top-1 right-1 bg-white rounded-full">
                    <CheckCircle className="text-[#34A853]" size={20} />
                  </div>
                </>
              ) : (
                <span className="text-[10px] md:text-xs font-medium text-[#5F6368] line-clamp-4">
                  {tile.challenge}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      <AnimatePresence>
        {selectedTile && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
              className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="p-6">
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-xl font-medium text-[#202124]">Complete Challenge</h2>
                  <button 
                    onClick={() => { setSelectedTile(null); setVerificationResult(null); }} 
                    className="p-2 hover:bg-[#F1F3F4] rounded-full transition-colors"
                  >
                    <X size={20} />
                  </button>
                </div>

                <div className="bg-[#F8F9FA] p-4 rounded-xl border border-[#DADCE0] mb-6 text-center">
                  <p className="font-medium text-[#202124]">{selectedTile.challenge}</p>
                </div>

                {verificationResult ? (
                  <div className={`p-4 rounded-xl mb-6 ${verificationResult.verified ? 'bg-[#E6F4EA] text-[#137333]' : 'bg-[#FCE8E6] text-[#C5221F]'}`}>
                    <div className="flex items-center gap-2 font-medium mb-1">
                      {verificationResult.verified ? <CheckCircle size={20} /> : <X size={20} />}
                      {verificationResult.verified ? 'Mission Accomplished!' : 'Verification Failed'}
                    </div>
                    <p className="text-sm">{verificationResult.reason}</p>
                    <p className="text-xs mt-1 opacity-75">
                      AI Confidence: {Math.round(verificationResult.confidence * 100)}%
                    </p>
                  </div>
                ) : null}

                <div className="flex flex-col gap-3">
                  <label className={`w-full py-4 rounded-xl font-medium flex items-center justify-center gap-2 transition-colors ${
                    isProcessing ? 'bg-[#F1F3F4] text-[#5F6368] cursor-not-allowed' : 'bg-[#0066A1] text-white cursor-pointer hover:bg-[#00558A]'
                  }`}>
                    {isProcessing ? <Loader2 className="animate-spin" size={20} /> : <Camera size={20} />}
                    {isProcessing ? 'Verifying with AI...' : 'Take Photo / Upload'}
                    <input 
                      type="file" 
                      accept="image/*" 
                      capture="environment" 
                      className="hidden" 
                      onChange={handleImageUpload} 
                      disabled={isProcessing} 
                    />
                  </label>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
